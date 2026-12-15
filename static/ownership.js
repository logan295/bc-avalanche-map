/* Bounded, cached ownership requests. No request or overlay rebuild for an unchanged view. */
function ownershipProgress(method,...args){if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress[method](...args);}
class OwnershipLoader{
 constructor({fetcher=(...args)=>fetch(...args),prepare,onData,onStatus,base,now=()=>Date.now()}){Object.assign(this,{fetcher,prepare,onData,onStatus,base,now,cache:new Map(),serial:0,metrics:{requests:0,cacheHits:0,maxConcurrent:0,active:0}});}
 schedule(input,immediate=false){this.latest=input;clearTimeout(this.timer);if(!input.publicOn&&!input.privateOn&&!input.shadeOn){this.serial++;this.controller?.abort();this.plan=null;ownershipProgress('cancel','ownership-fetch');this.onStatus('');return;}this.timer=setTimeout(()=>this.refresh(input),immediate?0:160);}
 box(input){const b=input.bounds,dx=(b[2]-b[0])*.18,dy=(b[3]-b[1])*.18;return[b[0]-dx,b[1]-dy,b[2]+dx,b[3]+dy].map((v,i)=>i<2?Math.floor(v*100)/100:Math.ceil(v*100)/100);}
 async refresh(input){
  const enabled=input.publicOn||input.privateOn||input.shadeOn;if(!enabled)return;
  if(input.zoom<7||input.bounds[2]-input.bounds[0]>6||input.bounds[3]-input.bounds[1]>4){this.controller?.abort();this.serial++;this.plan=null;ownershipProgress('cancel','ownership-fetch');this.onStatus('Zoom closer to load ownership.');for(const id of ['publicLand','privateLand','blmShade'])this.onData(id,{type:'FeatureCollection',features:[]},'empty');return;}
  const layers=[...new Set([...(input.publicOn?[7,8,9,10,11,13,14,15]:[]),...(input.privateOn?[16]:[]),...(input.shadeOn?[7]:[])])],lod=Math.max(4,Math.floor(input.zoom/2)),contains=(a,b)=>a[0]<=b[0]&&a[1]<=b[1]&&a[2]>=b[2]&&a[3]>=b[3];
  const same=this.plan&&this.now()-this.plan.time<86400000&&this.plan.lod===lod&&layers.join()===this.plan.layers.join()&&contains(this.plan.bounds,input.bounds);if(same)return;
  this.controller?.abort();const controller=this.controller=new AbortController(),serial=++this.serial,bounds=this.box(input);this.plan={lod,layers,bounds,time:this.now()};this.onStatus('Loading ownership…');ownershipProgress('set',{id:'ownership-fetch',label:'Land ownership',phase:'fetching',done:0,total:layers.length});
  const tolerance=360/(256*2**(lod*2))*.65,results=new Map(),notes=[];
  let cursor=0,completed=0;const advance=phase=>ownershipProgress('set',{id:'ownership-fetch',label:'Land ownership',phase,done:completed,total:layers.length});const run=async()=>{while(cursor<layers.length){const layer=layers[cursor++];if(controller.signal.aborted)return;try{
   let hit=[...this.cache.values()].find(c=>c.layer===layer&&c.lod===lod&&contains(c.bounds,input.bounds)&&this.now()-c.time<(c.warning?60000:86400000));
   if(!hit&&typeof LayerViews!=='undefined')hit=await LayerViews.find('ownership-v2/'+layer,input.bounds,String(lod),86400000);
   if(hit){this.metrics.cacheHits++;results.set(layer,hit);completed++;advance('fetching');continue;}
   const geometry=JSON.stringify({xmin:bounds[0],ymin:bounds[1],xmax:bounds[2],ymax:bounds[3]}),params=new URLSearchParams({f:'geojson',where:'1=1',geometry,geometryType:'esriGeometryEnvelope',inSR:4326,outSR:4326,spatialRel:'esriSpatialRelIntersects',outFields:'OBJECTID,ADMIN_AGENCY_CODE,ADMIN_UNIT_NAME',returnGeometry:'true',geometryPrecision:6,maxAllowableOffset:tolerance,resultRecordCount:600});
   this.metrics.requests++;this.metrics.active++;this.metrics.maxConcurrent=Math.max(this.metrics.maxConcurrent,this.metrics.active);let json;
   try{const url=this.base.startsWith('/api/')?this.base+'?'+new URLSearchParams({layer,bbox:bounds.join(','),lod}):this.base+'/'+layer+'/query?'+params;const response=await this.fetcher(url,{signal:controller.signal});if(!response.ok)throw new Error('Source unavailable');json=await response.json();}finally{this.metrics.active--;}
   if(json.error||!Array.isArray(json.features))throw new Error('Source unavailable');
   const seen=new Set(),features=json.features.filter(f=>{const id=f.id??f.properties?.OBJECTID;if(id==null)return true;if(seen.has(id))return false;seen.add(id);return true;}).map((f,i)=>({...f,id:layer+':'+(f.id??f.properties?.OBJECTID??i),properties:{...f.properties,_sourceLayer:layer}}));
   advance('preparing');const prepared=await this.prepare(features,bounds);if(controller.signal.aborted)return;
   hit={layer,lod,bounds,time:this.now(),features:prepared.features,stats:prepared.stats,warning:!!(json.exceededTransferLimit||json.properties?.exceededTransferLimit||prepared.stats?.skipped)};
   const key=layer+'/'+lod+'/'+bounds.join(',');this.cache.set(key,hit);if(typeof LayerViews!=='undefined'&&!hit.warning)void LayerViews.put('ownership-v2/'+layer,bounds,String(lod),hit);while(this.cache.size>48)this.cache.delete(this.cache.keys().next().value);results.set(layer,hit);completed++;advance('fetching');
  }catch(error){if(error.name==='AbortError')return;this.metrics.lastError=error.message;console.warn('Ownership layer '+layer+': '+error.message);notes.push('Some ownership data could not load.');}}};
  await Promise.all([run(),run()]);if(serial!==this.serial||controller.signal.aborted)return;
  for(const[id,ids,on]of[['publicLand',[7,8,9,10,11,13,14,15],input.publicOn],['privateLand',[16],input.privateOn],['blmShade',[7],input.shadeOn]])if(on){const features=ids.flatMap(i=>results.get(i)?.features||[]);this.onData(id,{type:'FeatureCollection',features},ids.map(i=>results.get(i)?.time||'missing').join('/')+'/'+bounds.join(','));}
  if([...results.values()].some(r=>r.warning))notes.push('Coverage is incomplete; zoom closer.');if(notes.length)this.plan=null;
  this.onStatus([...new Set(notes)].join(' '));if(notes.length)ownershipProgress('set',{id:'ownership-fetch',label:'Land ownership',phase:'error',message:[...new Set(notes)].join(' ')});else ownershipProgress('finish','ownership-fetch');
 }
}
class OwnershipWorker{
 constructor(){this.worker=new Worker('/ownership-worker.js');this.pending=new Map();this.serial=0;this.worker.onmessage=({data})=>{const p=this.pending.get(data.id);if(!p)return;this.pending.delete(data.id);data.error?p.reject(new Error(data.error)):p.resolve(data);};this.worker.onerror=()=>{for(const p of this.pending.values())p.reject(new Error('Ownership processing unavailable'));this.pending.clear();};}
 prepare(features,bounds){return new Promise((resolve,reject)=>{const id=++this.serial;this.pending.set(id,{resolve,reject});this.worker.postMessage({id,features,bounds});});}
}
if(typeof module!=='undefined')module.exports={OwnershipLoader};
