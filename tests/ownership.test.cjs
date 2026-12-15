const assert=require('node:assert/strict');const {OwnershipLoader}=require('../static/ownership.js');const {prepareOwnership,ownershipClipLines}=require('../static/ownership-worker.js');const clip=require('../static/vendor/polygon-clipping-0.15.7.min.js');
const polygon=(outer,holes=[])=>({type:'Feature',id:1,properties:{ADMIN_AGENCY_CODE:'BLM'},geometry:{type:'Polygon',coordinates:[outer,...holes]}});
const outer=[[-10,-10],[10,-10],[10,10],[-10,10],[-10,-10]],hole=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5],[-.5,-.5]];
const prepared=prepareOwnership([polygon(outer,[hole])],[-1,-1,1,1],clip.intersection);
assert.equal(prepared.features[0].geometry.coordinates[0].length,2,'Clipping preserves interior holes');
assert.equal(prepared.features[0].properties._boundaryPaths.length,1,'Viewport rectangle edges are never drawn as ownership boundaries');
assert.deepEqual(ownershipClipLines([[[-2,0],[2,0]]],[-1,-1,1,1]),[[[-1,0],[1,0]]]);
(async()=>{
 const originalFetch=globalThis.fetch;globalThis.fetch=function(){assert.equal(this,globalThis,'Default fetch must retain the browser global receiver');return Promise.resolve({ok:true,json:async()=>({features:[]})});};
 try{const native=new OwnershipLoader({base:'/api/ownership',prepare:async features=>({features}),onData:()=>{},onStatus:()=>{}});await native.refresh({zoom:12,bounds:[-1,-1,1,1],shadeOn:true});assert.equal(native.metrics.lastError,undefined);}finally{globalThis.fetch=originalFetch;}
 const calls=[],updates=[],statuses=[];let inFlight=0,max=0;
 const loader=new OwnershipLoader({base:'https://test.invalid',fetcher:async(url,{signal})=>{calls.push(url);max=Math.max(max,++inFlight);await new Promise(r=>setTimeout(r,2));inFlight--;if(signal.aborted)throw new DOMException('Cancelled','AbortError');return{ok:true,json:async()=>({features:[polygon(outer),polygon(outer)]})};},prepare:async(f,b)=>prepareOwnership(f,b,clip.intersection),onData:(...args)=>updates.push(args),onStatus:s=>statuses.push(s)});
 const input={zoom:12,bounds:[-1,-1,1,1],publicOn:true,privateOn:true,shadeOn:true};await loader.refresh(input);
 assert.equal(calls.length,9,'BLM fill shares layer7 fetch with public boundary');assert.ok(max<=2,'At most2 network requests');assert.equal(updates.find(u=>u[0]==='blmShade')[1].features.length,1,'Source record IDs deduplicated');
 await loader.refresh({...input,bounds:[-.9,-.9,.9,.9]});assert.equal(calls.length,9,'An unchanged/padded view makes no requests');
 await loader.refresh({...input,shadeOn:false});assert.equal(calls.length,9,'Toggle uses cache');
 await loader.refresh({...input,publicOn:false,privateOn:false,shadeOn:true});assert.equal(calls.length,9,'Independent shade uses cached layer7');
 loader.schedule({...input,publicOn:false,privateOn:false,shadeOn:false},true);assert.equal(loader.controller.signal.aborted,true,'Disabling all cancels pending work');
 console.log('Ownership hole preservation, true boundary clipping, dedup, cache, concurrency and toggles passed.',JSON.stringify({coldRequests:9,warmRequests:0,maxConcurrent:max}));
})().catch(e=>{console.error(e);process.exitCode=1;});
