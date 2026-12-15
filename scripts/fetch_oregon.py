#!/usr/bin/env python3
"""Build Oregon's sourced, distributable map bundle with Python's standard library.

python3 scripts/fetch_oregon.py                # refresh core sources, reuse daily cache
python3 scripts/fetch_oregon.py --expand       # also fetch hiking/access envelopes
python3 scripts/fetch_oregon.py --from-cache   # rebuild without network

Raw responses stay in gitignored data/oregon-source. Distributable OSM-derived
GeoJSON retains IDs, node connectivity, attribution and ODbL license. A failed
required source leaves the existing bundle intact; available cached source
responses can be used and their original fetch timestamps are retained.
"""
import argparse
import concurrent.futures
from datetime import datetime,timezone
import json
import pathlib
import sys
import time
import urllib.parse
import urllib.request
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
import recreation
ROOT=pathlib.Path(__file__).resolve().parents[1]
RAW=ROOT/'data/oregon-source'
OUT=ROOT/'static/data/oregon'
BOX='41.9,-124.7,46.3,-116.4'
CORE={
 'ski-ways':f'[out:json][timeout:30];(way["piste:type"]({BOX});way["aerialway"]({BOX}););out body geom;',
 'area-ways':f'[out:json][timeout:30];way["landuse"="winter_sports"]({BOX});out body geom;',
 'peaks':f'[out:json][timeout:30];node["natural"~"^(peak|volcano)$"]["name"]({BOX});out body;',
}
AREAS={
 'mount-hood':[-121.87,45.25,-121.5,45.46], 'bachelor':[-121.77,43.94,-121.61,44.06],
 'hoodoo':[-121.9,44.35,-121.74,44.45], 'willamette':[-122.1,43.55,-121.97,43.66],
 'ashland':[-122.78,42.02,-122.62,42.13], 'anthony-lakes':[-118.32,44.91,-118.17,45.04],
 'warner-canyon':[-120.43,42.21,-120.3,42.32], 'ferguson-ridge':[-117.2,45.25,-117.03,45.37],
 'bend-trails':[-121.48,43.97,-121.32,44.1], 'smith-rock':[-121.19,44.31,-121.08,44.41],
 'crater-lake':[-122.23,42.83,-122.05,42.98], 'wallowa-lake':[-117.3,45.23,-117.17,45.34],
}
ALIASES={'Mt. Hood Meadows Ski Resort':'Mt. Hood Meadows','Hoodoo Ski Area':'Hoodoo','Timberline Lodge Ski Area':'Timberline','Willamette Pass':'Willamette Pass','Mt. Hood Skibowl':'Mt. Hood Skibowl','Mt. Bachelor':'Mt. Bachelor','Mt. Ashland Ski Area':'Mt. Ashland','Warner Canyon Ski Area':'Warner Canyon','Anthony Lakes Mountain Resort':'Anthony Lakes','Ferguson Ridge Ski Area':'Ferguson Ridge'}
MAPS={'Mt. Bachelor':'https://www.mtbachelor.com/the-mountain/maps/winter-lift-trail-map/','Mt. Hood Meadows':'https://www.skihood.com/explore/trail-maps','Hoodoo':'https://skihoodoo.com/explore/trail-map/'}
# OSM sports-centre nodes, looked up through Nominatim 2026-12-14. These areas lack
# winter_sports footprints. Points identify the mapped facility, not parking.
EXTRA=[('Cooper Spur','Cooper Spur Ski Area',2630373085,-121.6061945,45.4115718),('Summit Pass','Summit Ski Area',2630380877,-121.7459330,45.3030550)]

def query(name,text,offline=False):
 RAW.mkdir(parents=True,exist_ok=True);path=RAW/(name+'.json')
 if path.exists()and(offline or time.time()-path.stat().st_mtime<86400):return json.loads(path.read_text())
 if offline:raise FileNotFoundError('Missing cached source: '+name)
 try:
  request=urllib.request.Request(recreation.ENDPOINTS[0]+'?'+urllib.parse.urlencode({'data':text}),headers={'User-Agent':'BCMapping-local/1.0 public recreation map'})
  with urllib.request.urlopen(request,timeout=45)as response:data=json.load(response)
  if data.get('remark'):raise RuntimeError(data['remark'])
  path.write_text(json.dumps(data));return data
 except Exception:
  if path.exists():print('Using previous source response:',name,flush=True);return json.loads(path.read_text())
  raise

def expansion(item):
 name,(w,s,e,n)=item;box=f'{s},{w},{n},{e}'
 text=f'''[out:json][timeout:30];(way["piste:type"]({box});way["aerialway"]({box});relation["route"="ski"]({box});way["highway"~"^(path|footway|track|steps|cycleway|bridleway)$"]({box});nwr["amenity"="parking"]({box});nwr["highway"="trailhead"]({box});nwr["information"="trailhead"]({box});nwr["landuse"="winter_sports"]({box});nwr["sport"="climbing"]["name"]({box}););out body geom;'''
 try:return name,query(name,text)
 except Exception as error:print('Optional area unavailable:',name,str(error),flush=True);return name,None

def in_ring(point,ring):
 x,y=point;inside=False
 for a,b in zip(ring,ring[1:]+ring[:1]):
  if(a[1]>y)!=(b[1]>y)and x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]:inside=not inside
 return inside

