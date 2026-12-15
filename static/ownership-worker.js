/* Keep polygon work off the camera thread. Source linework and fill clipping are separate. */
if(typeof importScripts==='function')importScripts('/vendor/polygon-clipping-0.15.7.min.js');
function ownershipClipLines(rings,box){
 const out=[],[w,s,e,n]=box;
 for(const ring of rings){let line=[];for(let i=1;i<ring.length;i++){
  const a=ring[i-1],b=ring[i],dx=b[0]-a[0],dy=b[1]-a[1];let lo=0,hi=1,valid=true;
  for(const[p,q]of[[-dx,a[0]-w],[dx,e-a[0]],[-dy,a[1]-s],[dy,n-a[1]]]){if(!p){if(q<0)valid=false;}else{const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);}}valid=valid&&lo<=hi;
  if(valid){const p=[a[0]+lo*dx,a[1]+lo*dy],q=[a[0]+hi*dx,a[1]+hi*dy];if(line.length&&Math.abs(line.at(-1)[0]-p[0])<1e-9&&Math.abs(line.at(-1)[1]-p[1])<1e-9)line.push(q);else{if(line.length>1)out.push(line);line=[p,q];}}
  else{if(line.length>1)out.push(line);line=[];}
 }if(line.length>1)out.push(line);}return out;
}
function prepareOwnership(features,bounds,clip){
 const[w,s,e,n]=bounds,box=[[[w,s],[e,s],[e,n],[w,n],[w,s]]],out=[],stats={inputVertices:0,outputVertices:0,skipped:0};
 for(const f of features){const polys=f.geometry?.type==='Polygon'?[f.geometry.coordinates]:f.geometry?.type==='MultiPolygon'?f.geometry.coordinates:[];if(!polys.length)continue;
  stats.inputVertices+=polys.reduce((n,p)=>n+p.reduce((n,r)=>n+r.length,0),0);
  try{
   const visible=polys.filter(p=>{let pw=Infinity,pe=-Infinity,ps=Infinity,pn=-Infinity;for(const[x,y]of p[0]){pw=Math.min(pw,x);pe=Math.max(pe,x);ps=Math.min(ps,y);pn=Math.max(pn,y);}return pe>=w&&pw<=e&&pn>=s&&ps<=n;});
   if(!visible.length)continue;const geometry=clip(visible,box);if(!geometry.length)continue;
   const paths=visible.flatMap(r=>ownershipClipLines(r,bounds));stats.outputVertices+=geometry.reduce((n,p)=>n+p.reduce((n,r)=>n+r.length,0),0);
   out.push({...f,geometry:{type:'MultiPolygon',coordinates:geometry},properties:{...f.properties,_boundaryPaths:paths}});
  }catch(_){stats.skipped++;}
 }
 return{features:out,stats};
}
if(typeof self!=='undefined')self.onmessage=({data})=>{const start=performance.now();try{const result=prepareOwnership(data.features,data.bounds,polygonClipping.intersection);self.postMessage({id:data.id,...result,ms:performance.now()-start});}catch(error){self.postMessage({id:data.id,error:error.message});}};
if(typeof module!=='undefined')module.exports={prepareOwnership,ownershipClipLines};
