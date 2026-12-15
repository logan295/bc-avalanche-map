#!/usr/bin/env python3
"""Resume a full CPW/COTREX snapshot; publish it only after every source ID is present."""
import argparse, concurrent.futures, gzip, json, math, os, sqlite3, sys, time, urllib.parse, urllib.request, zlib
from datetime import datetime,timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import colorado_trails as catalog

def fetch(layer,parameters):
    url=catalog.SERVICE+'/'+str(layer)+'/query';data=urllib.parse.urlencode({'f':'json',**parameters}).encode()
    for attempt in range(3):
        try:
            req=urllib.request.Request(url,data=data,headers={'User-Agent':'BC-Mapping/1.0 public-trail-import','Accept-Encoding':'gzip'})
            with urllib.request.urlopen(req,timeout=40)as r:
                raw=r.read();raw=gzip.decompress(raw)if r.headers.get('Content-Encoding')=='gzip'else raw;result=json.loads(raw)
            if result.get('error'):raise RuntimeError('Source query failed: '+str(result['error'].get('code')))
            return result
        except Exception:
            if attempt==2:raise
            time.sleep(.5*(attempt+1))

def normalize(row,layer):
    a=row['attributes'];p={str(k).lower():v for k,v in a.items()};oid=int(a.get('FID',a.get('OBJECTID')));g=row.get('geometry')or{}
    if 'paths'in g:geometry={'type':'MultiLineString','coordinates':g['paths']}
    elif 'x'in g:geometry={'type':'Point','coordinates':[g['x'],g['y']]+([g['z']]if g.get('z')is not None else[])}
    else:geometry=None
    points=[]
    def scan(c):
        if c and isinstance(c[0],(float,int)):
            if len(c)<2 or not all(math.isfinite(v)for v in c[:2]):raise ValueError('Invalid source coordinate.')
            points.append(c)
        else:
            for part in c:scan(part)
    if geometry:scan(geometry['coordinates'])
    if geometry and not points:geometry=None
    name=str(p.get('name')or p.get('road_name')or'').strip();source_id='cpw-'+str(layer)+'-'+str(oid)
    category='trailhead'if layer==14 else'trail';yes=lambda k:str(p.get(k)or'').strip().lower()in('yes','y','true','1')
    winter=[k for k in ['ski','snowshoe','snowmobile']if yes(k)]
    if str(p.get('winter_act')or'').strip():winter.append(str(p['winter_act']).strip())
    attrs={'id':source_id,'source_id':source_id,'name':name or catalog.LAYERS[layer]+' segment '+str(oid),'category':category,'source':'Colorado Parks and Wildlife · '+catalog.LAYERS[layer],'source_url':catalog.SERVICE+'/'+str(layer)+'/query?'+urllib.parse.urlencode({'where':'FID='+str(oid),'outFields':'*','f':'pjson'}),'dataset':'cpw','source_layer':layer,'source_object_id':oid,'source_named':bool(name),'attributes':a,'winter_uses':winter,'surface':p.get('surface')or p.get('d_surface')or'','manager':p.get('manager')or p.get('d_park_nam')or'','access':str(p.get('access')or'').strip(),'foot':str(p.get('hiking')or'').strip().lower(),'bicycle':str(p.get('bike')or'').strip().lower(),'horse':str(p.get('horse')or'').strip().lower(),'oneway':str(p.get('oneway')or'').strip().lower(),'ski':str(p.get('ski')or'').strip().lower(),'snowshoe':str(p.get('snowshoe')or'').strip().lower(),'snowmobile':str(p.get('snowmobile')or'').strip().lower(),'groomed':str(p.get('groomed')or'').strip().lower(),'plowed':str(p.get('plowed')or'').strip().lower(),'region':'colorado','length_m':float(p.get('length_mi_')or p.get('seg_len_mi')or 0)*1609.344}
    feature={'type':'Feature','properties':attrs,'geometry':geometry};bbox=[min(p[0]for p in points),min(p[1]for p in points),max(p[0]for p in points),max(p[1]for p in points)] if points else None
    return oid,source_id,name,bbox,bool(winter),feature

