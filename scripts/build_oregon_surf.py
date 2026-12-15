"""Refresh factual public spot names/rounded coordinates; no guide or forecast text is retained."""
import concurrent.futures,html,json,re,urllib.request
from datetime import datetime,timezone
CHECKED=datetime.now(timezone.utc).date().isoformat()
from pathlib import Path
root=Path(__file__).resolve().parents[1]
directory='https://www.surf-forecast.com/provinces/Oregon/breaks'
s=urllib.request.urlopen(urllib.request.Request(directory,headers={'User-Agent':'Mozilla/5.0'}),timeout=20).read().decode()
paths=list({path.split('/')[2]:path for path in re.findall(r'href="(/breaks/[^"#?]+)',s)}.values())
def fetch(path):
 url='https://www.surf-forecast.com'+path
 try:
  req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'})
  s=urllib.request.urlopen(req,timeout=15).read().decode()
  lat=float(re.search(r'class="latitude" title="([-\d.]+)"',s)[1]);lon=float(re.search(r'class="longitude" title="([-\d.]+)"',s)[1])
  title=html.unescape(re.sub('<[^>]+>','',re.search(r'<h1[^>]*>(.*?)</h1>',s,re.S)[1])).strip()
  name=re.sub(r'\s+(?:48 hour detailed |7 Day |10 Day )?Surf Forecast.*','',title,flags=re.I).strip()
  name=re.sub(r'\s+48 hour detailed$','',name,flags=re.I)
  if not 41.9<=lat<=46.3 or not -124.8<=lon<=-123.5:return {'error':name+' outside Oregon coast bounds'}
  slug=path.split('/')[2]
  return {'type':'Feature','geometry':{'type':'Point','coordinates':[lon,lat]},'properties':{'id':'surf-or-'+slug.lower(),'name':name,'category':'surf','kind':'Surf spot','region':'oregon','source':'Surf-Forecast public spot locator','source_url':url,'coordinate_precision_degrees':0.01,'location_accuracy':'Approximate coastal spot locator (source rounded to 0.01°); not a mapped entry point or parking location.','checked_at':CHECKED}}
 except Exception as e:return {'error':path+' '+str(e)}
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:results=list(pool.map(fetch,paths))
features=[r for r in results if r.get('type')=='Feature'];errors=[r['error'] for r in results if 'error' in r]
if errors:raise RuntimeError('Directory refresh incomplete; existing file preserved. '+repr(errors))
by_id={f['properties']['id']:f for f in features}
for alias,target in {'surf-or-smugglers-cove-1':'surf-or-oswald-west-state-park','surf-or-coos-bay-bastendorf-beach':'surf-or-bastendorff-beach'}.items():
    if alias in by_id and target in by_id:
        item=by_id.pop(alias);by_id[target]['properties'].setdefault('aliases',[]).append(item['properties']['name']);by_id[target]['properties'].setdefault('additional_sources',[]).append(item['properties']['source_url'])
renames={'Oswald State Park/Short Sands':'Short Sands / Oswald West','Cannon Beach/Tolovana Beach':'Cannon Beach / Tolovana','Indian Beach/Ecola State Park':'Indian Beach / Ecola','Winchesteer Bay/Umpqua Jetty':'Winchester Bay / Umpqua Jetty','Neakahine Point':'Neahkahnie Point','Devil s Punch Beverly Beach':'Beverly Beach / Devils Punchbowl','Taft (Siltetz River)':'Taft / Siletz River','Brookings/South Jetty':'Brookings / South Jetty'}
for item in by_id.values():
    old=item['properties']['name']
    if old in renames:item['properties']['source_name']=old;item['properties']['name']=renames[old]
supplement=json.loads((root/'static/oregon-surf-supplement.geojson').read_text())
for feature in supplement['features']:by_id.setdefault(feature['properties']['id'],feature)
features=sorted(by_id.values(),key=lambda f:-f['geometry']['coordinates'][1])
fc={'type':'FeatureCollection','name':'Oregon public surf spot locators','coverage_note':'Publicly documented surf locators from the cited directory. Names may describe adjacent breaks or aliases; not a verified inventory of every break or legal beach access. Coordinates retain the source precision.','source_directory':'https://www.surf-forecast.com/provinces/Oregon/breaks','checked_at':CHECKED,'features':features}
(root/'static/oregon-surf-spots.geojson').write_text(json.dumps(fc,indent=2)+'\n')
print(json.dumps({'features':len(features),'errors':errors,'spots':[f['properties']['name'] for f in features]}))
