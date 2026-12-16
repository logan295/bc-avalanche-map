/* A small local history. Reopening uses the native catalog before any research. */
class RecentPlaceStore{
 constructor(storage,key='bc-recent-places-v1'){this.storage=storage;this.key=key;}
 read(){try{const rows=JSON.parse(this.storage.getItem(this.key)||'[]');return Array.isArray(rows)?rows.filter(x=>x?.feature?.properties?.name&&x.feature.geometry?.type==='Point'&&Array.isArray(x.feature.geometry.coordinates)&&x.feature.geometry.coordinates.length>=2&&x.feature.geometry.coordinates.every(Number.isFinite)).slice(0,20):[];}catch(_){return[];}}
 record(feature,region,coordinate){if(!feature?.properties?.id||!feature.properties.name||!Array.isArray(coordinate)||!coordinate.every(Number.isFinite))return;
  const row={region,seen:Date.now(),feature:{type:'Feature',properties:{id:feature.properties.id,name:feature.properties.name,category:feature.properties.category,kind:feature.properties.kind,region},geometry:{type:'Point',coordinates:coordinate.slice(0,2)}}};
  const next=[row,...this.read().filter(x=>!(x.region===region&&x.feature.properties.id===feature.properties.id))].slice(0,20);try{this.storage.setItem(this.key,JSON.stringify(next));}catch(_){}return next;
 }
}
if(typeof module!=='undefined')module.exports={RecentPlaceStore};
if(typeof document!=='undefined'){
 const RecentPlaces=(()=>{let storage;try{storage=localStorage;}catch(_){storage={getItem:()=>null,setItem:()=>{}};}const store=new RecentPlaceStore(storage);let current=null;
  document.addEventListener('map-place-selected',({detail})=>{current=detail;const coord=detail.geometry.type==='Point'?detail.geometry.coordinates:detail.properties.display_coord||center(detail.geometry.coordinates);store.record(detail,BCRegions.forCoordinate(coord).id,coord);document.dispatchEvent(new Event('recent-places-updated'));});
  document.addEventListener('peak-selected',({detail:p})=>{const f={type:'Feature',properties:{id:'peak-'+p.lon+'-'+p.lat,name:p.name,category:'peak'},geometry:{type:'Point',coordinates:[p.lon,p.lat]}};current=f;store.record(f,BCRegions.forCoordinate(f.geometry.coordinates).id,f.geometry.coordinates);document.dispatchEvent(new Event('recent-places-updated'));});
  function center(coords){let w=180,s=90,e=-180,n=-90;function scan(c){if(typeof c[0]==='number'){w=Math.min(w,c[0]);e=Math.max(e,c[0]);s=Math.min(s,c[1]);n=Math.max(n,c[1]);}else c.forEach(scan);}scan(coords);return[(w+e)/2,(s+n)/2];}
  function queries(){
    try{const rows=JSON.parse(storage.getItem('bc-searches')||'[]');return rows.filter(s=>typeof s==='string').slice(0,6);}catch(_){return [];}
  }
  function remember(q){
    const text=q.trim().slice(0,100);if(!text)return;
    try{storage.setItem('bc-searches',JSON.stringify([text,...queries().filter(s=>s.toLowerCase()!==text.toLowerCase())].slice(0,6)));}catch(_){}
  }
  function clear(){
    try{storage.removeItem(store.key);storage.removeItem('bc-searches');}catch(_){}
    document.dispatchEvent(new Event('recent-places-updated'));
  }
  return{list:()=>store.read(),queries,remember,clear,get current(){return current;}};
 })();window.RecentPlaces=RecentPlaces;
}
