const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let constructed=0;class El{constructor(options){Object.assign(this,options);constructed++;}addEventListener(){}remove(){this.parentElement=null;}append(){} }
const context={...require('../static/map-markers.js'),console,performance,URL,Map,Set,WeakMap,mapPin:()=>({}),requestAnimationFrame:fn=>setImmediate(()=>fn(performance.now()))};vm.createContext(context);vm.runInContext(fs.readFileSync('static/google-3d.js','utf8')+'\nthis.Scene=GoogleTerrainScene;',context);
(async()=>{
 const scene=new context.Scene({},{});scene.lib={Polygon3DInteractiveElement:El,Polyline3DInteractiveElement:El};scene.element={append:el=>el.parentElement=scene.element};
 const path=[[0,0],[1,1]],items=Array.from({length:100},(_,i)=>({key:String(i),path,color:'#17723e'}));
 let stats=await scene.setOwnershipOverlay('land',items);assert.equal(stats.created,100);assert.equal(scene.overlays.get('land').length,100);
 stats=await scene.setOwnershipOverlay('land',items);assert.equal(stats.created,0);assert.equal(stats.reused,100);assert.equal(constructed,100,'Warm redraw creates no objects');
 stats=await scene.setOwnershipOverlay('land',items.map(x=>({...x,color:'#ff0000'})));assert.equal(stats.reused,100);assert.equal(scene.overlays.get('land')[0].strokeColor,'#ff0000');
 const pending=scene.setOwnershipOverlay('land',Array.from({length:500},(_,i)=>({key:'new'+i,path:[[0,0],[i,1]],color:'#fff'})));scene.clearOverlay('land');await pending;assert.equal(scene.overlays.has('land'),false,'Off during batch cannot resurrect objects');
 // Statewide recreation data should create only objects whose geometry intersects this view.
 const recreation=new context.Scene({},{});recreation.lib={Polyline3DInteractiveElement:El,Marker3DInteractiveElement:El};recreation.markerLib={PinElement:El};recreation.element={append:el=>el.parentElement=recreation.element};recreation.viewportBounds=()=>({w:0,e:1,s:0,n:1});Object.defineProperty(recreation,'viewZoom',{value:12});
 recreation.recreationData={features:[{geometry:{type:'LineString',coordinates:[[.1,.1],[.2,.2]]},properties:{id:'near',category:'trail',name:'Near'}},...Array.from({length:2979},(_,i)=>({geometry:{type:'LineString',coordinates:[[10+i,10],[11+i,11]]},properties:{id:'far'+i,category:'trail',name:'Far'}}))]};recreation.renderRecreation();assert.equal(recreation.recreationRecords.size,1,'Offscreen2,979 trails create zero native objects');
 const retained=recreation.recreationRecords.get('near').marker;assert.equal(retained.collisionBehavior,'OPTIONAL_AND_HIDES_LOWER_PRIORITY');assert.equal(recreation.recreationRecords.get('near').lines.length,1,'Trail geometry remains mounted when its badge can yield');assert.equal(retained.drawsWhenOccluded,true);recreation.setSelectedFeature(null);assert.equal(recreation.recreationRecords.get('near').marker,retained,'Blank selection retains source marker');
 const section={geometry:{type:'LineString',coordinates:[[0,0],[1,1],[2,2],[6,6],[3,3]]}};
 const anchor=recreation.lineAnchor(section,([x])=>x<=3);
 assert.deepEqual(anchor,[1,1],'Anchor belongs to the longest continuous visible run');
 section.badge={coord:anchor};
 assert.equal(recreation.lineAnchor(section,([x])=>x>=1),anchor,'Panning keeps the previous visible vertex');
 assert.deepEqual(recreation.lineAnchor(section,([x])=>x>=2),[6,6]);
 const zone={geometry:{type:'Polygon',coordinates:[[[0,0],[1,1],[1,0],[0,0]]]},properties:{danger_level:2}};
 const other={...zone,geometry:{...zone.geometry,coordinates:[[[1,0],[1,1],[2,1],[1,0]]]}};
 scene.setForecast({features:[zone,other]});
 const [kept,removed]=scene.polygons;
 scene.setForecast({features:[{...zone,properties:{danger_level:3}}]});
 assert.equal(scene.polygons[0].el,kept.el,'Unchanged forecast geometry stays mounted');
 assert.equal(kept.el.fillColor,'#F7941E26');
 assert.equal(kept.properties.danger_level,3);
 assert.equal(removed.el.parentElement,null);
 scene.setForecastVisibility(false);
 scene.setForecast({features:[zone,other]});
 assert(scene.polygons.every(({el})=>!el.parentElement),'Late forecast data respects the hidden layer');
 scene.setForecastVisibility(true);
 assert(scene.polygons.every(({el})=>el.parentElement));
 console.log('Native overlay reuse, recoloring, cancellation and statewide trail culling passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
// Tilted views must retain source points well above the previous zoom cutoff.
const markerContext={...require('../static/map-markers.js'),console,performance,URL,Map,Set,WeakMap,requestAnimationFrame:fn=>setImmediate(()=>fn(performance.now())),mapPin:()=>({})};vm.createContext(markerContext);vm.runInContext(fs.readFileSync('static/map-data.js','utf8')+'\n'+fs.readFileSync('static/google-3d.js','utf8')+'\nthis.Scene=GoogleTerrainScene;',markerContext);
class IndependentMarker{constructor(options){Object.assign(this,options);}append(){}addEventListener(){}remove(){this.parentElement=null;}}
const wide=new markerContext.Scene({clientWidth:800,clientHeight:600},{});wide.lib={Marker3DInteractiveElement:IndependentMarker,Polyline3DInteractiveElement:IndependentMarker};wide.markerLib={PinElement:IndependentMarker};wide.element={center:{lat:0,lng:0},range:300000,tilt:60,heading:0,append:el=>el.parentElement=wide.element};wide.recreationData={features:[{type:'Feature',geometry:{type:'Point',coordinates:[0,0]},properties:{id:'surf-wide',name:'Source point',category:'surf'}}]};wide.renderRecreation();assert.equal(wide.recreationRecords.size,1,'Surf points remain at regional zoom');const bounds=wide.viewportBounds();assert.ok(bounds.n>Math.abs(bounds.s),'Tilted footprint covers asymmetric horizon');const stable=wide.recreationRecords.get('surf-wide').marker;assert.equal(stable.collisionBehavior,'REQUIRED','Primary source points never yield to secondary badges');wide.setSelectedFeature(null);assert.equal(wide.recreationRecords.get('surf-wide').marker,stable);console.log('Regional source markers, blank-map retention and tilted-camera footprint passed.');
(async()=>{
 const ctx={console,performance,URL,Map,Set,WeakMap,matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>ctx.frames.push(fn),frames:[]};vm.createContext(ctx);vm.runInContext(fs.readFileSync('static/google-3d.js','utf8')+'\nthis.Scene=GoogleTerrainScene;',ctx);
 const scene=new ctx.Scene({},{});scene.lib={Polyline3DElement:IndependentMarker};const mounted=[];scene.element={append:el=>{el.parentElement=scene.element;mounted.push(el)}};
 const feature=(x)=>({type:'Feature',geometry:{type:'LineString',coordinates:[[x,0],[x+.001,0],[x+.002,0]]},properties:{danger_level:2}});
 assert.equal(await scene.appendRouteLeg({features:[feature(0)]},{animate:false}),true);const first=scene.routeElements[0];
 assert.equal(await scene.appendRouteLeg({features:[feature(1)]},{animate:false}),true);assert.equal(scene.routeData.features.length,2);assert.equal(scene.routeElements[0],first,'Appending never recreates a prior leg');assert.equal(first.outerColor,'#ffffff');
 const pending=scene.appendRouteLeg({features:[feature(2)]},{animate:true});scene.setRoute({type:'FeatureCollection',features:[]});ctx.frames.shift()(performance.now()+600);assert.equal(await pending,false,'Clear cancels pending native leg drawing');assert.equal(scene.routeData.features.length,0);
 console.log('Verified native route append, separate legs, white outline and cancellation passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
wide.setIconsVisible(false);assert.equal(wide.recreationRecords.get('surf-wide').marker,null);wide.setIconsVisible(true);assert.ok(wide.recreationRecords.get('surf-wide').marker);console.log('Icon master toggles cached source markers without source refetch.');
// Crisp native category markers must not pass GPU-only options to HTML markers.
{
 class VectorMarker extends IndependentMarker{constructor(options){assert.equal(options.sizePreserved,undefined);assert.equal(options.drawsWhenOccluded,undefined);super(options);}append(symbol){this.symbol=symbol;}}
 const ctx={console,performance,URL,Map,Set,WeakMap,nativeMapSymbol:(role,size)=>({role,width:size,height:size}),mapPin:()=>({template:true})};vm.createContext(ctx);vm.runInContext(fs.readFileSync('static/google-3d.js','utf8')+'\nthis.Scene=GoogleTerrainScene;',ctx);
 const s=new ctx.Scene({},{});s.lib={MarkerInteractiveElement:VectorMarker,Marker3DInteractiveElement:IndependentMarker};s.markerLib={PinElement:IndependentMarker};s.element={querySelectorAll:()=>Array(3)};s.refreshMarkerBudget();
 const options={position:{lng:0,lat:0},title:'Named trail',collisionBehavior:'REQUIRED'};
 const crisp=s.categoryMarker(options,'hiking');assert(crisp instanceof VectorMarker);assert.equal(crisp.symbol.width,24);assert.equal(crisp.dataset.markerRenderer,'vector');assert.equal(s.htmlMarkerCount,4);
 s.htmlMarkerCount=1000;const dense=s.categoryMarker(options,'hiking');assert(!(dense instanceof VectorMarker));assert.equal(dense.dataset.markerRenderer,'texture');assert.equal(dense.sizePreserved,true);assert.equal(dense.drawsWhenOccluded,true);
 console.log('Retina category markers use24px vectors, preserve valid SDK options and retain dense-view GPU fallback.');
}
