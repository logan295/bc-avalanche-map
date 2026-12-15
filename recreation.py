"""Public OSM recreation data; cached on disk, no private guidebook content."""
import hashlib, json, math, os, threading, time, urllib.parse, urllib.request
from datetime import datetime, timezone
from regions import region_for_bounds, get_region
HERE=os.path.dirname(__file__)
CACHE=os.path.join(HERE,'data','recreation')
LOCK=threading.Lock()
ENDPOINTS=(os.environ.get('OVERPASS_API_URL','https://maps.vk.com/osm/tools/overpass/api/interpreter'),'https://overpass.private.coffee/api/interpreter')

def query_osm(query):
    last=None
    for endpoint in ENDPOINTS:
        try:
            req=urllib.request.Request(endpoint+'?'+urllib.parse.urlencode({'data':query}),headers={'User-Agent':'BCMapping-local/1.0 public recreation map'})
            with urllib.request.urlopen(req,timeout=35) as response:
                if 'json' not in response.headers.get('Content-Type',''):raise RuntimeError('Trail endpoint returned an invalid response.')
                data=json.load(response)
            if data.get('remark'): raise RuntimeError('Public map query was incomplete; retry a smaller area.')
            return data
        except Exception as error: last=error
    raise RuntimeError('Public trail service is unavailable. Try again later.') from last

def distance(a,b):
    lo1,la1=map(math.radians,a[:2]);lo2,la2=map(math.radians,b[:2])
    h=math.sin((la2-la1)/2)**2+math.cos(la1)*math.cos(la2)*math.sin((lo2-lo1)/2)**2
    return 6371000*2*math.asin(min(1,math.sqrt(h)))

def convert(data):
    features=[]
    for el in data.get('elements',[]):
        tags=el.get('tags',{});kind=el['type'];geometry=None
        if kind=='node': geometry={'type':'Point','coordinates':[el['lon'],el['lat']]}
        elif kind=='way':
            coords=[[p['lon'],p['lat']] for p in el.get('geometry',[]) if 'lon' in p]
            if len(coords)<2: continue
            if tags.get('amenity')=='parking' or tags.get('landuse')=='winter_sports' or tags.get('tourism') in ('camp_site','camp_pitch','alpine_hut','wilderness_hut'):
                geometry={'type':'Point','coordinates':[sum(p[0] for p in coords)/len(coords),sum(p[1] for p in coords)/len(coords)]}
            else: geometry={'type':'LineString','coordinates':coords}
        elif kind=='relation':
            lines=[[[p['lon'],p['lat']] for p in m.get('geometry',[]) if 'lon' in p] for m in el.get('members',[]) if m.get('type')=='way']
            lines=[line for line in lines if len(line)>1]
            if lines: geometry={'type':'MultiLineString','coordinates':lines}
        if not geometry: continue
        piste=tags.get('piste:type','');aerialway=tags.get('aerialway','')
        category=('parking' if tags.get('amenity')=='parking' else 'trailhead' if tags.get('highway')=='trailhead' or tags.get('information')=='trailhead' else 'camp' if tags.get('tourism') in ('camp_site','camp_pitch','alpine_hut','wilderness_hut') else 'resort' if tags.get('landuse')=='winter_sports' else 'lift' if aerialway else 'tour' if piste=='skitour' or tags.get('route')=='ski' else 'piste' if piste else 'climb' if tags.get('sport')=='climbing' else 'trail')
        lines=([geometry['coordinates']] if geometry['type']=='LineString' else geometry['coordinates'] if geometry['type']=='MultiLineString' else [])
        length=sum(distance(a,b) for line in lines for a,b in zip(line,line[1:]))
        fallback={'parking':'Mapped parking','trailhead':'Trailhead','lift':'Ski lift','resort':'Ski area','piste':'Unnamed ski run','tour':'Mapped ski route','trail':'Unnamed trail','climb':'Climbing area','camp':'Mapped campsite or hut'}
        p={'id':f"osm-{kind}-{el['id']}",'name':tags.get('name') or tags.get('piste:name') or fallback[category], 'category':category,'source':'OpenStreetMap contributors','source_url':f"https://www.openstreetmap.org/{kind}/{el['id']}",'license':'ODbL 1.0','length_m':round(length),'difficulty':tags.get('piste:difficulty') or tags.get('sac_scale') or tags.get('mtb:scale') or '', 'description':tags.get('description',''),'access':tags.get('access',''),'foot':tags.get('foot',''),'bicycle':tags.get('bicycle',''),'ski':tags.get('ski',''),'highway':tags.get('highway',''),'mtb_scale':tags.get('mtb:scale',''),'sac_scale':tags.get('sac_scale',''),'motor_vehicle':tags.get('motor_vehicle',''),'motorcar':tags.get('motorcar',''),'tracktype':tags.get('tracktype',''),'smoothness':tags.get('smoothness',''),'trail_visibility':tags.get('trail_visibility',''),'piste_type':piste,'opening_hours':tags.get('opening_hours',''),'fee':tags.get('fee',''),'surface':tags.get('surface',''),'elevation_m':tags.get('ele',''),'winter_service':tags.get('winter_service',''),'seasonal':tags.get('seasonal',''),'oneway':tags.get('oneway',''),'piste_oneway':tags.get('piste:oneway','')}
        if kind=='way' and geometry['type']=='LineString': p['node_ids']=el.get('nodes',[])
        features.append({'type':'Feature','geometry':geometry,'properties':p})
    return {'type':'FeatureCollection','features':features,'source':'© OpenStreetMap contributors (ODbL)','fetched_at':datetime.now(timezone.utc).isoformat(),'coverage':'Community mapping. Not a complete ski guide, access or closure report. Geometry does not establish winter access or safety.'}

