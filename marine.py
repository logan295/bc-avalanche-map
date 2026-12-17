"""West Coast surf locators, Open-Meteo forecasts and separate NOAA buoy observations."""
import json
import concurrent.futures
import math
import os
import re
import xml.etree.ElementTree as ET
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

HERE=os.path.dirname(os.path.abspath(__file__))
_CATALOG=None
_CACHE={}
_LOCK=threading.Lock()
_SLOTS=threading.BoundedSemaphore(4)
SWELL = 'swell_wave_height,swell_wave_direction,swell_wave_period'
VARIABLES = ('wave_height,wave_direction,wave_period,' + SWELL +
             ',secondary_swell_wave_height,secondary_swell_wave_direction,secondary_swell_wave_period'
             ',wind_wave_height,wind_wave_period,wind_wave_direction,sea_surface_temperature,'
             'sea_level_height_msl,ocean_current_velocity,ocean_current_direction')


def spots():
    global _CATALOG
    if _CATALOG is None:
        features = []
        for coast in ('oregon', 'pacific'):
            with open(os.path.join(HERE, 'static', coast+'-surf-spots.geojson')) as file:
                features.extend(json.load(file)['features'])
        _CATALOG = dict(type='FeatureCollection', name='US West Coast surf locators', features=features,
                        coverage_note='Approximate public locators. Verify access separately.')
    return _CATALOG


def forecast(spot_id):
    feature=next((f for f in spots()['features'] if f['properties']['id']==spot_id),None)
    if not feature:raise ValueError('Choose a mapped West Coast surf spot.')
    with _LOCK:
        old=_CACHE.get(spot_id)
        if old and time.time()-old[0]<900:return dict(old[1],cached=True)
    if not _SLOTS.acquire(blocking=False):raise RuntimeError('Marine forecasts are busy. Try again shortly.')
    try:
        lon,lat=feature['geometry']['coordinates']
        params={'latitude':lat,'longitude':lon,'current':VARIABLES,'hourly':VARIABLES,'forecast_days':7,'timezone':'America/Los_Angeles','timeformat':'unixtime','cell_selection':'sea','length_unit':'metric'}
        api_url='https://marine-api.open-meteo.com/v1/marine?'+urllib.parse.urlencode(params)
        wind_url='https://api.open-meteo.com/v1/forecast?'+urllib.parse.urlencode({'latitude':lat,'longitude':lon,'current':'wind_speed_10m,wind_direction_10m,wind_gusts_10m','hourly':'wind_speed_10m,wind_direction_10m,wind_gusts_10m','daily':'sunrise,sunset','wind_speed_unit':'kn','forecast_days':7,'timezone':'America/Los_Angeles','timeformat':'unixtime'})
        def fetch(url):
            req=urllib.request.Request(url,headers={'User-Agent':'BCMapping/1.0'})
            with urllib.request.urlopen(req,timeout=20) as response:return json.load(response)
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            wave_job=pool.submit(fetch,api_url);wind_job=pool.submit(fetch,wind_url)
            try:data=wave_job.result()
            except Exception as error:raise RuntimeError('Open-Meteo marine forecast is unavailable. Retry shortly.') from error
            try:
                wind=wind_job.result()
                if wind.get('error') or any(
                    wind.get(group, {}).get(k, unit) != unit
                    for group in ('hourly_units', 'current_units')
                    for k,unit in [('wind_speed_10m','kn'),('wind_gusts_10m','kn'),('wind_direction_10m','°')]
                ):wind=None
            except Exception:wind=None
        if data.get('error') or not isinstance(data.get('hourly',{}).get('time'),list):raise RuntimeError('The marine provider returned no usable forecast.')
        for group in ('current_units','hourly_units'):
            units=data.get(group,{})
            for field,expected in (('wave_height','m'),('swell_wave_height','m'),('wave_period','s'),('sea_surface_temperature','°C'),('ocean_current_velocity','km/h'),('sea_level_height_msl','m')):
                if field in units and units[field]!=expected and units[field]!='undefined':
                    raise RuntimeError('The marine provider returned unexpected forecast units.')
            for field in VARIABLES.split(','):
                suffix = field.split('_')[-1]
                expected = {'direction':'°','period':'s','height':'m'}.get(suffix)
                if expected and units.get(field, expected) not in (expected, 'undefined'):
                    raise RuntimeError('The marine provider returned unexpected forecast units.')
        for field in ('latitude','longitude'):
            if not isinstance(data.get(field),(int,float)) or not math.isfinite(data[field]):raise RuntimeError('The marine provider did not identify its forecast grid cell.')
        result={'spot_id':spot_id,'requested_coord':[lon,lat],'forecast':data,'wind':wind,'provider':'Open-Meteo Marine','source_url':'https://open-meteo.com/en/docs/marine-weather-api','forecast_url':api_url,'fetched_at':datetime.now(timezone.utc).isoformat(),'cache_seconds':900}
        with _LOCK:
            if len(_CACHE)>=64:_CACHE.pop(next(iter(_CACHE)))
            _CACHE[spot_id]=(time.time(),result)
        return dict(result,cached=False)
    finally:_SLOTS.release()


