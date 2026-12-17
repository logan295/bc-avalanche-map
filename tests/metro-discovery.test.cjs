const assert=require('node:assert/strict'),fs=require('node:fs');
const commands=require('../static/map-commands.js'),routes=require('../static/route-engine.js');
const here=[-122.80378,45.4871723];
const {features}=JSON.parse(fs.readFileSync('static/data/oregon/metro-trails.geojson'));
for(const prompt of ['find me a hike in Beaverton','Show me a hike near Beaverton']){
  const request=commands.parse(prompt);
  assert.equal(request.mode,'discover');
  assert.equal(request.area_query,'Beaverton');
  const choices=routes.discover(features,here,request);
  assert.equal(choices.length,3);
  for(const option of choices){
    assert.match(option.name,/trail|loop|greenway|boardwalk/i);
    assert.deepEqual(option.pieces[0].coordinates,[...option.pieces[1].coordinates].reverse());
    assert.ok(option.pieces[0].feature_ids.every(id=>features.some(f=>f.properties.id===id)));
  }
}
const search=commands.parse('Show me hiking trails near Beaverton');
assert.equal(search.category,'trail');
assert.ok(commands.rank(features,here,search.category,routes.meters).length);
const modes=require('../static/map-modes.js');
for(const mode in modes.modes)assert.ok(modes.selection(mode).includes(modes.modes[mode].color));
assert.equal(commands.parse('Turn on Washington swell').coast,'washington');
