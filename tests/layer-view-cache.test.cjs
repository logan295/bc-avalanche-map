const assert=require('node:assert/strict'),Cache=require('../static/layer-view-cache.js');
(async()=>{
 const cache=new Cache({maxEntries:2,maxBytes:10000}),box=[-122,44,-121,45],cover=Cache.cover(box);
 assert(Cache.contains(cover,box));assert(cover[2]-cover[0]<=8&&cover[3]-cover[1]<=6);
 await cache.put('trails',cover,'fine',{features:[{id:1}]});assert.deepEqual(await cache.find('trails',[-121.9,44.1,-121.1,44.9],'fine'),{features:[{id:1}]});assert.equal(await cache.find('trails',box,'coarse'),null,'A different source resolution must not masquerade as detail');assert.equal(await cache.find('parcels',box,'fine'),null);
 await cache.put('roads',cover,'fine',{});await cache.put('contours',cover,'coarse',{});assert.equal(cache.entries.size,2,'Memory and persistent cache are bounded');
 cache.ttl=-1;assert.equal(await cache.find('contours',box,'coarse'),null,'Expired source data is refreshed');
 console.log('Padded coverage, containing-view reuse, layer/LOD isolation, expiration and bounded cache passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