# Offshore requests only. Place each arrow at the provider's returned sea cell.
_COAST_LOCK = threading.Lock()


def coastal_swell():
    with _COAST_LOCK:
        old = _CACHE.get('coast')
        if old and time.time() - old[0] < 900:
            return old[1]
        samples = [(lat, lon - offset) for lat, lon in (
            (48.4,-125.1),(48,-124.97),(47.5,-124.75),(47,-124.5),(46.55,-124.4),
            (46.1,-124.2),(45.6,-124.2),(45.1,-124.3),(44.6,-124.3),
            (44.1,-124.4),(43.6,-124.5),(43.1,-124.8),(42.6,-124.8),(42.1,-124.6),
            (41.7,-124.5),(41.2,-124.45),(40.7,-124.65),(40.2,-124.7),(39.7,-124.1),
            (39.2,-124.1),(38.7,-123.8),(38.2,-123.4),(37.7,-122.95),(37.2,-122.7),
            (36.7,-122.3),(36.2,-122.1),(35.7,-121.8),(35.2,-121.3),(34.7,-120.95),
            (34.25,-120.6),(34.14,-119.95),(34,-119.35),(33.9,-118.8),(33.55,-118.26),
            (33.2,-117.65),(32.75,-117.42),(32.53,-117.3))
            for offset in (0, .65)]
        query = urllib.parse.urlencode({
            'latitude': ','.join(str(x) for x,_ in samples),
            'longitude': ','.join(str(y) for _,y in samples),
            'current': SWELL, 'timeformat': 'unixtime', 'cell_selection':'sea',
            'length_unit':'metric', 'forecast_days':1})
        cells = {}
        if not _SLOTS.acquire(blocking=False):
            raise RuntimeError('Marine forecasts are busy. Try again shortly.')
        try:
            with urllib.request.urlopen('https://marine-api.open-meteo.com/v1/marine?'+query, timeout=12) as res:
                rows = json.load(res)
            for row in rows if isinstance(rows, list) else []:
                now = row.get('current') or {}
                units = row.get('current_units') or {}
                if [units.get(f) for f in SWELL.split(',')] != ['m','°','s']:
                    continue
                x, y = row.get('longitude'), row.get('latitude')
                height, bearing, period = (now.get(k) for k in SWELL.split(','))
                stamp = now.get('time')
                if not all(type(v) in (float,int) and math.isfinite(v)
                           for v in (x,y,height,bearing,period,stamp)):
                    continue
                if -127 < x < -117 and 32 < y < 49 and height > 0 and period > 0 and 0 <= bearing <= 360:
                    cells[x,y] = dict(coord=[x,y], height=height, bearing=bearing, period=period, time=stamp)
        except (OSError, ValueError, AttributeError) as error:
            raise RuntimeError('Offshore swell data unavailable. Retry shortly.') from error
        finally:
            _SLOTS.release()
        if not cells:
            raise RuntimeError('No West Coast swell data available.')
        result = {'cells':list(cells.values()), 'provider':'Open-Meteo Marine'}
        _CACHE['coast'] = (time.time(),result)
        return result


_BUOY_LOCK = threading.Lock()
_NDBC = 'https://www.ndbc.noaa.gov/'


def parse_buoys(stations, observations, now):
    """Bulk NDBC latest_obs metric columns, with station type from the active index."""
    lines = observations.splitlines()
    if not lines or lines[0].split()[:19] != '#STN LAT LON YYYY MM DD hh mm WDIR WSPD GST WVHT DPD APD MWD PRES PTDY ATMP WTMP'.split():
        raise ValueError('Unexpected NOAA columns')
    return _wave_rows(stations, (line.split() for line in lines[2:]), now)


