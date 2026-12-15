const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),R=require('../static/route-engine.js');
const a=[-106,39],b=[-105.999,39],c=[-105.998,39],features=[{geometry:{type:'LineString',coordinates:[a,b,c]},properties:{id:'actual-source',category:'trail',node_ids:[1,2,3]}}];
(async()=>{
 let builds=0;const events=[],ctx={RouteEngine:{...R,graph:(...args)=>{builds++;return R.graph(...args)}},Promise,DOMException,setTimeout,clearTimeout};vm.createContext(ctx);vm.runInContext(fs.readFileSync('static/route-jobs.js','utf8')+'\nthis.jobs=RouteJobs',ctx);
 const legs=await ctx.jobs.run(features,[a,b,c,b,a],'backpack',(leg,index,total)=>events.push({leg,index,total}));assert.equal(builds,1);assert.equal(legs.length,4);assert.equal(events.length,4);assert.equal(events[0].total,4);assert.deepEqual(legs[0].coordinates,[a,b]);
 let partial;try{await ctx.jobs.run(features,[a,b,[-107,40]],'hike',()=>{});}catch(e){partial=e;}assert.equal(partial.verifiedLegs.length,1);assert.match(partial.message,/Leg 2/);
 const pending=ctx.jobs.run(features,[a,b,c],'hike');ctx.jobs.cancel();await assert.rejects(pending,e=>e.name==='AbortError');
 const many=Array.from({length:66},(_,i)=>i%2?a:b);const manyLegs=await ctx.jobs.run(features,many,'backpack');assert.equal(manyLegs.length,65);assert.equal(builds,4,'One graph per job including the 66-stop itinerary');
 // Actual worker protocol independently emits verified legs, not guessed connector points.
 let handler,posted=[];const worker={importScripts(){},RouteEngine:R,self:{set onmessage(fn){handler=fn},postMessage:m=>posted.push(m)}};vm.createContext(worker);vm.runInContext(fs.readFileSync('static/route-worker.js','utf8'),worker);handler({data:{id:7,features,stops:[a,b,c],activity:'backpack'}});assert.deepEqual(posted.map(x=>x.phase),['graph','leg','leg','complete']);assert.equal(posted[0].nodes,3);
 console.log('Route job graph reuse, leg streaming, partial failure and cancellation passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
