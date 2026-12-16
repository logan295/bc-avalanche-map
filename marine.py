"""Cached Open-Meteo model forecasts for sourced Oregon surf locators."""
import json
import concurrent.futures
import math
import os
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
        with open(os.path.join(HERE,'static','oregon-surf-spots.geojson')) as file:_CATALOG=json.load(file)
    return _CATALOG


def forecast(spot_id):
    feature=next((f for f in spots()['features'] if f['properties']['id']==spot_id),None)
    if not feature:raise ValueError('Choose a mapped Oregon surf spot.')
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
            (46.1,-124.2),(45.6,-124.2),(45.1,-124.3),(44.6,-124.3),
            (44.1,-124.4),(43.6,-124.5),(43.1,-124.8),(42.6,-124.8),(42.1,-124.6))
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
                if -126 < x < -123 and 41 < y < 47 and height > 0 and period > 0 and 0 <= bearing <= 360:
                    cells[x,y] = dict(coord=[x,y], height=height, bearing=bearing, period=period, time=stamp)
        except (OSError, ValueError, AttributeError) as error:
            raise RuntimeError('Offshore swell data unavailable. Retry shortly.') from error
        finally:
            _SLOTS.release()
        if not cells:
            raise RuntimeError('No Oregon swell data available.')
        result = {'cells':list(cells.values()), 'provider':'Open-Meteo Marine'}
        _CACHE['coast'] = (time.time(),result)
        return result
