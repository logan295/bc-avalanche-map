"""Build the west Portland metro discovery index from a full Overpass response."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import recreation

QUERY = """[out:json][timeout:22];(
node["place"]["name"="Beaverton"](45.4,-122.95,45.6,-122.7);
way["highway"~"^(footway|path|track|bridleway|steps|cycleway)$"]["name"]["foot"!="no"]["access"!~"^(private|no)$"](45.410,-122.915,45.56,-122.695);
node["highway"="trailhead"](45.410,-122.915,45.56,-122.695);
node["information"="trailhead"](45.410,-122.915,45.56,-122.695);
);out body geom;"""


def keep(tags):
    if 'place' in tags or tags.get('footway') == 'sidewalk':
        return False
    return ('trailhead' in (tags.get('highway'), tags.get('information'))
            or re.search(r'\b(trail|loop|greenway|boardwalk)\b', tags.get('name', ''), re.I))


if __name__ == '__main__':
    data = json.loads(Path(sys.argv[1]).read_text()) if len(sys.argv)>1 else recreation.query_osm(QUERY)
    if data.get('remark'):
        raise ValueError(data['remark'])
    fc = recreation.convert({'elements':[e for e in data['elements'] if keep(e.get('tags', {}))]})
    fc['fetched_at'] = data['osm3s']['timestamp_osm_base']
    if not fc['features']:
        raise ValueError('No trails')
    for f in fc['features']:
        f['properties'] = {k:v for k,v in f['properties'].items() if v != ''}
        f['properties'].update(region='oregon', snapshot=fc['fetched_at'][:10])
    (ROOT/'static/data/oregon/metro-trails.geojson').write_text(json.dumps(fc,separators=(',',':'))+'\n')
