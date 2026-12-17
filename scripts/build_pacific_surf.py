"""Import public spot locators only. Keep source links and reported precision."""
import concurrent.futures
from datetime import datetime, timezone
import html
import json
from pathlib import Path
import re
import time
import urllib.request

BASE = 'https://www.surf-forecast.com'
ROOT = Path(__file__).resolve().parents[1]
STATES = {'Washington': ('wa', 46.23, 49.01), 'California': ('ca', 32.50, 42.01)}
TARGET = ROOT / 'static' / 'pacific-surf-spots.geojson'


def read(path):
    request = urllib.request.Request(BASE + path, headers={'User-Agent':'BCMapping/1.0'})
    with urllib.request.urlopen(request, timeout=15) as response:
        return response.read().decode()


def locator(item):
    state, path, name = item
    code, south, north = STATES[state]
    time.sleep(.4)
    try:
        page = read(path)
        lat, lon = (float(re.search('class="'+field+'" title="([-0-9.]+)"', page)[1])
                    for field in ('latitude','longitude'))
        if not (south <= lat <= north and -125.5 <= lon <= -116.95):
            print('Check state bounds', name, lat, lon, flush=True)
            return
    except (OSError, TypeError, ValueError) as error:
        print('Unavailable', path, str(error)[:60], flush=True)
        return
    return dict(type='Feature',geometry=dict(type='Point',coordinates=[lon,lat]),
                properties=dict(id='surf-'+code+'-'+path.split('/')[2].lower(),name=name,
                    category='surf',kind='Surf spot',region=state.lower(),
                    source='Surf-Forecast public spot locator',source_url=BASE+path,
                    coordinate_precision_degrees=.01,
                    location_accuracy='Approximate coastal locator rounded to 0.01°. Verify local access separately.'))


if __name__ == '__main__':
    jobs = {}
    for state in STATES:
        for path, name in re.findall(r'href="(/breaks/[^/"]+/forecasts/latest/six_day)">([^<]+)</a>',
                                     read('/provinces/'+state+'/breaks')):
            jobs[path] = state, path, html.unescape(name).strip()
    print('Directory entries', len(jobs), flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        records = [f for f in pool.map(locator, jobs.values()) if f]
    if not records or len(records) < .95 * len(jobs):
        raise RuntimeError('Incomplete source refresh. Preserving existing snapshot.')
    records.sort(key=lambda f:-f['geometry']['coordinates'][1])
    TARGET.write_text(json.dumps(dict(type='FeatureCollection',features=records,
        checked_at=datetime.now(timezone.utc).date().isoformat()),ensure_ascii=False,separators=(',',':'))+'\n')
    print('Loaded',len(records))
