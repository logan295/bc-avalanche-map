const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const flush=()=>new Promise(setImmediate);
function fixture(phone=false){
 const requests=[];let navigations=0;
 const context={matchMedia:()=>({matches:phone}),setTimeout,clearTimeout,console,Map,Set,Promise,URLSearchParams,Date,queueMicrotask,location:{search:'',assign:()=>navigations++},localStorage:{getItem:()=>null},fetch:url=>new Promise((resolve,reject)=>requests.push({url,resolve:data=>resolve({ok:true,json:async()=>data}),reject}))};
 vm.createContext(context);vm.runInContext(fs.readFileSync('static/regions.js','utf8')+';this.regions=BCRegions;',context);return {regions:context.regions,requests,get navigations(){return navigations;}};
}
const point=(id,coord)=>({type:'Feature',properties:{id,name:id},geometry:{type:'Point',coordinates:coord}});
(async()=>{
 const mobile=fixture(true),seen=[];
 mobile.regions.select('oregon');
 const mobileData=mobile.regions.collection('starter',fc=>seen.push(fc.features.length));
 assert.deepEqual(mobile.requests.map(x=>x.url),['/data/oregon/recreation.geojson']);
 mobile.requests[0].resolve({features:[point('oregon',[-122,44])]});await flush();
 assert.deepEqual(seen,[1]);assert.equal(mobile.requests.length,2);
 mobile.requests[1].resolve({features:[point('colorado',[-106,39])]});await mobileData;
 assert.deepEqual(seen,[1,2],'Mobile prioritizes local trails while retaining both states');
 const failed=fixture(true),partial=failed.regions.collection('starter');
 failed.requests[0].reject(Error('offline'));await flush();
 failed.requests[1].resolve({features:[point('oregon',[-122,44])]});
 assert.equal((await partial).features.length,1,'A failed primary request releases the other state');
 const f=fixture(),r=f.regions;
 assert(r.contains(-106,39)&&r.contains(-122,44));r.use(-122,44);assert.equal(r.current.id,'oregon');r.use(-106,39);assert.equal(r.current.id,'colorado');r.select('oregon');assert.equal(f.navigations,0,'Changing geographic context never reloads the page');
 assert.equal(r.forCoordinate([-106,39]).id,'colorado','A feature has its own region before the camera arrives');
 assert.deepEqual(Array.from(r.clip([-106.1,38.9,-105.9,39.1])),[-106.1,38.9,-105.9,39.1],'Colorado views are queryable while Oregon is the initial context');
 const updates=[],collection=r.collection('starter',fc=>updates.push(fc));assert.equal(f.requests.length,2);
 f.requests[1].resolve({features:[point('or',[-122,44])]});await flush();assert.equal(updates.length,1,'The first source is usable without waiting for the other region');assert.equal(updates[0].features[0].properties.region,'oregon');
 f.requests[0].resolve({features:[point('co',[-106,39])]});const both=await collection;assert.equal(both.features.length,2);assert.equal(updates.at(-1).features.length,2);
 await r.collection('starter');assert.equal(f.requests.length,2,'Reusing a bundled source shares its resolved request');
 const forecasts=[],live=r.forecast(null,fc=>forecasts.push(fc));
 f.requests[2].resolve({day:'2026-12-14',fetched_at:'co-v1',features:[point('co-zone',[-106,39])]});await flush();assert.equal(forecasts.length,1,'A slow Oregon forecast cannot delay Colorado');assert.equal(forecasts[0].features[0].properties.forecast_day,'2026-12-14');
 f.requests[3].resolve({day:'2026-12-13',fetched_at:'or-v1',stale:true,features:[point('or-zone',[-122,44])]});await live;
 assert.equal(forecasts.at(-1).features.length,2);assert.equal(forecasts.at(-1).day,'2026-12-14','The date control reflects the latest feed while zones retain their own dates');const oregon=forecasts.at(-1).features.find(f=>f.properties.region==='oregon');assert.equal(oregon.properties.forecast_day,'2026-12-13');assert.equal(oregon.properties.forecast_stale,true,'Mixed source dates and freshness remain explicit per zone');
 const refreshed=[],retry=r.forecast(null,fc=>refreshed.push(fc));f.requests[4].reject(Error('offline'));await flush();assert.equal(refreshed[0].features.length,2,'One failed source does not erase the other state');assert.equal(refreshed[0].features.find(f=>f.properties.region==='colorado').properties.forecast_stale,true);f.requests[5].resolve({day:'2026-12-14',fetched_at:'or-v2',features:[point('or-zone',[-122,44])]});await retry;
 const historical=[],history=r.forecast('2026-12-01',fc=>historical.push(fc));f.requests[6].reject(Error('offline'));f.requests[7].resolve({day:'2026-12-01',features:[]});await history;assert.equal(historical.at(-1).features.length,0,'Live forecasts cannot masquerade as a missing historical day');
 console.log('Continuous state context, progressive bundles, source reuse, independent forecasts and source-date isolation passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
