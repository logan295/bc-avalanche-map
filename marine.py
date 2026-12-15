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
VARIABLES='wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,sea_surface_temperature,sea_level_height_msl'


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
        params={'latitude':lat,'longitude':lon,'current':VARIABLES,'hourly':VARIABLES,'forecast_days':5,'timezone':'America/Los_Angeles','timeformat':'unixtime','cell_selection':'sea','length_unit':'metric'}
        api_url='https://marine-api.open-meteo.com/v1/marine?'+urllib.parse.urlencode(params)
        wind_url='https://api.open-meteo.com/v1/forecast?'+urllib.parse.urlencode({'latitude':lat,'longitude':lon,'current':'wind_speed_10m,wind_direction_10m,wind_gusts_10m','hourly':'wind_speed_10m,wind_direction_10m,wind_gusts_10m','wind_speed_unit':'kn','forecast_days':5,'timezone':'America/Los_Angeles','timeformat':'unixtime'})
        def fetch(url):
            req=urllib.request.Request(url,headers={'User-Agent':'BCMapping/1.0'})
            with urllib.request.urlopen(req,timeout=20) as response:return json.load(response)
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            wave_job=pool.submit(fetch,api_url);wind_job=pool.submit(fetch,wind_url)
            try:data=wave_job.result()
            except Exception as error:raise RuntimeError('Open-Meteo marine forecast is unavailable. Retry shortly.') from error
            try:
                wind=wind_job.result()
                if wind.get('error'):wind=None
            except Exception:wind=None
        if data.get('error') or not isinstance(data.get('hourly',{}).get('time'),list):raise RuntimeError('The marine provider returned no usable forecast.')
        for group in ('current_units','hourly_units'):
            units=data.get(group,{})
            for field,expected in (('wave_height','m'),('swell_wave_height','m'),('wave_period','s'),('sea_surface_temperature','°C')):
                if field in units and units[field]!=expected:raise RuntimeError('The marine provider returned unexpected forecast units.')
        for field in ('latitude','longitude'):
            if not isinstance(data.get(field),(int,float)) or not math.isfinite(data[field]):raise RuntimeError('The marine provider did not identify its forecast grid cell.')
        result={'spot_id':spot_id,'requested_coord':[lon,lat],'forecast':data,'wind':wind,'provider':'Open-Meteo Marine','source_url':'https://open-meteo.com/en/docs/marine-weather-api','forecast_url':api_url,'fetched_at':datetime.now(timezone.utc).isoformat(),'cache_seconds':900}
        with _LOCK:
            if len(_CACHE)>=64:_CACHE.pop(next(iter(_CACHE)))
            _CACHE[spot_id]=(time.time(),result)
        return dict(result,cached=False)
    finally:_SLOTS.release()
