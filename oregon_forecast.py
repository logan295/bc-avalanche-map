"""Oregon avalanche.org feeds, preserving gaps and expired ratings as unknown."""
import concurrent.futures
import json
import os
import re
import threading
import time
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo

import fetch_caic

CENTERS = ('NWAC', 'COAA', 'WAC', 'SOAIX')
CACHE = os.path.join(os.path.dirname(__file__), 'data', 'oregon-forecasts')
TZ = ZoneInfo('America/Los_Angeles')
_lock = threading.Lock()
_cache = {'time': 0, 'data': None}


def today():
    return datetime.now(TZ).date().isoformat()


def normalize(feature, center, now=None):
    """Keep source polygons intact; a published rating must still be valid now."""
    now = now or datetime.now(timezone.utc)
    p = dict(feature.get('properties') or {})
    start, end = (fetch_caic._parse_utc(p.get(k)) for k in ('start_date', 'end_date'))
    valid = bool(start and end and start <= now <= end and not p.get('off_season'))
    p.update(id=center+'-'+str(feature.get('id', p.get('id'))), center_id=center,
             published_danger_level=p.get('danger_level'), forecast_valid=valid,
             bands=None, problems=[], bottom_line=None)
    if not valid:
        p.update(danger_level=-1, danger='no current rating', travel_advice=None)
    return {**feature, 'properties': p}


def fetch_center(center):
    data = fetch_caic.get_json(fetch_caic.API+'/products/map-layer/'+center, tries=1)
    features = [normalize(f, center) for f in data.get('features') or []
                if (f.get('properties') or {}).get('state') == 'OR' and f.get('geometry')]
    warnings = []
    if not features:
        warnings.append(center+' returned no Oregon coverage.')
    # Product details add published elevation bands and avalanche problems.
    try:
        day=datetime.now(TZ).date()
        query = 'type=forecast&center_id='+center+'&date_start='+(day-timedelta(days=1)).isoformat()+'&date_end='+(day+timedelta(days=1)).isoformat()
        products = fetch_caic.get_json(fetch_caic.API+'/products?'+query, tries=1)
        by_zone = {}
        for product in sorted(products if isinstance(products, list) else [], key=lambda p: p.get('published_time') or ''):
            for zone in product.get('forecast_zone') or []:
                by_zone[str(zone.get('id'))] = product
        details = {}
        for f in features:
            p = f['properties']; product = by_zone.get(str(f.get('id')))
            if not product or not p['forecast_valid']:
                continue
            pid = product['id']
            if pid not in details:
                details[pid] = fetch_caic.get_json(fetch_caic.API+'/product/'+str(pid), tries=1)
            detail = details[pid]
            p.update(product_id=pid, published_time=product.get('published_time'), bottom_line=detail.get('bottom_line'))
            band = next((b for b in detail.get('danger') or [] if b.get('valid_day') == 'current'), None)
            if band:
                p['bands'] = {'above': band.get('upper'), 'near': band.get('middle'), 'below': band.get('lower')}
            for problem in detail.get('forecast_avalanche_problems') or []:
                p['problems'].append({'name': problem.get('name'), 'rank': problem.get('rank'),
                    'likelihood': problem.get('likelihood'), 'size': [fetch_caic._num(v) for v in problem.get('size') or []],
                    'location': problem.get('location') or []})
    except Exception:
        warnings.append(center+' forecast details unavailable; consult the source forecast.')
    return features, warnings


def days():
    if not os.path.isdir(CACHE):
        return []
    return sorted((n[:-5] for n in os.listdir(CACHE) if re.fullmatch(r'\d{4}-\d{2}-\d{2}\.json', n)), reverse=True)


def load_day(day):
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', day):
        raise ValueError('Use a YYYY-MM-DD forecast date.')
    path = os.path.join(CACHE, day+'.json')
    if not os.path.isfile(path):
        return {'type': 'FeatureCollection', 'features': [], 'day': day, 'region': 'oregon'}
    with open(path) as stream:
        return json.load(stream)


def get_today():
    with _lock:
        if _cache['data'] and time.time()-_cache['time'] < 1800:
            return _cache['data']
        def load(center):
            try:
                return fetch_center(center)
            except Exception:
                return [], [center+' forecast feed unavailable; this area is unknown.']
        features, warnings = [], []
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            for rows, notes in pool.map(load, CENTERS):
                features.extend(rows); warnings.extend(notes)
        if not features:
            saved = days()
            if saved:
                old = load_day(saved[0])
                old = {**old, 'features': [normalize(f, f['properties']['center_id']) for f in old['features']],
                       'stale': True, 'warnings': warnings}
                _cache.update(time=time.time()-1500, data=old)
                return old
        result = {'type': 'FeatureCollection', 'features': features, 'region': 'oregon', 'day': today(),
                  'centers': list(CENTERS), 'source': 'https://api.avalanche.org/v2/public',
                  'fetched_at': datetime.now(timezone.utc).isoformat(), 'warnings': warnings,
                  'coverage': 'Published Oregon forecast polygons only. Outside coverage is unknown. SOAIX is an information exchange and may not publish danger ratings.'}
        if features:
            os.makedirs(CACHE, exist_ok=True)
            path = os.path.join(CACHE, today()+'.json')
            with open(path+'.tmp', 'w') as stream:
                json.dump(result, stream, separators=(',', ':'))
            os.replace(path+'.tmp', path)
        _cache.update(time=time.time(), data=result)
        return result


def history(zone):
    rows = []
    for day in sorted(days()):
        for f in load_day(day)['features']:
            p = f['properties']
            if p['id'] == zone:
                rows.append({'day': day, 'danger_level': p.get('danger_level', -1),
                             **(p.get('bands') or {}), 'problems': p.get('problems', [])})
    return rows
