const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const views=require('../static/layer-panel.js'),detail=require('../static/trail-detail.js');
const markers=require('../static/map-markers.js');
const inputs=new Map([...fs.readFileSync('static/index.html','utf8').matchAll(/<input [^>]*id="([^"]+)"[^>]*>/g)].map(([tag,id])=>[id,tag]));
for(const id of ['public-trails','public-roads','public-mvum','public-blm','cpwOn','slopeOn','slopeAngleOn','peaksOn']){
  assert.doesNotMatch(inputs.get(id),/\bchecked\b/,id+' starts off');
}
for(const id of ['forecastOn','trailsOn','bikeTrailsOn','runsOn','toursOn','liftsOn','iconsOn']){
  assert.match(inputs.get(id),/\bchecked\b/,id+' starts on');
}
assert.match(inputs.get('op'),/value="0\.15"/);
const enabled=view=>views.ids.filter(id=>views.enabled(view,id));
assert.deepEqual(enabled('bike'),['bikeTrailsOn','cpwOn']);
assert.deepEqual(enabled('hiking'),['trailsOn','cpwOn']);
assert.deepEqual(enabled('mvum'),['public-mvum']);
assert.equal(enabled('all').length,views.ids.length);
assert(!views.ids.includes('forecastOn'));
for(const view of ['bike','hiking']){
  const trail={category:'trail',bicycle:'yes',foot:'yes'};
  assert(views.includes(view,trail));
  assert(!views.includes(view,{...trail,access:'private'}));
  assert(!views.includes(view,{category:'piste'}));
  assert(!views.includes(view,{category:'trail',dataset:'cpw'}));
  assert(views.includes(view,{...trail,dataset:'cpw'}));
  assert.equal(markers.trailColor({...trail,displayRole:view}),markers.MapMarkerRoles[view].color);
}
assert(!views.includes('bike',{category:'trail',bicycle:'no',mtb_scale:1}));
assert.deepEqual(detail.facts({category:'piste',length_m:1609.344}),[['Section','1.00 mi'],['Difficulty','Unrated']]);
assert.deepEqual(detail.facts({length_m:20,mtb_scale:0,surface:'fine_gravel'}),[['Section','66 ft'],['Difficulty','MTB 0'],['Surface','Fine gravel']]);
assert.equal(detail.facts({attributes:{trail_surface:'gravel'}})[1][1],'Gravel');
assert.equal(detail.facts({})[0][1],'Unknown');
const water=JSON.parse(fs.readFileSync('static/data/water.geojson')).features;
assert.equal(new Set(water.map(f=>f.properties.id)).size,water.length);
for(const f of water){
  const {properties:p,geometry:g}=f;
  assert.equal(g.type,'Point');assert(g.coordinates.every(Number.isFinite));
  assert.equal(markers.markerRole(p),p.category);assert.match(p.source_url,/^https:\/\//);
  assert(markers.MapMarkerRoles[p.category]);
}
for(const region of ['oregon','colorado'])for(const category of ['waterfall','hotSpring','swimming'])
  assert(water.some(f=>f.properties.region===region&&f.properties.category===category));
const ctx={...markers,console,performance};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('static/google-3d.js','utf8')+';this.Scene=GoogleTerrainScene;',ctx);
class Element{
  constructor(opts){Object.assign(this,opts);this.dataset={};}
  addEventListener(){}
  remove(){this.parentElement=null;}
}
const scene=new ctx.Scene({clientWidth:390,clientHeight:800},{});
scene.lib={Polyline3DElement:Element,Polyline3DInteractiveElement:Element};
scene.element={range:2000,center:{lat:44,lng:-121},append(el){el.parentElement=this;}};
scene.viewportBounds=()=>({w:-122,s:43,e:-120,n:45});
const trail={properties:{id:'x',category:'trail',name:'Path'},geometry:{type:'LineString',coordinates:[[-121.01,44],[-120.99,44]]}};
const road={...trail,properties:{id:'y',category:'road',name:'Road'},geometry:{...trail.geometry,coordinates:[[-121.01,44.0001],[-120.99,44.0001]]}};
(async()=>{
  scene.iconsVisible=false;scene.recreationData={features:[trail,road]};
  await scene.renderRecreation();
  let hit;
  scene.onRecreationFeature=(feature,coord)=>{hit={feature,coord};};
  assert(scene.pickNearbyLine([-121,44.00001]));assert.equal(hit.feature,trail);assert.equal(hit.coord[1],44);
  assert(scene.pickNearbyLine([-121,44.00009]));assert.equal(hit.feature,road);
  assert(!scene.pickNearbyLine([-121,44.002]));
  scene.recreationRecords.get('x').lines[0].remove();
  scene.recreationRecords.get('y').lines[0].remove();
  assert(!scene.pickNearbyLine([-121,44.00001]),'Hidden geometry cannot receive taps');
  scene.renderRecreation=()=>assert.fail('Selection must never redraw the entire network');
  scene.setSelectedFeature(trail);
  const first=scene.selectionElements[0];assert.equal(first.strokeColor,markers.trailColor(trail.properties));
  scene.setSelectedFeature(road);assert.equal(first.parentElement,null);
  assert.equal(scene.selectionElements.length,1);
  scene.setSelectedFeature(null);assert.equal(scene.selectionElements.length,0);
  console.log('Trail presets, water sources, section details, nearest line and local selection updates passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
