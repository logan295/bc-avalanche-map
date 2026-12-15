importScripts('/public-layer-plan.js');
const datasets=new Map();
self.onmessage=({data})=>{try{
  const input=data.input;
  if(input.dataset){if(input.features){datasets.delete(input.dataset);datasets.set(input.dataset,input.features);while(datasets.size>8)datasets.delete(datasets.keys().next().value);}input.features=datasets.get(input.dataset);if(!input.features)throw Error('Display source expired.');}
  const plan=PublicLayerPlan.prepare(input,(done,total)=>self.postMessage({id:data.id,phase:'preparing',done,total}));self.postMessage({id:data.id,plan});
}catch(error){self.postMessage({id:data.id,error:error.message});}};
