const assert=require('node:assert/strict');
const fs=require('node:fs');
const {MapMarkerRoles:styles,markerRole,trailColor}=require('../static/map-markers.js');
const art=require('../static/map-symbols.js');
const clusters=require('../static/icon-clusters.js');
const legend=require('../static/map-legend.js');
const commands=require('../static/map-commands.js');

assert.deepEqual(Object.keys(art),Object.keys(styles));
for(const [role,svg] of Object.entries(art)){
  assert.equal(svg,fs.readFileSync('static'+styles[role].map_src,'utf8'));
  assert.match(svg,/width="24" height="24" viewBox="0 0 24 24"/);
  assert.match(svg,/style="[^"]*stroke:none/,'Block the global toolbar stroke on '+role);
  assert.ok(svg.includes('fill="'+styles[role].color+'"'));
}
const layerRoles=['hiking','bike','ski','backcountry','lift','trails','tracks','roads','mvum','blm','cpw'];
assert.equal(new Set(layerRoles.map(id=>styles[id].color)).size,layerRoles.length);
const walk={category:'trail'},bike={...walk,mtb_scale:0},road={...walk,highway:'track',motor_vehicle:'designated'};
assert.deepEqual([walk,bike,road].map(markerRole),['hiking','bike','tracks']);
assert.equal(markerRole({category:'trailhead',dataset:'cpw'}),'trailhead');
assert.equal(trailColor({category:'piste',difficulty:'intermediate'}),'#1676d2');
assert.equal(trailColor({category:'piste',difficulty:'unknown'}),'#5a6a80');
assert.equal(commands.parse('turn off bike trails').layer_actions[0].id,'bikeTrailsOn');
const members=['hiking','bike','hiking'].map(role=>({role}));
const summary=clusters.summary(members,styles);
assert.equal(summary.role,'hiking');
assert.deepEqual(summary,clusters.summary(members.reverse(),styles));
assert.match(summary.label,/1 Mountain biking/);
const group=clusters.symbol(summary.role,1024,art);
assert.ok(group.includes('>1024</text>')&&group.includes(styles.hiking.color));
const el={parentElement:{}},geometry={type:'LineString',coordinates:[[0,0],[1,1]]};
const records=new Map([walk,bike,road].map((properties,i)=>[i,{feature:{properties,geometry},marker:el,lines:[el]}]));
const key=legend.entries({recreationRecords:records},{w:0,s:0,e:1,n:1});
assert.deepEqual(key.map(r=>r.color),[walk,bike,road].map(trailColor));
assert.deepEqual(key.map(r=>r.icon),['hiking','bike','tracks']);
console.log('Map symbols, distinct trail colors, mixed groups, layer commands and key agree.');
