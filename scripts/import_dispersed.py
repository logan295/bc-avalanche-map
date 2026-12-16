"""Refresh the small USFS dispersed camping directory. Keep area references as points."""
import json
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'static/data'
SERVICE = 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecreationAreaActivities_01/MapServer/0'


def inside(x, y, ring):
    hit = False
    for (a, b), (c, d) in zip(ring, ring[1:]):
        if (b > y) != (d > y) and x < (c - a) * (y - b) / (d - b) + a:
            hit = not hit
    return hit


def build(data, boundary):
    features = {}
    for row in data['features']:
        a = row['attributes']
        name = (a.get('recareaname') or '').strip()
        status = (a.get('openstatus') or '').lower()
        if (a['activityname'] != 'Dispersed Camping' or not name or 'ranger district' in name.lower()
                or 'office' in name.lower() or status not in ('none', 'open', '')):
            continue
        point = row.get('geometry') or {}
        x, y = point.get('x'), point.get('y')
        if x is None or y is None:
            continue
        if -109.05 <= x <= -102.05 and 37 <= y <= 41:
            region = 'colorado'
        elif inside(x, y, boundary):
            region = 'oregon'
        else:
            continue
        rid = int(a['recareaid'])
        query = urllib.parse.urlencode(dict(where=f'recareaid={rid} AND activityname=\'Dispersed Camping\'',
                                            outFields='*', returnGeometry='false', f='pjson'))
        props = dict(id=f'usfs-dispersed-{rid}', name=name, category='dispersed', region=region,
                     forest=a['forestname'], source='USDA Forest Service · Recreation Area Activities',
                     source_url=SERVICE + '/query?' + query, activity=a['activityname'])
        if (a.get('recareaurl') or '').startswith('https://www.fs.usda.gov/'):
            props['area_url'] = a['recareaurl']
        features[rid] = dict(type='Feature', geometry=dict(type='Point', coordinates=[round(x, 6), round(y, 6)]),
                             properties=props)
    if data.get('exceededTransferLimit') or {f['properties']['region'] for f in features.values()} != {'colorado','oregon'}:
        raise ValueError('Incomplete agency response. Existing directory retained.')
    return dict(type='FeatureCollection', source=SERVICE, fetched_at=datetime.now(timezone.utc).isoformat(),
                features=[features[k] for k in sorted(features)])


if __name__ == '__main__':
    params = dict(where="activityname='Dispersed Camping'", geometry='-125,36.99,-102,46.4',
                  inSR=4326, outSR=4326, geometryType='esriGeometryEnvelope', f='json',
                  outFields='recareaname,recareaurl,activityname,forestname,openstatus,recareaid')
    ring = json.loads((ROOT / 'oregon/boundary.geojson').read_text())['features'][0]['geometry']['coordinates'][0]
    with urllib.request.urlopen(SERVICE + '/query?' + urllib.parse.urlencode(params), timeout=25) as response:
        collection = build(json.load(response), ring)
    (ROOT / 'dispersed.geojson').write_text(json.dumps(collection, separators=(',', ':')) + '\n')
    print('Imported', len(collection['features']), 'dispersed camping reference points')
