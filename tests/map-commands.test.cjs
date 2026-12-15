const assert=require('node:assert/strict'),C=require('../static/map-commands.js'),R=require('../static/route-engine.js');
for(const q of ['Find ski resorts near Bend','Find ski resort in Bend','show ski areas around Bend']){const c=C.parse(q);assert.equal(c.mode,'search');assert.equal(c.category,'resort');assert.equal(c.area_query,'Bend');assert.equal(c.activity,'ski');}
assert.equal(C.parse('fly to Hoodoo').mode,'navigate');assert.equal(C.parse('turn off contours').layer_actions[0].id,'public-contours');assert.equal(C.parse('write a made-up route'),null);
const point=(name,c,kind,category='destination')=>({geometry:{type:'Point',coordinates:c},properties:{name,kind,category}});
const places=[point('Backcountry',[-121.2,44.1],'Backcountry area'),point('Hoodoo',[-121.86,44.41],'Resort area'),point('Mt. Bachelor',[-121.68,43.98],'Resort area'),point('Mt. Bachelor',[-121.68,43.98],'Resort area')];
const ranked=C.rank(places,[-121.315,44.058],'resort',R.meters);assert.equal(ranked.length,2);assert.equal(ranked[0].feature.properties.name,'Mt. Bachelor');assert.equal(C.rank(places,[-121.315,44.058],'camp',R.meters).length,0);
const tiles=C.tiles([[-106,39],[-105.5,39.3],[-105.1,39.4]]);assert.ok(tiles.length>1);assert.ok(tiles.every(b=>b[2]-b[0]<=.24001&&b[3]-b[1]<=.18001));assert.throws(()=>C.tiles([[-120,40],[-100,45]]),/24/);
// All legs use the same source graph; crossings with different nodes remain disconnected.
const f=(id,coords,ids,props={})=>({geometry:{type:'LineString',coordinates:coords},properties:{id,node_ids:ids,category:'trail',...props}}),a=[-106,39],b=[-105.999,39],c=[-105.998,39];
const graph=R.graph([f('one',[a,b],[1,2]),f('two',[b,c],[2,3])],'backpack');assert.equal(R.routeOnGraph(graph,a,b).feature_ids[0],'one');assert.equal(R.routeOnGraph(graph,b,c).feature_ids[0],'two');assert.throws(()=>R.route([f('walk',[a,b],[1,2])],a,b,'offroad'),/No usable/);assert.equal(R.route([f('road',[a,b],[1,2],{highway:'track',motor_vehicle:'yes'})],a,b,'offroad').coordinates.length,2);
console.log('Map commands, nearby category ranking, bounded source tiles, shared graph and activity permissions passed.');