def bundled_oregon(bounds):
    """A dated public-data fallback, restricted to features intersecting this view."""
    path=os.path.join(HERE,'static','data','oregon','recreation.geojson')
    if not os.path.isfile(path):return None
    with open(path) as stream:fc=json.load(stream)
    w,s,e,n=bounds
    def intersects(feature):
        g=feature['geometry'];coords=([g['coordinates']] if g['type']=='Point' else g['coordinates'] if g['type']=='LineString' else [p for line in g['coordinates'] for p in line])
        return bool(coords) and min(p[0] for p in coords)<=e and max(p[0] for p in coords)>=w and min(p[1] for p in coords)<=n and max(p[1] for p in coords)>=s
    features=[f for f in fc['features'] if intersects(f)]
    if not features:return None
    return {**fc,'features':features,'bounds':list(bounds),'stale':True,'warnings':['Live refresh unavailable; showing bundled public mapping.']}

def _get_osm_recreation(bounds):
    w,s,e,n=bounds
    region=region_for_bounds(bounds)
    if e-w>.5 or n-s>.4: raise ValueError('Zoom in to load detailed trails and parking.')
    # Cache by rounded view. Queries use the exact same rounded envelope.
    w=math.floor(w*100)/100;s=math.floor(s*100)/100;e=math.ceil(e*100)/100;n=math.ceil(n*100)/100
    key=hashlib.sha256(f'v3:{w},{s},{e},{n}'.encode()).hexdigest()[:20]
    os.makedirs(CACHE,exist_ok=True);path=os.path.join(CACHE,key+'.json')
    if os.path.exists(path) and time.time()-os.path.getmtime(path)<7*86400:
        with open(path) as f:return json.load(f)
    bbox=f'{s},{w},{n},{e}'
    query=f'''[out:json][timeout:30];(
      way["piste:type"]({bbox}); way["aerialway"]({bbox});
      relation["route"="ski"]({bbox});
      way["highway"~"^(path|footway|track|steps|cycleway|bridleway)$"]({bbox});
      nwr["amenity"="parking"]({bbox}); nwr["highway"="trailhead"]({bbox});
      nwr["information"="trailhead"]({bbox}); nwr["landuse"="winter_sports"]({bbox});
      nwr["sport"="climbing"]["name"]({bbox});
      nwr["tourism"~"^(camp_site|camp_pitch|alpine_hut|wilderness_hut)$"]({bbox});
    );out body geom;'''
    with LOCK:
        if os.path.exists(path) and time.time()-os.path.getmtime(path)<7*86400:
            with open(path) as f:return json.load(f)
        try:fc=convert(query_osm(query))
        except RuntimeError:
            fallback=bundled_oregon(bounds) if region=='oregon' else None
            if fallback:return fallback
            raise
        fc['bounds']=[w,s,e,n]
        temp=path+'.tmp'
        with open(temp,'w') as f:json.dump(fc,f,separators=(',',':'))
        os.replace(temp,path)
    return fc

