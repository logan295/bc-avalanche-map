importScripts('/route-engine.js');
self.onmessage=({data:{id,features,stops,activity,sources=[],discovery}})=>{
  try{
    if(discovery){self.postMessage({id,options:RouteEngine.discover(features,discovery.center,discovery)});return;}
    if(!Array.isArray(stops)||stops.length<2||stops.length>66)throw new Error('Choose between 2 and 66 sourced stops.');
    const nodes=RouteEngine.graph(features,activity);self.postMessage({id,phase:'graph',nodes:nodes.size,total:stops.length-1});
    for(let i=1;i<stops.length;i++){
      try{const leg=RouteEngine.routeOnGraph(nodes,stops[i-1],stops[i],sources[i-1],sources[i]);self.postMessage({id,phase:'leg',index:i-1,total:stops.length-1,leg});}
      catch(error){self.postMessage({id,error:error.message,index:i-1});return;}
    }
    self.postMessage({id,phase:'complete'});
  }catch(error){self.postMessage({id,error:error.message});}
};
