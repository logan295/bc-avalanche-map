#!/usr/bin/env python3
"""Stream GeoJSON into an R-tree. Never load the full county export in memory."""
import argparse,collections,hashlib,json,math,os,re,sqlite3,sys,zlib
from datetime import datetime,timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import county_layers

def features(path,chunk_size=262144):
 decoder=json.JSONDecoder();buffer='';start=False;end=False
 with open(path,encoding='utf-8-sig')as stream:
  while True:
   chunk=stream.read(chunk_size);end=not chunk;buffer+=chunk
   if not start:
    match=re.search(r'"features"\s*:\s*\[',buffer)
    if not match:
     if end or len(buffer)>1048576:raise ValueError('No GeoJSON feature collection found.')
     continue
    buffer=buffer[match.end():];start=True
   while True:
    buffer=buffer.lstrip(' \t\r\n,')
    if buffer.startswith(']'):return
    if not buffer:break
    try:feature,index=decoder.raw_decode(buffer)
    except json.JSONDecodeError:
     if end:raise ValueError('Incomplete GeoJSON export.')
     break
    if not isinstance(feature,dict)or feature.get('type')!='Feature':raise ValueError('Invalid GeoJSON feature.')
    yield feature;buffer=buffer[index:]
   if end:raise ValueError('Incomplete GeoJSON feature array.')

def bounds(geometry):
 box=[180,90,-180,-90]
 def scan(c):
  if c and isinstance(c[0],(int,float)):
   x,y=c[:2]
   if not math.isfinite(x)or not math.isfinite(y)or abs(x)>180 or abs(y)>90:raise ValueError('County source must use WGS84 longitude/latitude.')
   box[0]=min(box[0],x);box[1]=min(box[1],y);box[2]=max(box[2],x);box[3]=max(box[3],y)
  else:
   for part in c:scan(part)
 scan(geometry['coordinates']);return box

def run(zoning,taxlots,output=None):
 output=Path(output or county_layers.DATABASE);output.parent.mkdir(parents=True,exist_ok=True);stage=output.with_suffix('.building.sqlite3')
 if stage.exists():stage.unlink()
 c=sqlite3.connect(stage);c.executescript('CREATE TABLE features(id INTEGER PRIMARY KEY,layer TEXT,code TEXT,feature BLOB);CREATE INDEX feature_layer ON features(layer);CREATE VIRTUAL TABLE feature_bounds USING rtree(id,w,e,s,n);CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT);')
 counts={};categories=collections.Counter();extent=[180,90,-180,-90];sources={}
 for layer,path in [('zoning',zoning),('taxlots',taxlots)]:
  count=0
  for original in features(path):
   count+=1;g=original.get('geometry')
   if not g or g.get('type')not in('Polygon','MultiPolygon'):raise ValueError('Unsupported county geometry.')
   box=bounds(g);p=original.get('properties')or{};code=str(p.get('LUD')or'Unspecified')if layer=='zoning'else str(p.get('TLNO')or p.get('CID')or count)
   if layer=='zoning':categories[code]+=1
   feature={'type':'Feature','geometry':g,'properties':{'id':'washco-'+layer+'-'+str(p.get('OBJECTID')or count),'name':('District '+code)if layer=='zoning'else('Tax lot '+code),'category':'county_zoning'if layer=='zoning'else'county_taxlot','district':code if layer=='zoning'else None,'tax_lot':code if layer=='taxlots'else None,'source':'Washington County · '+county_layers.LAYERS[layer],'source_file':Path(path).name,'region':'oregon','attributes':p}}
   row=c.execute('INSERT INTO features(layer,code,feature)VALUES(?,?,?)',(layer,code,zlib.compress(json.dumps(feature,separators=(',',':'),ensure_ascii=False).encode(),6)));w,s,e,n=box;c.execute('INSERT INTO feature_bounds VALUES(?,?,?,?,?)',(row.lastrowid,w,e,s,n));extent=[min(extent[0],w),min(extent[1],s),max(extent[2],e),max(extent[3],n)]
   if count%10000==0:c.commit();print(layer+': '+str(count)+' indexed',flush=True)
  counts[layer]=count;sources[layer]={'file':Path(path).name,'bytes':Path(path).stat().st_size};c.commit();print(layer+': '+str(count)+' complete',flush=True)
 meta={'ready':True,'counts':counts,'categories':dict(sorted(categories.items())),'bounds':extent,'sources':sources,'imported_at':datetime.now(timezone.utc).isoformat()}
 for k,v in meta.items():c.execute('INSERT INTO metadata VALUES(?,?)',(k,json.dumps(v)))
 c.commit();c.close();os.replace(stage,output);print('Published county layers '+json.dumps(counts),flush=True)

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--zoning',required=True,type=Path);p.add_argument('--taxlots',required=True,type=Path);p.add_argument('--output',type=Path);a=p.parse_args();run(a.zoning,a.taxlots,a.output)
