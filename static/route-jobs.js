/* One graph per itinerary, off the camera thread. Cancellation terminates obsolete work. */
const RouteJobs=(()=>{
  let active=null,serial=0;
  function cancel(){active?.cancel();active=null;}
  function run(features,stops,activity,onLeg,onProgress,sources=[],discovery=null){
    cancel();const id=++serial;
    return new Promise((resolve,reject)=>{
      let worker,settled=false;const legs=[];
      function finish(error){if(settled)return;settled=true;worker?.terminate();if(active?.id===id)active=null;error?reject(error):resolve(legs);}
      active={id,cancel:()=>finish(new DOMException('Route cancelled','AbortError'))};
      const receive=data=>{if(settled||data.id!==id)return;if(data.options){legs.push(...data.options);finish();return;}if(data.error){const e=new Error('Leg '+(data.index+1)+': '+data.error);e.verifiedLegs=legs;finish(e);return;}if(data.phase==='leg'){legs.push(data.leg);try{onLeg?.(data.leg,data.index,data.total);}catch(error){finish(error);return;}}onProgress?.(data);if(data.phase==='complete')finish();};
      try{worker=new Worker('/route-worker.js');worker.onmessage=({data})=>receive(data);worker.onerror=()=>finish(new Error('Route processing failed. Retry this plan.'));worker.postMessage({id,features,stops,activity,sources,discovery});}
      catch(_){ // Older browsers still yield between legs and share a single graph.
        if(discovery){setTimeout(()=>{if(settled)return;try{receive({id,options:RouteEngine.discover(features,discovery.center,discovery)});}catch(e){finish(e);}},0);return;}
        let nodes;try{nodes=RouteEngine.graph(features,activity);}catch(e){finish(e);return;}
        let i=1;const next=()=>{if(settled)return;try{const leg=RouteEngine.routeOnGraph(nodes,stops[i-1],stops[i],sources[i-1],sources[i]);receive({id,phase:'leg',leg,index:i-1,total:stops.length-1});i++;i<stops.length?setTimeout(next,0):receive({id,phase:'complete'});}catch(e){receive({id,error:e.message,index:i-1});}};setTimeout(next,0);
      }
    });
  }
  return {run,cancel,discover:(features,center,options)=>run(features,[],options.activity,null,null,[],{...options,center})};
})();
