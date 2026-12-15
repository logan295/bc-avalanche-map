"""Indexed, local Washington County user-provided polygon datasets."""
from contextlib import closing
import json,math,sqlite3,zlib
from pathlib import Path
DATABASE=Path(__file__).resolve().parent/'data'/'washington-county.sqlite3'
LAYERS={'zoning':'Land-use districts','taxlots':'Tax lots'}

def connect(path=None):
 p=Path(path or DATABASE)
 if not p.exists():raise RuntimeError('County layers are being prepared.')
 c=sqlite3.connect('file:'+str(p)+'?mode=ro',uri=True,timeout=5);c.row_factory=sqlite3.Row;return closing(c)

def status(path=None):
 try:
  with connect(path)as c:return {r['key']:json.loads(r['value'])for r in c.execute('SELECT key,value FROM metadata')}
 except RuntimeError:return {'ready':False}

def query(layer,bounds,limit=500,path=None):
 if layer not in LAYERS:raise ValueError('Unknown county layer.')
 if len(bounds)!=4 or not all(isinstance(v,(int,float))and math.isfinite(v)for v in bounds):raise ValueError('Invalid map bounds.')
 w,s,e,n=bounds
 if w>=e or s>=n or e-w>1.5 or n-s>1.2:raise ValueError('Zoom closer to see individual districts and tax lots.')
 limit=max(1,min(int(limit),800))
 with connect(path)as c:
  lo,hi,count=c.execute('SELECT min(id),max(id),count(*) FROM features INDEXED BY feature_layer WHERE layer=?',[layer]).fetchone()
  # Imports use contiguous layer IDs. Read the R-tree alone when that invariant holds.
  if lo is not None and hi-lo+1==count:
   sql=' FROM feature_bounds b WHERE b.id BETWEEN ? AND ? AND b.w<=? AND b.e>=? AND b.s<=? AND b.n>=?';args=[lo,hi,e,w,n,s]
  else:
   sql=' FROM feature_bounds b CROSS JOIN features f INDEXED BY feature_layer ON f.id=b.id WHERE f.layer=? AND b.w<=? AND b.e>=? AND b.s<=? AND b.n>=?';args=[layer,e,w,n,s]
  total=c.execute('SELECT count(*)'+sql,args).fetchone()[0]
  # Select small IDs first; never sort or window hundreds of thousands of polygon blobs.
  if e-w>.12 or n-s>.1:
   ids='SELECT id FROM (SELECT b.id,row_number() OVER (PARTITION BY CAST(((b.w+b.e)/2-?)/? AS INT),CAST(((b.s+b.n)/2-?)/? AS INT) ORDER BY b.id) AS slot'+sql+') ORDER BY slot,id LIMIT ?';params=[w,(e-w)/12,s,(n-s)/10,*args,limit]
  else:
   ids='SELECT b.id'+sql+' ORDER BY abs((b.w+b.e)/2-?)+abs((b.s+b.n)/2-?),b.id LIMIT ?';params=[*args,(w+e)/2,(s+n)/2,limit]
  rows=c.execute('SELECT feature FROM features WHERE id IN ('+ids+')',params)
  features=[json.loads(zlib.decompress(r['feature']))for r in rows]
 return {'type':'FeatureCollection','features':features,'total':total,'returned':len(features),'truncated':len(features)<total,'layer':layer,'source':'User-provided Washington County GeoJSON','coverage':'Source district and tax-lot geometry; not a live land-use or property-access determination.'}
