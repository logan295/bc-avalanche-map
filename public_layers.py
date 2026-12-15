"""Public agency vectors for Google 3D. No invented access, connections or contours."""
import concurrent.futures,hashlib,json,math,os,tempfile,threading,time,urllib.parse,urllib.request,weakref
from datetime import datetime,timezone
from recreation import distance
from regions import region_for_bounds
CACHE=os.path.join(os.path.dirname(__file__),'data','public-layers')
FS='https://apps.fs.usda.gov/arcx/rest/services/EDW/'
USGS='https://carto.nationalmap.gov/arcgis/rest/services/contours/MapServer/'
BLM='https://gis.blm.gov/arcgis/rest/services/transportation/BLM_Natl_GTLF_Public_Display/MapServer/'
SOURCES={
 'trails':[(FS+'EDW_TrailNFSPublish_01/MapServer/0','1=1')],
 'roads':[(FS+'EDW_RoadBasic_01/MapServer/0','1=1')],
 'mvum':[(FS+'EDW_MVUM_02/MapServer/1',"symbol IN ('1','2','3','4','11','12')"),(FS+'EDW_MVUM_02/MapServer/2',"symbol IN ('1','5','6','7','8','9','10','11','12','16')")],
 'blm':[(BLM+str(i),'1=1')for i in range(8)],
 'contours':[(USGS+str(i),'1=1')for i in [25,26,27,33,34,35]],
}
_lock=threading.Lock();_keys=weakref.WeakValueDictionary();_cache_lock=threading.RLock();_network=threading.BoundedSemaphore(3)

def read_cache(path):
 """Deletion/corruption/permissions are cache misses, not map failures."""
 try:
  with _cache_lock,open(path,encoding='utf-8')as stream:
   value=json.load(stream);stamp=os.fstat(stream.fileno()).st_mtime
  if not isinstance(value,dict)or not isinstance(value.get('features'),list):return None,None
  return value,stamp
 except(OSError,ValueError,TypeError):return None,None

def prune_cache():
 try:
  with _cache_lock:
   files=[]
   with os.scandir(CACHE)as entries:
    for entry in entries:
     if not entry.name.endswith('.json'):continue
     try:files.append((entry.stat().st_mtime,entry.path))
     except OSError:continue
   for _,path in sorted(files)[:-128]:
    try:os.unlink(path)
    except OSError:pass
 except OSError:pass

def write_cache(path,result):
 """Unique temporary files also avoid collisions with another local server/process."""
 temp=None
 try:
  os.makedirs(CACHE,exist_ok=True)
  with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',dir=CACHE,prefix='public-',suffix='.tmp',delete=False)as stream:
   temp=stream.name;json.dump(result,stream,separators=(',',':'))
  with _cache_lock:os.replace(temp,path)
  temp=None;prune_cache();return True
 except OSError:return False
 finally:
  if temp:
   try:os.unlink(temp)
   except OSError:pass

def validate_bounds(bounds):
 if len(bounds)!=4 or not all(isinstance(v,(float,int))and math.isfinite(v)for v in bounds):raise ValueError('Provide west,south,east,north coordinates.')
 w,s,e,n=bounds
 region_for_bounds(bounds)
 if e-w>10.0000001 or n-s>7.0000001:raise ValueError('Zoom in for detailed public routes and contours.')
 return[math.floor(w*100)/100,math.floor(s*100)/100,math.ceil(e*100)/100,math.ceil(n*100)/100]

def clip_segment(a,b,box):
 w,s,e,n=box;dx=b[0]-a[0];dy=b[1]-a[1];lo=0;hi=1
 for p,q in [(-dx,a[0]-w),(dx,e-a[0]),(-dy,a[1]-s),(dy,n-a[1])]:
  if p==0:
   if q<0:return None
  else:
   t=q/p
   if p<0:lo=max(lo,t)
   else:hi=min(hi,t)
   if lo>hi:return None
 return[[a[0]+lo*dx,a[1]+lo*dy],[a[0]+hi*dx,a[1]+hi*dy]]

def clip_paths(paths,box):
 out=[]
 for path in paths:
  line=[]
  for a,b in zip(path,path[1:]):
   if not all(math.isfinite(v)for c in [a,b]for v in c[:2]):continue
   part=clip_segment(a,b,box)
   if part and part[0]!=part[1]:
    if line and all(abs(line[-1][i]-part[0][i])<1e-9 for i in range(2)):line.append(part[1])
    else:
     if len(line)>1:out.append(line)
     line=part
   else:
    if len(line)>1:out.append(line)
    line=[]
  if len(line)>1:out.append(line)
 return out

