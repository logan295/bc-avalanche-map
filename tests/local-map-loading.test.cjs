const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),Cache=require('../static/layer-view-cache.js'),Plan=require('../static/public-layer-plan.js');
const tick=()=>new Promise(setImmediate),inputs=new Map(),timers=[],calls=[],overlays=new Map(),sourceEvents=[],selected=[],docEvents=new Map(),mapEvents=new Map();let box={w:-106.01,s:39,e:-106,n:39.01},constructed=0;
const el=id=>{if(!inputs.has(id))inputs.set(id,{checked:['cpwOn','countyZoningOn'].includes(id),value:'.22',textContent:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;}});return inputs.get(id);};
class Native{constructor(options){Object.assign(this,options);this.dataset={};constructed++;}addEventListener(name,fn){(this.events??={})[name]=fn;}remove(){this.parentElement=null;}}
class Worker{postMessage({id,input}){queueMicrotask(()=>this.onmessage({data:{id,plan:Plan.prepare(input)}}));}}
const scene={container:{clientWidth:1000,clientHeight:800},viewZoom:15,consumeCoordinate:()=>false,onRecreationFeature:f=>selected.push(f),viewportBounds:()=>box,lib:{Polyline3DInteractiveElement:Native},element:{append:e=>e.parentElement=scene.element},clearOverlay:name=>overlays.delete(name),setOverlay:async(name,items)=>overlays.set(name,items),setOwnershipOverlay:async(name,items)=>overlays.set(name,items)};
const ctx={...require('../static/map-markers.js'),Map,Set,Promise,Number,URLSearchParams,AbortController,performance,queueMicrotask,LayerViewCache:Cache,LayerViews:new Cache(),PublicLayerPlan:Plan,Worker,OwnershipWorker:class{async prepare(features){return {features};}},window:{},BCRegions:{current:{id:'oregon'},regions:{colorado:{bounds:[-109.2,36.8,-101.8,41.2]}}},LayerLoadProgress:{set(){},finish(){}},setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){},requestAnimationFrame:fn=>setImmediate(fn),localStorage:{getItem:()=>null,setItem(){}},CustomEvent:class{constructor(name,{detail}){this.type=name;this.detail=detail;}},document:{getElementById:el,addEventListener:(name,fn)=>docEvents.set(name,fn),dispatchEvent:e=>{sourceEvents.push(e);docEvents.get(e.type)?.(e);}},fetch:async url=>{calls.push(url);const p=new URL('http://local'+url).searchParams;if(p.has('id'))return {ok:true,json:async()=>({feature:{type:'Feature',properties:{id:'cpw/1',name:'Test trail',attributes:{original:true}},geometry:{type:'LineString',coordinates:[[-106.009,39.001],[-106.005,39.005],[-106.001,39.009]]}}})};const bounds=p.get('bbox').split(',').map(Number);if(url.startsWith('/api/colorado-trails'))return {ok:true,json:async()=>({features:[{type:'Feature',properties:{id:'cpw/1',name:'Test trail',display_only:true},geometry:{type:'LineString',coordinates:[[-106.009,39.001],[-106.001,39.009]]}}]})};return {ok:true,json:async()=>({total:1,returned:1,features:[{properties:{id:'zoning/1',district:'R-6'},geometry:{type:'MultiPolygon',coordinates:[[[[-122.801,45.54],[-122.79,45.54],[-122.79,45.55],[-122.801,45.54]]]]}}]})};}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('static/local-map-layers.js','utf8')+';this.init=initLocalMapLayers;',ctx);ctx.init({scene,map:{on:(name,fn)=>mapEvents.set(name,fn)},esc:String});
async function refresh(){timers.at(-1)();for(let i=0;i<40;i++)await tick();}
(async()=>{
 await refresh();assert.equal(el('cpwLayerControls').hidden,false);assert.equal(el('countyLayerControls').hidden,false);assert.equal(scene.localMapLayers.records.size,1,'Colorado trails load even when the initial context is Oregon');assert.equal(calls.length,1,'An offscreen county layer makes no request');const line=[...scene.localMapLayers.records.values()][0].el;
 box={w:-106.0098,s:39.0002,e:-105.9998,n:39.0102};await refresh();assert.equal(calls.length,1);assert.equal([...scene.localMapLayers.records.values()][0].el,line);assert.equal(constructed,1,'Padded CPW coverage retains the exact native line across a small pan');
 ctx.BCRegions.current.id='colorado';box={w:-122.8,s:45.54,e:-122.79,n:45.55};await refresh();assert.equal(scene.localMapLayers.records.size,0);assert(overlays.get('county-zoning')?.length,'Enabled Oregon districts load after moving there, independent of the old state context');assert.equal(calls.filter(x=>x.startsWith('/api/county-layers')).length,1);
 box={w:-106.01,s:39,e:-106,n:39.01};await refresh();assert.equal(scene.localMapLayers.records.size,1);assert.equal(calls.filter(x=>x.startsWith('/api/colorado-trails')).length,1,'Returning to Colorado reuses source data');assert.equal(sourceEvents.filter(e=>e.type==='cpw-features-loaded').length,2);
 const selectedLine=[...scene.localMapLayers.records.values()][0].el;
 let previews=0;
 scene.previewTrail=()=>{previews++;};
 selectedLine.events['gmp-click']({stopPropagation(){}});
 assert.equal(previews,1,'A display-only section has an immediate preview');
 mapEvents.get('click')();
 for(let i=0;i<10;i++)await tick();
 assert.equal(selected.length,0,'Blank map clicks cancel a pending source selection');
 selectedLine.events['gmp-click']({stopPropagation(){}});
 for(let i=0;i<10;i++)await tick();
 assert.equal(selected.length,1);
 assert.equal(selected[0].geometry.coordinates.length,3,'Selection must restore exact original geometry before route actions');
 assert.equal(selected[0].properties.attributes.original,true);
 selectedLine.events['gmp-click']({stopPropagation(){}});
 for(let i=0;i<10;i++)await tick();
 assert.equal(calls.filter(x=>x.includes('id=')).length,1,'Selected source records are reused');
 const display={type:'Feature',properties:{id:'pending',display_only:true},geometry:{type:'LineString',coordinates:[[0,0],[1,1]]}};
 const pending=scene.localMapLayers.sourceClick(display,[0,0]);
 docEvents.get('detail-closed')();
 await pending;
 assert.equal(selected.length,2,'Closing a preview blocks late results even if transport completes');
 console.log('Automatic Colorado/county geographic loading, small-pan native reuse and warm return passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
