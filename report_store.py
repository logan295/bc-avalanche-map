"""Durable place reports and a resumable, single-owner research queue."""
import glob
import hashlib
import json
import math
import os
import re
import sqlite3
import threading
import time

HERE=os.path.dirname(os.path.abspath(__file__))
DB_PATH=os.path.join(HERE,'data','place-reports.sqlite3')
VERSION='visitor-v3'
_SCHEMA_LOCK=threading.Lock()
_READY=set()
_GENERIC=re.compile(r'^(?:unnamed|mapped |selected |map location$|trailhead$|ski area$|ski lift$|parking$|climbing area$)',re.I)
_RAW_FIELDS={'node_ids','nodes','geometry','coordinates','paths','rings','shape','shape_json','geojson'}


def evidence_json(value):
    """Bound complete fields before encoding; source geometry is never report evidence."""
    def clean(obj,depth=0):
        if not isinstance(obj,dict) or depth>1:return {}
        result={}
        for k,v in list(obj.items())[:160]:
            name=str(k)[:100]
            if name.lower() in _RAW_FIELDS:continue
            if isinstance(v,dict) and depth==0:v=clean(v,1)
            elif isinstance(v,str):v=v[:512]
            elif v is None or isinstance(v,bool):pass
            elif isinstance(v,(int,float)) and math.isfinite(v):pass
            else:continue
            result[name]=v
        return result
    fields=clean(value)
    # Retain identifying and visitor fields even when a source has many attributes.
    priority=['name','source','license','_logical_report','website','contact:website','official_map_url','access','fee','opening_hours','surface','difficulty','ele_ft','ele_m','length_m']
    ordered={k:fields[k] for k in priority if k in fields}
    ordered.update({k:v for k,v in fields.items() if k not in ordered})
    bounded={}
    for k,v in ordered.items():
        candidate=dict(bounded,**{k:v})
        if len(json.dumps(candidate,ensure_ascii=False).encode('utf-8'))<=16000:bounded=candidate
    return json.dumps(bounded,ensure_ascii=False,allow_nan=False)


def read_evidence(raw):
    try:
        value=json.loads(raw or '{}')
        return value if isinstance(value,dict) else {}
    except (ValueError,TypeError):return {}


def connect():
    os.makedirs(os.path.dirname(DB_PATH),exist_ok=True)
    con=sqlite3.connect(DB_PATH,timeout=10)
    con.row_factory=sqlite3.Row
    if DB_PATH not in _READY:
        with _SCHEMA_LOCK:
            if DB_PATH not in _READY:
                con.executescript('''PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS places(key TEXT PRIMARY KEY,name TEXT NOT NULL,lon REAL,lat REAL,region TEXT,kind TEXT,source_url TEXT,source_id TEXT,priority INTEGER DEFAULT 0,status TEXT DEFAULT 'pending',attempts INTEGER DEFAULT 0,next_attempt REAL DEFAULT 0,updated REAL DEFAULT 0,report TEXT,links TEXT,error TEXT);
                CREATE INDEX IF NOT EXISTS places_name ON places(region,name COLLATE NOCASE);
                CREATE INDEX IF NOT EXISTS places_queue ON places(status,next_attempt,priority DESC);
                CREATE TABLE IF NOT EXISTS aliases(alias TEXT PRIMARY KEY,canonical TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS imports(source TEXT PRIMARY KEY,signature TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS worker(id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT,heartbeat REAL,enabled INTEGER DEFAULT 1);
                INSERT OR IGNORE INTO worker(id,enabled) VALUES(1,1);
                ''')
                if 'evidence' not in {r['name'] for r in con.execute('PRAGMA table_info(places)')}:con.execute('ALTER TABLE places ADD COLUMN evidence TEXT')
                # Repair records written by the former serialized-JSON slicing bug.
                for row in con.execute('SELECT key,evidence FROM places WHERE evidence IS NOT NULL').fetchall():
                    try:valid=isinstance(json.loads(row['evidence']),dict)
                    except (ValueError,TypeError):valid=False
                    if not valid:con.execute("UPDATE places SET evidence='{}' WHERE key=?",(row['key'],))
                con.commit()
                _READY.add(DB_PATH)
    return con


