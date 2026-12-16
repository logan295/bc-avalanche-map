const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),Clusters=require('../static/icon-clusters.js');
const camera={center:{lng:-121.87,lat:44.4},range:100000,heading:0,tilt:0,width:390,height:844};
assert(Clusters.spacing(camera)>Clusters.spacing({...camera,range:900}));
assert(Clusters.spacing({...camera,tilt:55})>Clusters.spacing(camera));
const badge={left:60,top:120,right:84,bottom:144};
assert.equal(Clusters.obscured(badge,[],390,844),false);
assert(Clusters.obscured({...badge,left:-2},[],390,844));
assert(Clusters.obscured(badge,[{left:0,top:0,right:65,bottom:320}],390,844));
const items=Array.from({length:100},(_,i)=>({id:String(i),coord:[-121.87+(i%10)*.001,44.4+Math.floor(i/10)*.001]})),before=JSON.stringify(items);
const wide=Clusters.group(items,camera,60),close=Clusters.group(items,{...camera,range:300},42);
assert(wide.length<close.length);assert.equal(wide.flatMap(g=>g.members).length,100);assert.equal(new Set(wide.flatMap(g=>g.members.map(m=>m.id))).size,100);assert.equal(JSON.stringify(items),before,'Clustering must not alter source coordinates');
assert.deepEqual(Clusters.group([...items].reverse(),camera,60),wide,'Source order cannot reshuffle clusters');
assert.equal(Clusters.group(items,{...camera,range:100}).length,100,'Close inspection exposes even co-located pins');
for(const tilt of [0,45,70])for(const heading of [0,90,270]){const p=Clusters.project([-121.87,44.4],{...camera,tilt,heading});assert(Math.abs(p[0]-195)<1e-6&&Math.abs(p[1]-422)<1e-6,'Map center projects at viewport center for tilted/rotated cameras');}
class El{constructor(o){Object.assign(this,o);this.dataset={};this.listeners={};}addEventListener(name,fn){this.listeners[name]=fn;}append(){}remove(){this.parentElement=null;}}
const ctx={...require('../static/map-markers.js'),NativeMapSymbols:require('../static/map-symbols.js'),IconClusters:Clusters,performance,console,URL,Map,Set,WeakMap,mapPin:()=>({}),nativeMapSymbol:()=>({}),document:{createElement:()=>({content:{firstElementChild:{}},innerHTML:''})},setTimeout,clearTimeout};vm.createContext(ctx);vm.runInContext(fs.readFileSync('static/google-3d.js','utf8')+';this.Scene=GoogleTerrainScene',ctx);
const scene=new ctx.Scene({clientWidth:390,clientHeight:844},{});scene.lib={Polyline3DInteractiveElement:El,MarkerInteractiveElement:El,Marker3DInteractiveElement:El};scene.markerLib={PinElement:El};scene.element={...camera,center:camera.center,querySelectorAll:()=>[],append:e=>e.parentElement=scene.element};scene.viewportBounds=()=>({w:-122,e:-121,s:44,n:45});
scene.recreationData={features:items.map((item,i)=>({properties:{id:item.id,name:'Trail '+i,category:'trail'},geometry:{type:'LineString',coordinates:[item.coord,[item.coord[0]+.0001,item.coord[1]+.0001]]}}))};scene.renderRecreation();const lines=[...scene.recreationRecords.values()].flatMap(r=>r.lines);assert.equal(lines.length,100);assert(lines.every(el=>el.parentElement));assert(scene.iconClusters.size>0);
const cluster=[...scene.iconClusters.values()][0];let navigation;scene.lookAt=(...args)=>navigation=args;cluster.marker.listeners['gmp-click']({stopPropagation(){},preventDefault(){}});assert.equal(navigation[2],38000);
const farWidth=lines[0].strokeWidth;
scene.element.range=100;scene.renderRecreation();
assert(lines[0].strokeWidth>farWidth,'Zoom changes the width in place');
assert.equal(scene.iconClusters.size,0);assert.deepEqual([...scene.recreationRecords.values()].flatMap(r=>r.lines),lines,'Zoom and grouping retain every native trail line by identity');scene.setIconsVisible(false);assert(lines.every(el=>el.parentElement),'Master icon toggle also retains all lines');assert.equal(scene.iconClusters.size,0);
const original=scene.recreationData;scene.setRecreation({features:[]});assert(lines.every(el=>!el.parentElement));scene.setIconsVisible(true);scene.setRecreation(original);assert.deepEqual([...scene.recreationRecords.values()].filter(r=>r.active).flatMap(r=>r.lines),lines,'A source layer toggle reuses its exact native line objects');
console.log('Zoom grouping, deterministic membership, tilted projection, cluster click and 100 retained native trail lines passed.');
(async()=>{
 ctx.requestAnimationFrame=fn=>setImmediate(()=>fn(performance.now()));
 const s=new ctx.Scene({clientWidth:390,clientHeight:844},{});s.lib=scene.lib;s.markerLib=scene.markerLib;s.element={...camera,center:camera.center,querySelectorAll:()=>[],append:e=>e.parentElement=s.element};
 await s.setOverlay('peaks',Array.from({length:5000},(_,i)=>({point:[-121.87+(i%50)*.0002,44.4+Math.floor(i/50)*.0002],role:'peak',title:'Peak '+i})));
 assert.equal(s.overlayMarkerSpecs.get('peaks').length,5000);assert([...s.iconClusters.values()].reduce((n,r)=>n+r.group.members.length,0)>4900);assert((s.overlays.get('peaks')||[]).length<100,'Grouped source points must not instantiate thousands of invisible native markers');
 s.setIconsVisible(false);assert.equal(s.iconClusters.size,0);s.setIconsVisible(true);assert(s.iconClusters.size>0);
 console.log('5,000 source points cluster before native allocation; master off/on restores groups without a data fetch.');
})().catch(e=>{console.error(e);process.exitCode=1;});

