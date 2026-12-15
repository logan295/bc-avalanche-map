/* Pure geometry/network functions. No AI-generated coordinates or guessed connections. */
const RouteEngine=(()=>{
  const rad=x=>x*Math.PI/180;
  function meters(a,b){const h=Math.sin(rad(b[1]-a[1])/2)**2+Math.cos(rad(a[1]))*Math.cos(rad(b[1]))*Math.sin(rad(b[0]-a[0])/2)**2;return 12742000*Math.asin(Math.min(1,Math.sqrt(h)));}
  function length(coords){let n=0;for(let i=1;i<coords.length;i++)n+=meters(coords[i-1],coords[i]);return n;}
  function graph(features,activity='hike'){
    const nodes=new Map();
    for(const f of features){const p=f.properties,g=f.geometry;if(g.type!=='LineString'||!Array.isArray(p.node_ids)||p.node_ids.length!==g.coordinates.length)continue;
      if(!['trail','tour','road'].includes(p.category)||['private','no'].includes(p.access))continue;
      if(activity==='offroad'){if(!['yes','designated','permissive'].includes(p.motorcar||p.motor_vehicle)||!['track','unclassified','service','road'].includes(p.highway))continue;}else if(p.foot==='no')continue;
      if(activity==='bike'&&(p.bicycle==='no'||p.highway==='steps'))continue;
      if(activity==='ski'&&p.ski==='no')continue;
      // Ski runs and lifts never become ascent shortcuts. Only shared OSM node IDs connect ways.
      g.coordinates.forEach((c,i)=>{const id=String(p.node_ids[i]);if(!nodes.has(id))nodes.set(id,{id,coord:c,edges:[]});});
      for(let i=1;i<g.coordinates.length;i++){const a=nodes.get(String(p.node_ids[i-1])),b=nodes.get(String(p.node_ids[i]));const d=meters(a.coord,b.coord);if(!d)continue;
        a.edges.push({to:b.id,d,feature:p.id});b.edges.push({to:a.id,d,feature:p.id});
      }
    }return nodes;
  }
  function nearest(nodes,coord){let best=null,distance=Infinity;for(const n of nodes.values()){const d=meters(n.coord,coord);if(d<distance){best=n;distance=d;}}return {node:best,distance};}
  class Heap{constructor(){this.a=[];}push(x){let i=this.a.push(x)-1;while(i){const p=(i-1)>>1;if(this.a[p][0]<=x[0])break;this.a[i]=this.a[p];i=p;}this.a[i]=x;}pop(){if(!this.a.length)return null;const root=this.a[0],last=this.a.pop();if(this.a.length){let i=0;while(i*2+1<this.a.length){let c=i*2+1;if(c+1<this.a.length&&this.a[c+1][0]<this.a[c][0])c++;if(this.a[c][0]>=last[0])break;this.a[i]=this.a[c];i=c;}this.a[i]=last;}return root;}}
  function route(features,start,end,activity='hike'){
    return routeOnGraph(graph(features,activity),start,end);
  }
  function routeOnGraph(nodes,start,end){
    const a=nearest(nodes,start),b=nearest(nodes,end);
    if(!a.node||!b.node)throw new Error('No usable mapped approach trails are loaded. Load public trail details in this area first.');
    if(a.distance>100||b.distance>100)throw new Error(`No mapped connection within 100 m of ${a.distance>100?'the start':'the destination'}. Select a mapped trail endpoint; missing links are not drawn.`);
    if(a.node.id===b.node.id)throw new Error('Start and destination resolve to the same trail node. Choose locations farther apart.');
    const distances=new Map([[a.node.id,0]]),previous=new Map(),heap=new Heap();heap.push([0,a.node.id]);
    while(heap.a.length){const [d,id]=heap.pop();if(d!==distances.get(id))continue;if(id===b.node.id)break;
      for(const edge of nodes.get(id).edges){const next=d+edge.d;if(next<(distances.get(edge.to)??Infinity)){distances.set(edge.to,next);previous.set(edge.to,{id,feature:edge.feature});heap.push([next,edge.to]);}}
    }
    if(!distances.has(b.node.id))throw new Error('These locations are not connected in the loaded public trail network. The planner does not bridge unmapped gaps.');
    const ids=[b.node.id],used=new Set();let id=b.node.id;while(id!==a.node.id){const prev=previous.get(id);used.add(prev.feature);id=prev.id;ids.push(id);}
    return {coordinates:ids.reverse().map(x=>nodes.get(x).coord),length_m:distances.get(b.node.id),start_gap_m:a.distance,end_gap_m:b.distance,feature_ids:[...used]};
  }
  function discover(features,center,{activity='hike',distanceMiles=4}={}){
    const valid=features.filter(f=>f.geometry.type==='LineString'&&f.properties.category==='trail'&&Array.isArray(f.properties.node_ids)&&f.properties.node_ids.length===f.geometry.coordinates.length&&!['private','no'].includes(f.properties.access)&&f.properties.foot!=='no'&&(activity!=='bike'||f.properties.bicycle!=='no'));
    const groups=new Map();for(const f of valid){const p=f.properties;if(!p.name||/^(Unnamed|Mapped |Trailhead$)/i.test(p.name)||['cycleway','steps'].includes(p.highway))continue;if(!groups.has(p.name))groups.set(p.name,[]);groups.get(p.name).push(f);}
    const access=features.filter(f=>f.geometry.type==='Point'&&['parking','trailhead'].includes(f.properties.category)&&!['private','no'].includes(f.properties.access));
    const candidates=[...groups].map(([name,ways])=>({name,ways,d:Math.min(...ways.map(f=>meters(center,f.geometry.coordinates[0]))),length:ways.reduce((n,f)=>n+length(f.geometry.coordinates),0)})).filter(x=>x.length>=500&&x.d<12000).sort((a,b)=>a.d-b.d).slice(0,18),out=[];
    for(const candidate of candidates){
      const nodes=graph(candidate.ways,activity);if(nodes.size<2)continue;
      function walk(start){const distances=new Map([[start,0]]),previous=new Map(),heap=new Heap();heap.push([0,start]);while(heap.a.length){const[d,id]=heap.pop();if(d!==distances.get(id))continue;for(const edge of nodes.get(id).edges){const next=d+edge.d;if(next<(distances.get(edge.to)??Infinity)){distances.set(edge.to,next);previous.set(edge.to,id);heap.push([next,edge.to]);}}}let far=start;for(const[id,d]of distances)if(d>distances.get(far))far=id;return{far,distances,previous};}
      const initial=walk(nodes.keys().next().value),first=initial.far,second=walk(first),last=second.far;if(second.distances.get(last)<500)continue;
      let ids=[last],cursor=last;while(cursor!==first){cursor=second.previous.get(cursor);ids.push(cursor);}ids.reverse();
      let startFeature=null,bestGap=Infinity,reverse=false;
      for(const f of access)for(const [i,id]of [[0,first],[1,last]]){const d=meters(f.geometry.coordinates,nodes.get(id).coord);if(d<bestGap&&d<=100){bestGap=d;startFeature=f;reverse=!!i;}}
      if(reverse)ids.reverse();
      if(!startFeature){const c=nodes.get(ids[0]).coord;startFeature={type:'Feature',geometry:{type:'Point',coordinates:c},properties:{...candidate.ways[0].properties,id:candidate.ways[0].properties.id+'-start',name:candidate.name+' · trail endpoint',category:'trail'}};bestGap=0;}
      let total=0,index=0,target=Math.max(500,Math.min(20,distanceMiles)*1609.344/2);
      while(index+1<ids.length){const d=meters(nodes.get(ids[index]).coord,nodes.get(ids[index+1]).coord);if(total+d>target&&total>500)break;total+=d;index++;}
      const endpoint=nodes.get(ids[index]).coord;if(meters(startFeature.geometry.coordinates,endpoint)<200)continue;
      try{const routed=route(features,startFeature.geometry.coordinates,endpoint,activity);if(routed.length_m<500)continue;
        const endFeature={type:'Feature',geometry:{type:'Point',coordinates:endpoint},properties:{...candidate.ways[0].properties,id:candidate.ways[0].properties.id+'-turnaround',name:candidate.name+' · turnaround',category:'trail'}};
        out.push({name:candidate.name,start:startFeature,turnaround:endFeature,length_m:routed.length_m*2,near_m:candidate.d,access_m:bestGap,parking_mapped:['parking','trailhead'].includes(startFeature.properties.category),source_url:candidate.ways[0].properties.source_url});
      }catch(_){}
    }
    return out.sort((a,b)=>(a.parking_mapped?0:2500)+a.near_m+Math.abs(a.length_m-distanceMiles*1609.344)*.15-((b.parking_mapped?0:2500)+b.near_m+Math.abs(b.length_m-distanceMiles*1609.344)*.15)).slice(0,3);
  }
  function inRing(point,ring){let inside=false;const [x,y]=point;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [xi,yi]=ring[i],[xj,yj]=ring[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;}return inside;}
  function inPolygon(p,rings){return inRing(p,rings[0])&&!rings.slice(1).some(r=>inRing(p,r));}
  function inFeature(p,f){return(f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates).some(r=>inPolygon(p,r));}
  function intersectionT(a,b,c,d){const rx=b[0]-a[0],ry=b[1]-a[1],sx=d[0]-c[0],sy=d[1]-c[1],cross=rx*sy-ry*sx;if(Math.abs(cross)<1e-14)return null;const qx=c[0]-a[0],qy=c[1]-a[1],t=(qx*sy-qy*sx)/cross,u=(qx*ry-qy*rx)/cross;return t>0&&t<1&&u>=0&&u<=1?t:null;}
  function hazards(coords,fc){
    const segments=[],summary=new Map();let unknown=0;
    for(let i=1;i<coords.length;i++){
      const a=coords[i-1],b=coords[i],ts=[0,1];
      for(const f of fc?.features||[]){const polys=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;for(const rings of polys)for(const ring of rings)for(let j=1;j<ring.length;j++){const t=intersectionT(a,b,ring[j-1],ring[j]);if(t!==null)ts.push(t);}}
      ts.sort((x,y)=>x-y);const lerp=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
      for(let j=1;j<ts.length;j++){if(ts[j]-ts[j-1]<1e-10)continue;const mid=lerp((ts[j]+ts[j-1])/2),hits=(fc?.features||[]).filter(f=>inFeature(mid,f));const line=[lerp(ts[j-1]),lerp(ts[j])],d=meters(...line);if(!hits.length)unknown+=d;
        let level=-1;for(const f of hits){const p=f.properties;level=Math.max(level,+p.danger_level);const key=String(p.id??p.zone_id??p.name);const prev=summary.get(key)||{...p,length_m:0};prev.length_m+=d;summary.set(key,prev);}
        segments.push({type:'Feature',geometry:{type:'LineString',coordinates:line},properties:{danger_level:level}});
      }
    }return {type:'FeatureCollection',features:segments,zones:[...summary.values()],uncovered_m:unknown};
  }
  function sample(coords,step=80){const out=[coords[0]];for(let i=1;i<coords.length;i++){const a=coords[i-1],b=coords[i],n=Math.max(1,Math.ceil(meters(a,b)/step));for(let j=1;j<=n;j++)out.push([a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n]);}return out;}
  function sampleGrid(grid,x,y,size=256){
    x=Math.max(0,Math.min(size-1,x));y=Math.max(0,Math.min(size-1,y));const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(size-1,x0+1),y1=Math.min(size-1,y0+1),fx=x-x0,fy=y-y0;
    return grid[y0*size+x0]*(1-fx)*(1-fy)+grid[y0*size+x1]*fx*(1-fy)+grid[y1*size+x0]*(1-fx)*fy+grid[y1*size+x1]*fx*fy;
  }
  return {meters,length,graph,route,routeOnGraph,discover,inFeature,hazards,sample,sampleGrid};
})();
if(typeof module!=='undefined')module.exports=RouteEngine;