def _wave_rows(stations, rows, now):
    names = {s.get('id'): s.get('name', '') for s in stations if s.get('type') == 'buoy'}
    result = {}
    for row in rows:
        if len(row)<19 or row[0] not in names or not re.fullmatch('[A-Z0-9]+', row[0]):
            continue
        try:
            lat, lon = map(float, row[1:3])
            stamp = datetime(*map(int, row[3:8]), tzinfo=timezone.utc).timestamp()
            height = float(row[11])
        except (ValueError, OverflowError):
            continue
        if not (-128 < lon < -117 and 32 < lat < 49.2 and -300 <= now-stamp <= 10800
                and 0 <= height < 99 and stamp > result.get(row[0], {}).get('time', 0)):
            continue

        def number(index, low, high):
            try:
                value = float(row[index])
                return value if low <= value <= high else None
            except ValueError:
                return None

        result[row[0]] = dict(id=row[0], name=names[row[0]], coord=[lon,lat], time=stamp,
                              height=height, dominant_period=number(12,.1,90), mean_period=number(13,.1,90),
                              direction=number(14,0,360), water_c=number(18,-5,45),
                              wind_ms=number(9,0,98), wind_direction=number(8,0,360))
    return list(result.values())


def _latest():
    def read(path):
        request = urllib.request.Request(_NDBC + path, headers={'User-Agent':'BCMapping/1.0'})
        with urllib.request.urlopen(request, timeout=7) as response:
            return response.read()

    with _BUOY_LOCK:
        old = _CACHE.get('buoys')
        if old and time.time()-old[0]<300:
            return old[1]
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                sites = pool.submit(read,'activestations.xml')
                feed = read('data/latest_obs/latest_obs.txt').decode('ascii',errors='replace')
                stations = ET.fromstring(sites.result()).findall('station')
                rows = parse_buoys(stations, feed, time.time())
        except (OSError, ValueError, ET.ParseError) as error:
            raise RuntimeError('NOAA buoy observations are unavailable.') from error
        if not rows:
            raise RuntimeError('No recent West Coast buoy reports.')
        # Wind-only updates can replace wave rows in latest_obs. Keep the station
        # index to check a closer moored buoy's own time series when applicable.
        sites_by_id = {}
        for station in stations:
            sid = station.get('id','')
            if station.get('type')=='buoy' and station.get('met')=='y' and re.fullmatch('46[0-9]{3}',sid):
                sites_by_id[sid] = station
        result = (rows, sites_by_id)
        with _LOCK:
            _CACHE['buoys'] = (time.time(), result)
        return result


def _recent_wave(station):
    sid = station.get('id')
    old = _CACHE.get(sid)
    if old and time.time()-old[0]<300:
        return old[1]
    with urllib.request.urlopen(_NDBC+'data/realtime2/'+sid+'.txt',timeout=4) as response:
        lines = response.read(8192).decode('ascii',errors='replace').splitlines()
    if not lines or lines[0].split()[:15] != '#YY MM DD hh mm WDIR WSPD GST WVHT DPD APD MWD PRES ATMP WTMP'.split():
        return []
    # Map the station layout into the same verified metric columns as latest_obs.
    records = []
    for line in lines[2:]:
        fields = line.split()
        if len(fields)>=15:
            records.append([sid,station.get('lat'),station.get('lon'),*fields[:13],'MM',*fields[13:15]])
    rows = _wave_rows([station], records, time.time())
    with _LOCK:
        _CACHE[sid] = (time.time(), rows)
    return rows


def buoys(spot_id=None):
    if spot_id:
        feature = next((f for f in spots()['features'] if f['properties']['id']==spot_id), None)
        if not feature:
            raise ValueError('Choose a mapped West Coast surf spot.')
    rows, sites = _latest()
    if spot_id:
        lon, lat = feature['geometry']['coordinates']

        def km(x,y):
            return 111.32*math.hypot((x-lon)*math.cos(math.radians(lat)), y-lat)

        limit = min([100]+[km(*row['coord']) for row in rows])
        nearest = min(((km(float(s.get('lon')),float(s.get('lat'))),sid)
                       for sid,s in sites.items()), default=(math.inf,None))
        if nearest[0]<limit and _SLOTS.acquire(blocking=False):
            try:
                rows = rows + _recent_wave(sites[nearest[1]])
            except (OSError, ValueError, ET.ParseError):
                pass  # The bulk observations are still usable.
            finally:
                _SLOTS.release()
    return dict(stations=rows, provider='NOAA NDBC', source_url=_NDBC+'data/latest_obs/latest_obs.txt')