def key(place):
    raw=[VERSION,place['name'].casefold().strip(),[round(v,5) for v in place['coord']],place['region'],place.get('kind','place')]
    return hashlib.sha256(json.dumps(raw,ensure_ascii=False).encode()).hexdigest()


def resolved_key(place):
    raw=key(place)
    with connect() as con:row=con.execute('SELECT canonical FROM aliases WHERE alias=?',(raw,)).fetchone()
    return row['canonical'] if row else raw


def enqueue(places):
    rows=[]
    with connect() as con:
        for p in places:
            if _GENERIC.search(p['name']):continue
            raw=key(p);logical=p.get('logical_id')
            if logical:
                canonical=hashlib.sha256(json.dumps([VERSION,logical,p['region'],p.get('kind','place')]).encode()).hexdigest()
                con.execute('INSERT OR IGNORE INTO aliases(alias,canonical) VALUES(?,?)',(raw,canonical))
            else:
                alias=con.execute('SELECT canonical FROM aliases WHERE alias=?',(raw,)).fetchone();canonical=alias['canonical'] if alias else raw
            priority={'destination':100,'resort':100,'surf':100,'trailhead':80,'parking':75,'peak':60,'trail':50,'tour':50}.get(p.get('kind'),40)
            rows.append((canonical,p['name'],*p['coord'],p['region'],p.get('kind','place'),p.get('source_url',''),p.get('source_id',''),priority,evidence_json(p.get('evidence') or {})))
        con.executemany("INSERT INTO places(key,name,lon,lat,region,kind,source_url,source_id,priority,evidence) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET priority=max(priority,excluded.priority),source_url=CASE WHEN source_url='' THEN excluded.source_url ELSE source_url END,evidence=CASE WHEN excluded.evidence!='{}' THEN excluded.evidence ELSE evidence END",rows)
        con.execute("DELETE FROM places WHERE status!='running' AND key IN (SELECT alias FROM aliases WHERE alias!=canonical)")
    return len(rows)


def get(place):
    with connect() as con:row=con.execute('SELECT report,updated FROM places WHERE key=?',(resolved_key(place),)).fetchone()
    if not row or not row['report']:return None
    result=json.loads(row['report'])
    if any('vertexaisearch.cloud.google.com' in s.get('url','') for s in result.get('sources',[])):
        with connect() as con:con.execute("UPDATE places SET report=NULL,links=NULL,status='pending' WHERE key=?",(resolved_key(place),))
        return None
    result['cached']=True;result['saved']=True
    return result


def save(place,result):
    enqueue([place])
    with connect() as con:con.execute("UPDATE places SET report=?,updated=?,status='ready',error=NULL,attempts=0 WHERE key=?",(json.dumps(result),time.time(),resolved_key(place)))


def get_links(place):
    with connect() as con:row=con.execute('SELECT links FROM places WHERE key=?',(resolved_key(place),)).fetchone()
    return json.loads(row['links']) if row and row['links'] is not None else None


def save_links(place,links):
    with connect() as con:con.execute('UPDATE places SET links=? WHERE key=?',(json.dumps(links),resolved_key(place)))


def search(query,region,limit=20):
    if not isinstance(query,str) or len(query)>180:raise ValueError('Search up to 180 characters.')
    query=query.strip()
    with connect() as con:
        if query:
            pattern='%'+query.replace('\\','\\\\').replace('%','\\%').replace('_','\\_')+'%'
            rows=con.execute("SELECT * FROM places WHERE region=? AND name LIKE ? ESCAPE '\\' ORDER BY (report IS NOT NULL) DESC,priority DESC,name LIMIT ?",(region,pattern,limit)).fetchall()
        else:rows=con.execute('SELECT * FROM places WHERE region=? AND report IS NOT NULL ORDER BY updated DESC LIMIT ?',(region,limit)).fetchall()
    return [{'name':r['name'],'coord':[r['lon'],r['lat']],'kind':r['kind'],'region':r['region'],'ready':bool(r['report']),'enriched':bool(r['report'] and not json.loads(r['report']).get('enrichment_pending')),'source_url':r['source_url'],'source_id':r['source_id']} for r in rows]


