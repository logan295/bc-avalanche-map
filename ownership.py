"""Read-only BLM ownership gateway: fixed public service, validated query, bounded cache."""
import collections,json,math,threading,time,urllib.parse,urllib.request
BASE='https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_LimitedScale/MapServer'
ALLOWED={7,8,9,10,11,13,14,15,16}
_cache=collections.OrderedDict();_guard=threading.Lock();_locks={};_network=threading.BoundedSemaphore(3)

def validate(layer,bounds,lod):
 if layer not in ALLOWED:raise ValueError('Unknown ownership category.')
 if not isinstance(lod,int)or not 4<=lod<=11:raise ValueError('Invalid ownership detail.')
 if len(bounds)!=4 or not all(isinstance(v,(float,int))and math.isfinite(v)for v in bounds):raise ValueError('Provide a valid map envelope.')
 w,s,e,n=bounds
 if not(-180<=w<e<=180 and -85<=s<n<=85)or e-w>8.5 or n-s>6:raise ValueError('Zoom closer to load ownership.')
 return layer,tuple(round(v,6)for v in bounds),lod

def lookup(layer,bounds,lod):
 key=validate(layer,bounds,lod)
 with _guard:
  cached=_cache.get(key)
  if cached and time.monotonic()-cached[0]<86400:_cache.move_to_end(key);return cached[1]
  if len(_locks)>128:_locks.clear()
  lock=_locks.setdefault(key,threading.Lock())
 with lock:
  with _guard:
   cached=_cache.get(key)
   if cached and time.monotonic()-cached[0]<86400:return cached[1]
  w,s,e,n=key[1];params={'f':'geojson','where':'1=1','geometry':json.dumps({'xmin':w,'ymin':s,'xmax':e,'ymax':n}),'geometryType':'esriGeometryEnvelope','inSR':4326,'outSR':4326,'spatialRel':'esriSpatialRelIntersects','outFields':'OBJECTID,ADMIN_AGENCY_CODE,ADMIN_UNIT_NAME','returnGeometry':'true','geometryPrecision':6,'maxAllowableOffset':360/(256*2**(lod*2))*.65,'resultRecordCount':600}
  request=urllib.request.Request(BASE+'/'+str(layer)+'/query?'+urllib.parse.urlencode(params),headers={'User-Agent':'BCMapping public ownership/1.0'})
  with _network,urllib.request.urlopen(request,timeout=20)as response:
   body=response.read(8*1024*1024+1)
  if len(body)>8*1024*1024:raise RuntimeError('Ownership detail is too large; zoom closer.')
  data=json.loads(body)
  if data.get('error')or not isinstance(data.get('features'),list):raise RuntimeError('The BLM ownership category is temporarily unavailable.')
  with _guard:
   _cache[key]=(time.monotonic(),data,len(body));_cache.move_to_end(key)
   while len(_cache)>24 or sum(entry[2]for entry in _cache.values())>24*1024*1024:_cache.popitem(last=False)
  return data
