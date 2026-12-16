const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),Cache=require('../static/layer-view-cache.js');
const cache=new Cache(),inputs=new Map(),cleared=[],drawn=[];let calls=0,fail=false,zoom=9,bounds={w:-106.1,e:-106.09,s:39.1,n:39.11};
const $=id=>{if(!inputs.has(id))inputs.set(id,{checked:id==='slopeAngleOn',value:id==='googleQuality'?'PERFORMANCE':'.25',textContent:'',addEventListener(){}});return inputs.get(id);};
const scene={lastCameraEvent:-1e9,center:{lat:39.1},setIconsVisible(){},clearOverlay:key=>cleared.push(key),setOverlay:async(key,items)=>drawn.push(key)};
const context={console,performance,Map,Set,Promise,LayerViews:cache,BCRegions:{current:{id:'colorado',bounds:[-109.2,36.8,-101.8,41.2]}},document:{getElementById:$,addEventListener(){}},setTimeout,clearTimeout};vm.createContext(context);vm.runInContext(fs.readFileSync('static/google-layers.js','utf8')+';this.Manager=GoogleLayerManager',context);
const make=()=>new context.Manager({scene,map:{getZoom:()=>zoom,getBounds:()=>bounds,getSource:()=>null,on(){}},getSlopeTile:async()=>{calls++;if(fail)throw Error('offline');return[];}});
(async()=>{
 const first=make();await first.refreshTerrain();assert(calls>0);const cold=calls,old=[...first.visibleTiles];await first.refreshTerrain();assert.equal(calls,cold,'An unchanged view does not reprocess terrain');
 const reloaded=make();await reloaded.refreshTerrain();assert.equal(calls,cold,'Fresh manager restores raw angle tiles from the shared persistent-cache path');
 zoom=7;fail=true;await first.refreshTerrain();assert(old.every(k=>first.visibleTiles.has(k)),'Overlapping warm terrain remains when a coarser replacement fails');
 // A partial coarser replacement can be present alongside a complete, cached view.
 const coarse='angle/PERFORMANCE/0/7/26/48';
 first.visibleTiles.add(coarse);
 zoom=9;await first.refreshTerrain();
 assert.deepEqual([...first.visibleTiles],old,'A warm zoom drops the interrupted replacement');
 assert(cleared.includes('terrain-'+coarse));
 assert.match($('terrainStatus').textContent,/Terrain grid/,'Cached view replaces the failed zoom status');
 scene.lastCameraEvent=performance.now();
 $('slopeAngleOn').checked=false;await first.refreshTerrain();
 assert.equal(first.visibleTiles.size,0,'Switching off during movement clears shading immediately');
 scene.lastCameraEvent=-1e9;$('slopeAngleOn').checked=true;await first.refreshTerrain();
 assert.deepEqual([...first.visibleTiles],old);
 zoom=7;
 bounds={w:-104.1,e:-104.09,s:39.1,n:39.11};await first.refreshTerrain();assert(old.every(k=>!first.visibleTiles.has(k)),'Distant terrain is culled instead of accumulating after source failures');
 console.log('Terrain warm/reload reuse, regional zoom, replacement continuity and offscreen cache bounds passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