def convert(features,source,url,bounds):
 out=[];layer=int(url.rsplit('/',1)[-1])
 for item in features:
  attributes=item.get('attributes')or{};a={k.lower():v for k,v in attributes.items()};paths=clip_paths((item.get('geometry')or{}).get('paths',[]),bounds)
  if not paths:continue
  oid=a.get('objectid');name=a.get('trail_name')or a.get('name')or a.get('route_name')or a.get('primary_route_name')or a.get('prim_route_nm')or'Unnamed '+('trail'if source=='trails'else'route')
  unit={1:'ft',2:'m'}.get(a.get('contourunits'),'unknown units')
  if source=='contours':name=str(a.get('contourelevation','Unknown'))+' '+unit+' contour'
  record=url+'/query?'+urllib.parse.urlencode({'where':'objectid='+str(oid),'outFields':'*','returnGeometry':'false','f':'pjson'})
  p={'id':source+'-'+str(layer)+'-'+str(oid),'name':name,'category':'contour'if source=='contours'else'agency_route','source':'USGS 3DEP / The National Map'if source=='contours'else'Bureau of Land Management'if source=='blm'else'USDA Forest Service','source_url':record,'dataset':source,'layer_id':layer,'route_number':a.get('trail_no')or a.get('id')or'','length_m':round(sum(distance(x,y)for line in paths for x,y in zip(line,line[1:]))),'attributes':attributes,'geometry_clipped_to_view':True,'elevation':a.get('contourelevation'),'elevation_unit':unit,'index_contour':source=='contours'and layer in [11,16,25,33]}
  p['source_length_m']=(a.get('gis_miles')*1609.344)if isinstance(a.get('gis_miles'),(float,int))else None
  out.append({'type':'Feature','properties':p,'geometry':{'type':'LineString','coordinates':paths[0]}if len(paths)==1 else{'type':'MultiLineString','coordinates':paths}})
 return out

def query_layer(url,where,bounds,limit=800):
 out=[];offset=0
 while True:
  params={'f':'json','where':where,'geometry':','.join(map(str,bounds)),'geometryType':'esriGeometryEnvelope','inSR':4326,'outSR':4326,'spatialRel':'esriSpatialRelIntersects','outFields':'*','returnGeometry':'true','geometryPrecision':6,'resultOffset':offset,'resultRecordCount':min(400,limit-offset),'orderByFields':'objectid ASC'}
  if url.startswith(USGS):params['maxAllowableOffset']=(bounds[2]-bounds[0])/1600
  req=urllib.request.Request(url+'/query?'+urllib.parse.urlencode(params),headers={'User-Agent':'BCMapping public source overlay/1.0'})
  if not _network.acquire(timeout=3):raise RuntimeError('Public source is busy. Retry shortly.')
  try:
   with urllib.request.urlopen(req,timeout=12)as response:data=json.load(response)
  finally:_network.release()
  if data.get('error'):raise RuntimeError('Agency data service could not return this layer.')
  rows=data.get('features',[]);out.extend(rows);more=bool(data.get('exceededTransferLimit'))
  if not more or not rows or len(out)>=limit:return out,more
  offset+=len(rows)

def get_layer(source,bounds,detail='fine'):
 if source not in SOURCES:raise ValueError('Unknown public map source.')
 bounds=validate_bounds(bounds)
 if source=='contours'and detail!='coarse'and(bounds[2]-bounds[0]>.5000001 or bounds[3]-bounds[1]>.4000001):raise ValueError('Zoom closer to load USGS topographic contours.')
 if detail not in ['coarse','medium','fine']:raise ValueError('Unknown contour detail.')
 endpoints=SOURCES[source]
 if source=='contours':endpoints=[(USGS+str(i),'1=1')for i in([11]if detail=='coarse'else[16,18]if detail=='medium'else[25,26,33,34])]
 limit=240 if source=='contours'else 500 if source=='blm'else 800
 key=hashlib.sha256(json.dumps(['view-budget-v4',source,detail,bounds,limit]).encode()).hexdigest()[:24]
 path=os.path.join(CACHE,key+'.json')
 with _lock:
  lock=_keys.setdefault(key,threading.Lock())
 with lock:
  old,stamp=read_cache(path)
  if old and time.time()-stamp<(300 if old.get('warnings')else 7*86400):return old
  features=[];warnings=[]
  def load(item):
   url,where=item
   try:
    rows,capped=query_layer(url,where,bounds,limit=limit);return convert(rows,source,url,bounds),(['Source detail is limited at this scale; zoom closer for remaining records.']if capped else[])
   except Exception:return [],[{'trails':'Some Forest Service trail records','roads':'Some forest road records','mvum':'Some motor-vehicle designations','blm':'Some BLM route records','contours':'Some USGS contour records'}[source]+' are unavailable; coverage is incomplete.']
  with concurrent.futures.ThreadPoolExecutor(max_workers=3)as pool:
   for rows,notes in pool.map(load,endpoints):features.extend(rows);warnings.extend(notes)
  if warnings and not features and old:
   return{**old,'stale':True,'warnings':['Showing cached agency data; the source is unavailable.']}
  if warnings and len(warnings)==len(endpoints)and not features:raise RuntimeError('The public '+source+' service is temporarily unavailable.')
  # BLM display layers may repeat a trail under a broad public-trails category.
  seen=set();unique=[]
  for f in features:
   a={k.lower():v for k,v in f['properties']['attributes'].items()};identifier=a.get('globalid')or f['properties']['id']
   if identifier not in seen:seen.add(identifier);unique.append(f)
  result={'type':'FeatureCollection','features':unique,'dataset':source,'bounds':bounds,'detail':detail,'fetched_at':datetime.now(timezone.utc).isoformat(),'warnings':sorted(set(warnings)),'coverage':'Federal records only; not all Colorado or Oregon trails. Geometry is clipped to this map view. Published designations are not live closure or passability reports.'}
  if not write_cache(path,result):result['cache_status']='unavailable'
  return result
