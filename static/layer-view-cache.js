/* Bounded source-view cache, shared by public and imported layers. Never stores API keys. */
class LayerViewCache{
 constructor({maxEntries=64,maxBytes=32*1024*1024,ttl=7*86400000}={}){Object.assign(this,{maxEntries,maxBytes,ttl,entries:new Map()});}
 static contains(a,b){return a&&a[0]<=b[0]&&a[1]<=b[1]&&a[2]>=b[2]&&a[3]>=b[3];}
 static cover(box,limits=[8,6]){
  const dx=Math.max(.002,2**Math.ceil(Math.log2((box[2]-box[0])/4))),dy=Math.max(.002,2**Math.ceil(Math.log2((box[3]-box[1])/4)));
  return box.map((v,i)=>{const step=i%2?dy:dx,lo=i<2;return +(lo?Math.floor(v/step)*step-step:Math.ceil(v/step)*step+step).toFixed(6);}).map((v,i,all)=>all[i%2+2]-all[i%2]>limits[i%2]?box[i]:v);
 }
 async ready(){
  if(this.readyPromise)return this.readyPromise;
  return this.readyPromise=(async()=>{try{if(typeof indexedDB==='undefined')return;this.db=await new Promise((resolve,reject)=>{const r=indexedDB.open('bc-layer-views',1);r.onupgradeneeded=()=>r.result.createObjectStore('views',{keyPath:'key'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});const rows=await new Promise((resolve,reject)=>{const r=this.db.transaction('views').objectStore('views').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});for(const row of rows){if(Date.now()-row.time<this.ttl)this.entries.set(row.key,row);else{try{this.db.transaction('views','readwrite').objectStore('views').delete(row.key);}catch(_){}}}this.prune();}catch(_){this.db=null;}})();
 }
 async find(namespace,bounds,detail,maxAge=this.ttl){await this.ready();const hits=[...this.entries.values()].filter(r=>r.namespace===namespace&&r.detail===detail&&Date.now()-r.time<Math.min(this.ttl,maxAge)&&LayerViewCache.contains(r.bounds,bounds));hits.sort((a,b)=>(a.bounds[2]-a.bounds[0])*(a.bounds[3]-a.bounds[1])-(b.bounds[2]-b.bounds[0])*(b.bounds[3]-b.bounds[1]));if(hits[0]){hits[0].used=Date.now();return hits[0].data;}return null;}
 async put(namespace,bounds,detail,data){await this.ready();const key=namespace+'/'+detail+'/'+bounds.join(','),bytes=JSON.stringify(data).length*2;if(bytes>this.maxBytes/2)return;const row={key,namespace,bounds:[...bounds],detail,data,bytes,time:Date.now(),used:Date.now()};this.entries.set(key,row);try{this.db?.transaction('views','readwrite').objectStore('views').put(row);}catch(_){}this.prune();}
 prune(){let bytes=[...this.entries.values()].reduce((n,r)=>n+r.bytes,0);for(const row of [...this.entries.values()].sort((a,b)=>a.used-b.used)){if(this.entries.size<=this.maxEntries&&bytes<=this.maxBytes&&Date.now()-row.time<this.ttl)continue;this.entries.delete(row.key);bytes-=row.bytes;try{this.db?.transaction('views','readwrite').objectStore('views').delete(row.key);}catch(_){}}}
}
if(typeof window!=='undefined')window.LayerViews=new LayerViewCache();
if(typeof module!=='undefined')module.exports=LayerViewCache;