def element_points(element):
 if element['type']=='node':return[[element['lon'],element['lat']]]
 if element['type']=='way':return[[p['lon'],p['lat']]for p in element.get('geometry',[])if 'lon'in p]
 return[[p['lon'],p['lat']]for member in element.get('members',[])for p in member.get('geometry',[])if 'lon'in p]

def build(offline=False,expand=False):
 required={name:query(name,text,offline)for name,text in CORE.items()}
 if expand:
  with concurrent.futures.ThreadPoolExecutor(max_workers=2)as pool:list(pool.map(expansion,AREAS.items()))
 boundary=json.loads((OUT/'boundary.geojson').read_text())['features'][0]['geometry']
 polygons=[boundary['coordinates']]if boundary['type']=='Polygon'else boundary['coordinates']
 def inside(p):return any(in_ring(p,poly[0])and not any(in_ring(p,h)for h in poly[1:])for poly in polygons)
 vector_names=['ski-ways','area-ways']+[name for name in AREAS if(RAW/(name+'.json')).exists()]
 elements={}
 for name in vector_names:
  for element in json.loads((RAW/(name+'.json')).read_text()).get('elements',[]):
   if any(inside(p)for p in element_points(element)):elements[(element['type'],element['id'])]=element
 fc=recreation.convert({'elements':list(elements.values())})
 fetched=datetime.fromtimestamp(min((RAW/(name+'.json')).stat().st_mtime for name in vector_names),timezone.utc).isoformat()
 fc.update(region='oregon',fetched_at=fetched,coverage='OSM ski mapping across Oregon, with locally cached trail/access envelopes. Incomplete public mapping; no live operating status.',source_envelopes=vector_names)
 peaks={}
 peak_sources=['peaks']+[name for name in ['major-peaks','volcanoes']if(RAW/(name+'.json')).exists()]
 for name in peak_sources:
  for element in json.loads((RAW/(name+'.json')).read_text()).get('elements',[]):
   tags=element.get('tags',{})
   if element['type']!='node'or not tags.get('name')or not inside([element['lon'],element['lat']]):continue
   elevation=None
   try:elevation=float(tags.get('ele',''))
   except ValueError:pass
   identifier='osm-node-'+str(element['id'])
   peaks[identifier]={'type':'Feature','geometry':{'type':'Point','coordinates':[element['lon'],element['lat']]},'properties':{'id':identifier,'name':tags['name'],'ele_m':elevation,'ele_ft':round(elevation*3.28084)if elevation is not None else None,'category':'peak','natural':tags.get('natural'),'source':'OpenStreetMap contributors','source_url':'https://www.openstreetmap.org/node/'+str(element['id']),'license':'ODbL 1.0','region':'oregon'}}
 areas=[]
 for feature in fc['features']:
  p=feature['properties']
  if p['category']!='resort'or p['name']=='Ski area':continue
  p=dict(p);p['name']=ALIASES.get(p['name'],p['name']);p.update(category='destination',kind='Resort area'if p['name']in ALIASES.values()else'Nordic / snow area',region='oregon',locator_note='Center of mapped winter-sports footprint; not an access or parking entrance.')
  if p['name']in MAPS:p['official_map_url']=MAPS[p['name']]
  areas.append({**feature,'properties':p})
 for name,source_name,identifier,lng,lat in EXTRA:
  areas.append({'type':'Feature','geometry':{'type':'Point','coordinates':[lng,lat]},'properties':{'id':'osm-node-'+str(identifier),'name':name,'source_name':source_name,'category':'destination','kind':'Resort area','region':'oregon','source':'OpenStreetMap contributors','source_url':'https://www.openstreetmap.org/node/'+str(identifier),'license':'ODbL 1.0','locator_note':'Mapped ski-area facility; not a verified parking entrance.'}})
 for feature in peaks.values():
  if feature['properties']['name']in ['Mount Hood','South Sister','Broken Top','Mount McLoughlin','Mount Thielsen','Steens Mountain']:
   areas.append({**feature,'properties':{**feature['properties'],'id':feature['properties']['id']+'-area','category':'destination','kind':'Backcountry area','locator_note':'Mapped summit locator; not a trailhead or access recommendation.'}})
 payloads={'recreation.geojson':fc,'peaks.geojson':{'type':'FeatureCollection','features':list(peaks.values()),'source':'© OpenStreetMap contributors (ODbL)','fetched_at':fetched},'destinations.geojson':{'type':'FeatureCollection','features':sorted(areas,key=lambda f:f['properties']['name']),'source':'© OpenStreetMap contributors (ODbL)','fetched_at':fetched}}
 for name,payload in payloads.items():
  path=OUT/name;temporary=path.with_suffix('.tmp');temporary.write_text(json.dumps(payload,separators=(',',':')));temporary.replace(path)
 print('Built Oregon:',len(areas),'areas,',len(fc['features']),'recreation features,',len(peaks),'named peaks/volcanoes.')

if __name__=='__main__':
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--from-cache',action='store_true');parser.add_argument('--expand',action='store_true');args=parser.parse_args()
 if args.from_cache and args.expand:parser.error('--expand needs network; omit --from-cache')
 build(args.from_cache,args.expand)