_PLACE_CACHE = {}
_PLACE_LOCK = threading.Lock()

def find_places(query, region='colorado'):
    """Exact public place-name lookup when Google's optional Geocoding API is unavailable."""
    import re
    selected=get_region(region)
    if not isinstance(query,str) or not 2<=len(query.strip())<=160:
        raise ValueError('Enter a town, named trailhead or peak in '+selected['name']+'.')
    name=re.sub(r',?\s+(?:Colorado|Oregon)(?:,?\s+(?:USA|United States))?$', '',query.strip(),flags=re.I)
    key=region+':'+name.casefold()
    with _PLACE_LOCK:
        cached=_PLACE_CACHE.get(key)
        if cached and time.time()-cached[0]<86400:return cached[1]
    expression=json.dumps('^'+re.escape(name)+'$')
    w,s,e,n=selected['bounds']
    box=f'{s},{w},{n},{e}'
    # Name index lookup first avoids scanning every Colorado trail/peak with a regex.
    exact=json.dumps(name)
    raw=query_osm(f'[out:json][timeout:15];node["place"]["name"={exact}]({box});out 8;')
    places=[]
    for item in raw.get('elements',[]):
        center=item.get('center',item);lat=center.get('lat');lng=center.get('lon')
        if not isinstance(lat,(float,int)) or not isinstance(lng,(float,int)):continue
        if not(w<=lng<=e and s<=lat<=n):continue
        places.append({'name':item.get('tags',{}).get('name',name),'coord':[lng,lat],
            'place_id':'osm-'+item['type']+'-'+str(item['id']), 'source':'OpenStreetMap contributors',
            'source_url':'https://www.openstreetmap.org/'+item['type']+'/'+str(item['id'])})
    result={'places':places,'source':'OpenStreetMap contributors (ODbL)','coverage':'Named '+selected['name']+' places only; not address geocoding.'}
    with _PLACE_LOCK:
        if len(_PLACE_CACHE)>200:_PLACE_CACHE.clear()
        _PLACE_CACHE[key]=(time.time(),result)
    return result


def get_recreation(bounds):
    """Prefer complete local agency records; merge cached OSM as an independent network."""
    if len(bounds)!=4 or not all(isinstance(v,(int,float)) and math.isfinite(v) for v in bounds):raise ValueError('Provide valid map bounds.')
    w,s,e,n=bounds
    if w>=e or s>=n or e-w>.5000001 or n-s>.4000001:raise ValueError('Zoom in to load detailed trails and parking.')
    region=region_for_bounds(bounds)
    region_id=region['id'] if isinstance(region,dict) else region
    if region_id=='colorado':
        try:
            import colorado_trails
            source=colorado_trails.query(bounds,limit=20000)
            if source['features']:
                features=colorado_trails.routing_features(source)
                # Reuse locally cached topology without waiting on the public Overpass service.
                w,s,e,n=bounds
                for path in sorted(__import__('glob').glob(os.path.join(CACHE,'*.json')))[-64:]:
                    try:
                        with open(path) as stream:cached=json.load(stream)
                        cb=cached.get('bounds',[])
                        if len(cb)==4 and cb[0]<=e and cb[2]>=w and cb[1]<=n and cb[3]>=s:features.extend(cached.get('features',[]))
                    except (OSError,ValueError):continue
                unique={f['properties']['id']:f for f in features}
                return {**source,'features':list(unique.values()),'coverage':source['coverage']+' Exact agency endpoints connect only within their source layer; OSM topology remains independent.','warnings':['Source result limit reached; coverage incomplete.'] if source.get('truncated') else []}
        except (RuntimeError,OSError):pass
    return _get_osm_recreation(bounds)
