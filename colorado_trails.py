"""Local, indexed copies of the user's CPW/COTREX source. Read-only queries."""
from contextlib import closing
import json, math, sqlite3, zlib
from pathlib import Path
from regions import region_for_bounds

SERVICE='https://services5.arcgis.com/ttNGmDvKQA7oeDQ3/ArcGIS/rest/services/CPWAdminData/FeatureServer'
LAYERS={15:'COTREX Trails',14:'COTREX Trailheads',2:'CPW Trail Segments',1:'CPW State Park Roads - Public'}
DATABASE=Path(__file__).resolve().parent/'data'/'colorado-trails.sqlite3'

def connect(path=None):
    p=Path(path or DATABASE)
    if not p.exists():raise RuntimeError('Colorado trail import is not ready yet.')
    c=sqlite3.connect('file:'+str(p)+'?mode=ro',uri=True,timeout=5);c.row_factory=sqlite3.Row;return closing(c)

def status(path=None):
    try:
        with connect(path) as c:
            meta={r['key']:json.loads(r['value'])for r in c.execute('SELECT key,value FROM metadata')}
            counts={str(r['layer']):r['n']for r in c.execute('SELECT layer,count(*) n FROM features GROUP BY layer')}
        return {'ready':bool(meta.get('complete')),'counts':counts,'total':sum(counts.values()),'source':SERVICE,**meta}
    except RuntimeError:return {'ready':False,'total':0,'source':SERVICE}

def decode(row):return json.loads(zlib.decompress(row['feature']))

def display_collection(collection,bounds,detail='fine'):
    """Small display geometry; original records remain available by ID for routing."""
    if detail not in ('fine','coarse'):raise ValueError('Unknown trail display detail.')
    scale=111320*math.cos(math.radians((bounds[1]+bounds[3])/2))
    tolerance=max(.2,min(50 if detail=='coarse' else 2,(bounds[2]-bounds[0])*scale/2048))
    def simplify(path):
        if len(path)<3:return [p[:2] for p in path]
        points=[(p[0]*scale,p[1]*111320) for p in path]
        keep={0,len(path)-1};pending=[(0,len(path)-1)];threshold=tolerance*tolerance
        while pending:
            first,last=pending.pop();ax,ay=points[first];bx,by=points[last];dx,dy=bx-ax,by-ay;length=dx*dx+dy*dy
            maximum=threshold;selected=None
            for i in range(first+1,last):
                x,y=points[i];t=max(0,min(1,((x-ax)*dx+(y-ay)*dy)/length)) if length else 0
                distance=(x-ax-t*dx)**2+(y-ay-t*dy)**2
                if distance>maximum:maximum=distance;selected=i
            if selected is not None:keep.add(selected);pending.extend([(first,selected),(selected,last)])
        return [[round(path[i][0],6),round(path[i][1],6)]for i in sorted(keep)]
    features=[]
    for feature in collection['features']:
        geometry=feature['geometry'];kind=geometry['type'];coordinates=geometry['coordinates']
        if kind=='LineString':coordinates=simplify(coordinates)
        elif kind=='MultiLineString':coordinates=[simplify(path)for path in coordinates]
        properties={k:v for k,v in feature['properties'].items()if k not in ('attributes','node_ids')}
        features.append({'type':'Feature','geometry':{'type':kind,'coordinates':coordinates},'properties':{**properties,'display_only':True}})
    return {**collection,'features':features,'display_only':True,'display_tolerance_m':round(tolerance,2)}

def query(bounds,*,layers=None,winter=False,limit=12000,offset=0,path=None):
    if len(bounds)!=4 or not all(isinstance(v,(int,float))and math.isfinite(v)for v in bounds):raise ValueError('Provide valid map bounds.')
    if region_for_bounds(bounds)!='colorado':return {'type':'FeatureCollection','features':[],'total':0,'coverage':'Colorado only'}
    w,s,e,n=bounds
    if w>=e or s>=n or e-w>8 or n-s>6:raise ValueError('Zoom closer for detailed Colorado trails.')
    layers=list(layers or LAYERS)
    if not layers or any(i not in LAYERS for i in layers):raise ValueError('Unsupported Colorado trail layer.')
    limit=max(1,min(20000,int(limit)));offset=max(0,int(offset));marks=','.join('?'for _ in layers)
    sql=' FROM feature_bounds b CROSS JOIN features f ON f.id=b.id WHERE b.w<=? AND b.e>=? AND b.s<=? AND b.n>=? AND f.layer IN ('+marks+')'
    args=[e,w,n,s,*layers]
    if winter:sql+=' AND f.winter=1'
    with connect(path)as c:
        total=c.execute('SELECT count(*)'+sql,args).fetchone()[0]
        features=[decode(r)for r in c.execute('SELECT f.feature'+sql+' ORDER BY f.layer DESC,f.oid LIMIT ? OFFSET ?',args+[limit,offset])]
        fetched=c.execute("SELECT value FROM metadata WHERE key='fetched_at'").fetchone()
    return {'type':'FeatureCollection','features':features,'total':total,'returned':len(features),'truncated':offset+len(features)<total,'next_offset':offset+len(features)if offset+len(features)<total else None,'fetched_at':json.loads(fetched[0])if fetched else None,'source':SERVICE,'coverage':'CPW/COTREX published source records; source restrictions and seasonal uses retained. Not a live closure or winter-access report.'}

def search(text,*,limit=25,path=None):
    text=str(text).strip()[:120]
    if not text:return[]
    pattern='%'+text.replace('\\','\\\\').replace('%','\\%').replace('_','\\_')+'%'
    with connect(path)as c:
        rows=c.execute("SELECT feature FROM features WHERE id IN (SELECT id FROM feature_bounds) AND name LIKE ? ESCAPE '\\' ORDER BY CASE WHEN name LIKE ? THEN 0 ELSE 1 END,name,layer DESC LIMIT ?",(pattern,text+'%',max(1,min(50,int(limit)))))
        return[decode(row)for row in rows]

def get(identifier,*,path=None):
    with connect(path)as c:row=c.execute('SELECT feature FROM features WHERE source_id=?',(str(identifier),)).fetchone()
    return decode(row)if row else None

def routing_features(collection):
    """Join exact shared source endpoints only; never snap near lines or crossings."""
    out=[]
    for feature in collection.get('features',[]):
        g=feature.get('geometry');p=feature.get('properties')or{}
        if not g:continue
        if g['type']=='Point':out.append(feature);continue
        paths=g['coordinates']if g['type']=='MultiLineString'else[g['coordinates']]
        for i,path in enumerate(paths):
            if len(path)<2:continue
            identifier=p['id']+'/path-'+str(i);namespace='cpw-'+str(p['source_layer'])
            def node(c,j):
                if j in(0,len(path)-1):return namespace+'-endpoint:'+','.join(format(float(x),'.17g')for x in c if isinstance(x,(int,float))and math.isfinite(x))
                return identifier+'/vertex-'+str(j)
            out.append({'type':'Feature','geometry':{'type':'LineString','coordinates':path},'properties':{**p,'id':identifier,'source_id':p.get('source_id',p['id']),'node_ids':[node(c,j)for j,c in enumerate(path)],'topology':'exact-shared-source-endpoints','category':'road'if p.get('source_layer')==1 else'trail','highway':'road'if p.get('source_layer')==1 else'path'}})
    return out