def status():
    with connect() as con:
        counts={r['status']:r['n'] for r in con.execute('SELECT status,count(*) n FROM places GROUP BY status')}
        worker=con.execute('SELECT * FROM worker WHERE id=1').fetchone()
    return {'counts':counts,'total':sum(counts.values()),'enabled':bool(worker['enabled']),'worker_active':bool(worker['heartbeat'] and time.time()-worker['heartbeat']<120),'worker_heartbeat':worker['heartbeat']}


def enabled(value):
    with connect() as con:con.execute('UPDATE worker SET enabled=? WHERE id=1',(int(bool(value)),))
    return status()


def representative(feature):
    geometry=feature.get('geometry') or {};coords=geometry.get('coordinates')
    if geometry.get('type')=='Point':return coords
    if geometry.get('type')=='LineString' and coords:return coords[len(coords)//2]
    if geometry.get('type')=='MultiLineString' and coords and coords[0]:return coords[0][len(coords[0])//2]
    return None


def register_features(features,region,default_kind='place'):
    from place_research import validate
    places=[]
    for f in features:
        p=f.get('properties') or {};coord=representative(f);name=p.get('name')
        if p.get('category') in ('parcel','taxlot','tax_lot','zoning','ownership','boundary','contour','county_zoning','county_taxlot'):continue
        if not isinstance(name,str) or not coord or _GENERIC.search(name):continue
        try:place=validate({'name':name,'coord':coord[:2],'region':region,'kind':p.get('category') or default_kind})
        except (ValueError,TypeError):continue
        evidence=dict(p);source_id=str(p.get('source_id') or p.get('id',''))[:160]
        if source_id.startswith('cpw-'):
            attrs={k.lower():v for k,v in (p.get('attributes') or {}).items()};logical=attrs.get('place_id')
            if logical:
                place['logical_id']='cpw:'+str(logical)+':'+str(attrs.get('manager',''))+':'+name.casefold();evidence['_logical_report']=True
        place.update({'evidence':evidence,'source_url':str(p.get('source_url',''))[:4096],'source_id':source_id});places.append(place)
    enqueue(places)
    seed_baselines(places)
    return len(places)


def seed():
    files=[('colorado','destination','static/data/destinations.geojson'),('oregon','destination','static/data/oregon/destinations.geojson'),('oregon','surf','static/oregon-surf-spots.geojson'),('colorado','peak','static/peaks.json'),('oregon','peak','static/data/oregon/peaks.geojson'),('colorado','trail','static/data/breckenridge.geojson'),('oregon','trail','static/data/oregon/recreation.geojson')]
    for region,kind,path in files:
        try:
            with open(os.path.join(HERE,path)) as file:fc=json.load(file)
            register_features(fc.get('features',[]),region,kind)
        except (OSError,ValueError):continue
    seed_cpw()
    return status()


def seed_cpw():
    """Index named logical places from the complete local source, once per snapshot."""
    import colorado_trails
    path=colorado_trails.DATABASE
    if not path.exists():return 0
    stat=path.stat();signature=VERSION+':'+str(stat.st_mtime_ns)+':'+str(stat.st_size)
    with connect() as con:previous=con.execute("SELECT signature FROM imports WHERE source='cpw'").fetchone()
    if previous and previous['signature']==signature:return 0
    count=0;batch=[]
    with colorado_trails.connect() as source:
        for row in source.execute("SELECT feature FROM features WHERE name IS NOT NULL AND name!=''"):
            feature=colorado_trails.decode(row)
            if not (feature.get('properties') or {}).get('source_named'):continue
            batch.append(feature)
            if len(batch)>=250:
                count+=register_features(batch,'colorado');batch=[]
        if batch:count+=register_features(batch,'colorado')
    with connect() as con:con.execute("INSERT OR REPLACE INTO imports(source,signature) VALUES('cpw',?)",(signature,))
    return count


def claim(owner):
    with connect() as con:
        con.execute('BEGIN IMMEDIATE')
        w=con.execute('SELECT * FROM worker WHERE id=1').fetchone();now=time.time()
        if not w['enabled'] or (w['owner'] and w['owner']!=owner and w['heartbeat'] and now-w['heartbeat']<120):return None
        con.execute('UPDATE worker SET owner=?,heartbeat=? WHERE id=1',(owner,now))
        con.execute("UPDATE places SET status='pending' WHERE status='running' AND updated<?",(now-300,))
        row=con.execute("SELECT * FROM places WHERE status IN ('pending','failed') AND next_attempt<=? AND attempts<3 AND key NOT IN (SELECT alias FROM aliases WHERE alias!=canonical) ORDER BY priority DESC,attempts, name LIMIT 1",(now,)).fetchone()
        if not row:return None
        con.execute("UPDATE places SET status='running',updated=?,attempts=attempts+1 WHERE key=?",(now,row['key']))
        return dict(row)


def failure(row,error):
    with connect() as con:con.execute("UPDATE places SET status='failed',error=?,next_attempt=?,updated=? WHERE key=?",(str(error)[:500],time.time()+max(300,900*(row['attempts']+1)),time.time(),row['key']))


def run_worker(load_secrets):
    import place_research
    owner=str(os.getpid())+'-'+str(time.time())
    while True:
        started=time.time();secrets=load_secrets()
        if not secrets.get('GEMINI_API_KEY'):time.sleep(15);continue
        row=claim(owner)
        if row:
            place={'name':row['name'],'coord':[row['lon'],row['lat']],'region':row['region'],'kind':row['kind']}
            try:
                result=place_research.research(place,secrets,enrich=True)
                save(place,result)
                if result.get('link_candidates'):place_research.visitor_links(place,secrets)
            except Exception as error:failure(row,error)
        # Four background reports/minute leaves capacity for interactive requests.
        time.sleep(max(1,15-(time.time()-started)))


def metadata(place):
    with connect() as con:row=con.execute('SELECT source_url,source_id,evidence FROM places WHERE key=?',(resolved_key(place),)).fetchone()
    return {'source_url':row['source_url'],'source_id':row['source_id'],'evidence':read_evidence(row['evidence'])} if row else {}


def seed_baselines(places=None):
    import place_sources
    from datetime import datetime,timezone
    with connect() as con:
        if places is None:
            rows=con.execute('SELECT * FROM places WHERE report IS NULL').fetchall()
        else:
            # Registration must not scan or regenerate every unrelated pending report.
            keys=list({key(place) for place in places});canonical=set()
            for offset in range(0,len(keys),400):
                batch=keys[offset:offset+400];marks=','.join('?'for _ in batch)
                aliases={r['alias']:r['canonical']for r in con.execute('SELECT alias,canonical FROM aliases WHERE alias IN ('+marks+')',batch)}
                canonical.update(aliases.get(k,k)for k in batch)
            keys=list(canonical);rows=[]
            for offset in range(0,len(keys),400):
                batch=keys[offset:offset+400];marks=','.join('?'for _ in batch)
                rows.extend(con.execute('SELECT * FROM places WHERE report IS NULL AND key IN ('+marks+')',batch).fetchall())
    prepared=[]
    for row in rows:
        place={'name':row['name'],'coord':[row['lon'],row['lat']],'region':row['region'],'kind':row['kind']}
        metadata={'source_url':row['source_url'],'evidence':read_evidence(row['evidence'])}
        result=place_sources.baseline(place,metadata);result.update({'place':place,'researched_at':datetime.now(timezone.utc).isoformat(),'cache_seconds':3600,'cached':False})
        prepared.append((json.dumps(result),row['key']))
    with connect() as con:con.executemany('UPDATE places SET report=? WHERE key=? AND report IS NULL',prepared)
    return len(prepared)


def promote(place):
    with connect() as con:con.execute('UPDATE places SET priority=max(priority,200) WHERE key=?',(resolved_key(place),))