(async()=>{
 const s=new ctx.Scene({clientWidth:390,clientHeight:844},{});s.lib=scene.lib;s.markerLib=scene.markerLib;s.element={...camera,center:camera.center,querySelectorAll:()=>[],append:e=>e.parentElement=s.element};
 await s.setOverlay('peaks',[{point:[-121.87,44.4],role:'peak',title:'Oregon'},...Array.from({length:5000},(_,i)=>({point:[-106+(i%50)*.001,39+Math.floor(i/50)*.001],role:'peak',title:'Colorado '+i}))]);
 assert.equal(s.overlays.get('peaks').length,1,'Offscreen state points never allocate native markers');
 s.element.center={lng:-106,lat:39};s.syncIconClusters();assert(s.iconClusters.size>0,'A camera move reveals the other state without replacing source specifications');assert(!s.overlays.get('peaks')[0].parentElement,'The old state marker detaches after moving away');
 console.log('Both-state marker specifications persist while offscreen native allocation stays bounded.');
})().catch(e=>{console.error(e);process.exitCode=1;});

// Agency and Colorado badges reuse their clickable line records and honor the master switch.
{
 const s=new ctx.Scene({clientWidth:390,clientHeight:844},{});
 s.lib=scene.lib;s.markerLib=scene.markerLib;
 s.element={...camera,center:camera.center,querySelectorAll:()=>[],append:e=>e.parentElement=s.element};
 const record=(id,anchor)=>({el:{parentElement:s.element},anchor,feature:{properties:{id,name:'Pine Ridge'}}});
 const lines=new Map([['far',record('far',[-104,39])],['near',record('near',[-121.87,44.4])]]);
 let selected;
 s.publicLayerManager={states:new Map([['trails',{records:lines}]]),inspect:f=>selected=f};
 s.consumeCoordinate=()=>false;
 s.syncIconClusters();
 const marker=[...s.trailBadges.values()][0].marker;
 assert.equal(marker.dataset.markerRole,'trails');
 marker.listeners['gmp-click']({stopPropagation(){}});
 assert.equal(selected.properties.id,'near');
 s.syncIconClusters();assert.equal([...s.trailBadges.values()][0].marker,marker);
 s.localMapLayers={records:new Map([['cpw',record('local',[-121.87,44.4])]])};
 s.syncIconClusters();assert.equal(s.iconClusters.size,1);assert.equal(marker.parentElement,null);
 s.setIconsVisible(false);assert.equal(s.trailBadges.size,0);assert.equal(s.iconClusters.size,0);
 assert.equal(lines.get('near').el.parentElement,s.element);
 s.setIconsVisible(true);assert.equal(s.iconClusters.size,1);
 s.localMapLayers.records.clear();lines.clear();s.syncIconClusters();assert.equal(s.iconClusters.size,0);
}