def schema(c):
    c.executescript('CREATE TABLE IF NOT EXISTS features(id INTEGER PRIMARY KEY,layer INTEGER NOT NULL,oid INTEGER NOT NULL,source_id TEXT UNIQUE,name TEXT,winter INTEGER,feature BLOB,UNIQUE(layer,oid));CREATE INDEX IF NOT EXISTS feature_name ON features(name COLLATE NOCASE);CREATE VIRTUAL TABLE IF NOT EXISTS feature_bounds USING rtree(id,w,e,s,n);CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT);')

def put(c,row,layer):
    oid,source_id,name,bbox,winter,f=normalize(row,layer);c.execute('INSERT OR REPLACE INTO features(layer,oid,source_id,name,winter,feature)VALUES(?,?,?,?,?,?)',(layer,oid,source_id,name,int(winter),zlib.compress(json.dumps(f,separators=(',',':'),ensure_ascii=False).encode(),6)))
    key=c.execute('SELECT id FROM features WHERE layer=? AND oid=?',(layer,oid)).fetchone()[0];
    if bbox:
        w,s,e,n=bbox;c.execute('INSERT OR REPLACE INTO feature_bounds VALUES(?,?,?,?,?)',(key,w,e,s,n))

def run(output=None):
    output=Path(output or catalog.DATABASE);output.parent.mkdir(parents=True,exist_ok=True);stage=output.with_suffix('.building.sqlite3');c=sqlite3.connect(stage);schema(c);counts={}
    try:
        for layer in catalog.LAYERS:
            ids=sorted(fetch(layer,{'where':'1=1','returnIdsOnly':'true'})['objectIds']);counts[str(layer)]=len(ids);have={r[0]for r in c.execute('SELECT oid FROM features WHERE layer=?',(layer,))};missing=[i for i in ids if i not in have];chunks=[missing[i:i+1000]for i in range(0,len(missing),1000)];print(catalog.LAYERS[layer]+': '+str(len(have))+' saved, '+str(len(missing))+' to fetch',flush=True)
            def load(chunk):
                data=fetch(layer,{'objectIds':','.join(map(str,chunk)),'outFields':'*','returnGeometry':'true','returnZ':'true','returnTrueCurves':'false','outSR':'4326','resultRecordCount':2000})
                rows=data.get('features',[])
                if len(rows)!=len(chunk)or data.get('exceededTransferLimit'):raise RuntimeError('Source page incomplete; resume the import.')
                return rows
            with concurrent.futures.ThreadPoolExecutor(max_workers=3)as pool:
                jobs={};iterator=iter(chunks)
                for _ in range(3):
                    chunk=next(iterator,None)
                    if chunk:jobs[pool.submit(load,chunk)]=chunk
                while jobs:
                    done,_=concurrent.futures.wait(jobs,return_when=concurrent.futures.FIRST_COMPLETED)
                    for job in done:
                        for row in job.result():put(c,row,layer)
                        c.commit();jobs.pop(job);print(catalog.LAYERS[layer]+': '+str(c.execute('SELECT count(*) FROM features WHERE layer=?',(layer,)).fetchone()[0])+'/'+str(len(ids)),flush=True)
                        chunk=next(iterator,None)
                        if chunk:jobs[pool.submit(load,chunk)]=chunk
            stored={r[0]for r in c.execute('SELECT oid FROM features WHERE layer=?',(layer,))}
            if stored!=set(ids):raise RuntimeError('Snapshot IDs do not match the source; keep staging data for inspection.')
        meta={'geometry_records':c.execute('SELECT count(*) FROM feature_bounds').fetchone()[0],'complete':True,'fetched_at':datetime.now(timezone.utc).isoformat(),'source_counts':counts,'source_layers':catalog.LAYERS}
        for k,v in meta.items():c.execute('INSERT OR REPLACE INTO metadata VALUES(?,?)',(k,json.dumps(v)))
        c.commit();c.close();os.replace(stage,output);print('Published complete snapshot: '+str(sum(counts.values()))+' source records',flush=True)
    finally:
        try:c.close()
        except Exception:pass

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path);args=parser.parse_args();run(args.output)
