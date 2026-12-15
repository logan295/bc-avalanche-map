const assert=require('node:assert/strict');const R=require('../static/route-engine.js');
const trail=(id,coords,ids,extra={})=>({type:'Feature',geometry:{type:'LineString',coordinates:coords},properties:{id,category:'trail',node_ids:ids,...extra}});
const A=[-106,39],B=[-105.999,39],C=[-105.998,39],D=[-105.999,39.001];
const features=[trail('ab',[A,B],[1,2]),trail('bc',[B,C],[2,3]),trail('bd',[B,D],[2,4])];
const r=R.route(features,A,C);assert.equal(r.coordinates.length,3);assert.deepEqual(r.feature_ids.sort(),['ab','bc']);assert.ok(r.length_m>170&&r.length_m<180);
assert.throws(()=>R.route([features[0],trail('disconnected',[D,C],[40,30])],A,C),/not connected/);
assert.throws(()=>R.route([trail('private',[A,B],[1,2],{access:'private'})],A,B),/No usable/);
assert.throws(()=>R.route([trail('piste',[A,B],[1,2],{category:'piste'})],A,B),/No usable/);
assert.throws(()=>R.route(features,[-107,40],C),/within 100/);
// Lines crossing visually without shared OSM nodes do not become intersections.
assert.throws(()=>R.route([trail('x',[[-106,39],[-105.998,39]],[10,11]),trail('y',[[-105.999,38.999],[-105.999,39.001]],[12,13])],[-106,39],[-105.999,39.001]),/not connected/);
// Exact boundary intersections detect even a narrow zone between route vertices.
const zone={type:'Feature',geometry:{type:'Polygon',coordinates:[[[-105.9997,38.99],[-105.9993,38.99],[-105.9993,39.01],[-105.9997,39.01],[-105.9997,38.99]]]},properties:{id:'narrow',name:'Narrow',danger_level:3}};
const hz=R.hazards([A,C],{features:[zone]});assert.equal(hz.zones.length,1);assert.ok(hz.zones[0].length_m>34&&hz.zones[0].length_m<36);assert.ok(hz.uncovered_m>130);assert.equal(hz.features.length,3);
// Polygon holes do not receive the enclosing zone's rating.
const hole=JSON.parse(JSON.stringify(zone));hole.geometry.coordinates.push([[-105.9996,38.999],[-105.9994,38.999],[-105.9994,39.001],[-105.9996,39.001],[-105.9996,38.999]]);assert.equal(R.inFeature([-105.9995,39],hole),false);
assert.equal(R.inFeature([-105.99965,39],hole),true);
console.log('Route geometry, connectivity, access exclusions and forecast intersection checks passed.');

assert.equal(R.sampleGrid(new Float32Array([0,10,20,30]),.5,.5,2),15);
assert.equal(R.sampleGrid(new Float32Array([0,10,20,30]),4,4,2),30);

// Discovery preserves source nodes and excludes private or disconnected parking.
const E=[-106,39],F=[-105.99,39],G=[-105.98,39];
const publicHike=trail('public-hike',[E,F,G],[100,101,102],{name:'Public hike',source_url:'https://www.openstreetmap.org/way/100'});
const privateHike=trail('private-hike',[E,[-106,39.01]],[200,201],{name:'Private hike',access:'private'});
const parking={type:'Feature',geometry:{type:'Point',coordinates:E},properties:{id:'parking',category:'parking',name:'Mapped parking'}};
const discoveries=R.discover([publicHike,privateHike,parking],E,{distanceMiles:2});
assert.equal(discoveries.length,1);assert.equal(discoveries[0].name,'Public hike');assert.equal(discoveries[0].parking_mapped,true);assert.ok(publicHike.geometry.coordinates.some(c=>c[0]===discoveries[0].turnaround.geometry.coordinates[0]&&c[1]===discoveries[0].turnaround.geometry.coordinates[1]));
assert.equal(R.discover([publicHike,{...parking,geometry:{type:'Point',coordinates:[-106,39.005]}}],E)[0].parking_mapped,false);
console.log('Discovery source endpoints and public access checks passed.');
