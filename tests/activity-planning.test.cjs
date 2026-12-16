const assert=require('node:assert/strict'),fs=require('node:fs');
const R=require('../static/route-engine.js'),M=require('../static/map-modes.js'),C=require('../static/map-commands.js');
const {markerRole,MapMarkerRoles}=require('../static/map-markers.js');
for(const [key,mode] of Object.entries(M.modes)){
  const profile=M.settings(key,null,{});
  for(const id of Object.values(mode.groups).flat())assert.ok(Object.hasOwn(profile,id),id);
  assert.equal(profile.nuclearOn,key==='history');
  assert.equal(M.settings(key,{dispersedOn:false},{}).dispersedOn,false);
  assert.ok(M.waypoint('12',key).includes(mode.color));
}
assert.ok(M.settings('ohv',null,{}).dispersedOn);
assert.equal(C.parse('find dispersed camping near Bend').category,'dispersed');
assert.equal(C.parse('turn on dispersed camping').layer_actions[0].id,'dispersedOn');
assert.equal(C.parse('make this an out and back').route_action,'out_and_back');
assert.equal(C.parse('reverse my route').route_action,'reverse');
for(const name of ['history','dispersed']){
  const records=JSON.parse(fs.readFileSync('static/data/'+name+'.geojson')).features;
  assert.ok(records.length>100);
  assert.equal(new Set(records.map(f=>f.properties.id)).size,records.length);
  for(const f of records){
    assert.equal(markerRole(f.properties),f.properties.category);
    assert.ok(MapMarkerRoles[markerRole(f.properties)]);
    assert.match(f.properties.source_url,/^https:\/\//);
    if(name==='dispersed')assert.equal(f.properties.activity,'Dispersed Camping');
  }
  if(name==='history')assert.equal(records.find(f=>f.properties.name==='Trinity').properties.date,'1945-07-16');
}
const line=(id,c,ids,p={})=>({geometry:{type:'LineString',coordinates:c},properties:{id,name:id,node_ids:ids,category:'trail',...p}});
const x=line('east',[[-106.01,39],[-105.99,39]],[1,2]),y=line('north',[[-106,38.99],[-106,39.01]],[3,4]);
const a=[-106.003,39],b=[-105.997,39],crossing=[-106,39];
const graph=R.graph([x,y]);
assert.deepEqual(R.onLine(x.geometry,[a[0],39.001]),a);
for(let i=0;i<10;i++){
  const r=R.routeOnGraph(graph,a,b);
  assert.ok(Math.abs(r.length_m-R.meters(a,b))<.01);
  assert.equal(r.coordinates.length,2);
}
assert.equal(graph.size,4);
assert.throws(()=>R.routeOnGraph(graph,crossing,b,'north','east'),/not connected/);
assert.ok(R.routeOnGraph(graph,crossing,b,'east','east').length_m>0);
const one=line('one',x.geometry.coordinates,[1,2],{oneway:'yes'});
assert.throws(()=>R.route([one],b,a,'bike'),/not connected/);
assert.ok(R.route([one],a,b,'bike').length_m>0);
assert.equal(R.discover([one],a,{activity:'bike'}).length,0);
const trip=R.discover([x],a)[0];assert.equal(trip.length_m,trip.pieces.reduce((n,p)=>n+p.length_m,0));
assert.deepEqual(trip.pieces[0].coordinates,[...trip.pieces[1].coordinates].reverse());
assert.equal(R.discover([x],a,{distanceMiles:1,maximum:true}).length,0);
const dense=Array.from({length:10000},(_,i)=>[-106+i/1e6,39]);
const samples=R.sample(dense,80);
assert.ok(samples.length<15);assert.deepEqual(samples.at(-1),dense.at(-1));
console.log('Activity presets, reference records, interior snaps, crossings, one-way routes and sample bounds passed.');
assert.equal(C.parse('Find a hike under 3 miles near Bend').maximum,true);
assert.throws(()=>R.sample(dense,0),/positive/);
