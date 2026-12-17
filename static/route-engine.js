/* Pure geometry/network functions. No AI-generated coordinates or guessed connections. */
const RouteEngine=(()=>{
  const rad=x=>x*Math.PI/180;
  function meters(a,b){const h=Math.sin(rad(b[1]-a[1])/2)**2+Math.cos(rad(a[1]))*Math.cos(rad(b[1]))*Math.sin(rad(b[0]-a[0])/2)**2;return 12742000*Math.asin(Math.min(1,Math.sqrt(h)));}
  function length(coords){let n=0;for(let i=1;i<coords.length;i++)n+=meters(coords[i-1],coords[i]);return n;}
  function eligible(p,activity){
    const denied=value=>value==='no'||value==='private';
    if(denied(p.access))return false;
    if(activity==='offroad')return ['yes','designated','permissive'].includes(p.motorcar||p.motor_vehicle)&&['track','unclassified','service','road'].includes(p.highway);
    if(activity==='bike')return !denied(p.bicycle)&&p.bicycle!=='dismount'&&p.highway!=='steps';
    if(denied(p.foot))return false;
    return activity!=='ski'||!denied(p.ski);
  }
  function graph(features,activity='hike'){
    const nodes=new Map();
    for(const {properties:p,geometry:g} of features){
      if(g.type!=='LineString'||!Array.isArray(p.node_ids)||p.node_ids.length!==g.coordinates.length)continue;
      if(!['trail','tour','road'].includes(p.category)||!eligible(p,activity))continue;
      const direction=['bike','offroad'].includes(activity)?p.oneway:'';
      for(let i=0;i<g.coordinates.length;i++){
        const id=String(p.node_ids[i]);
        if(!nodes.has(id))nodes.set(id,{id,coord:g.coordinates[i],edges:[]});
        if(!i)continue;
        const a=nodes.get(String(p.node_ids[i-1])),b=nodes.get(id),d=meters(a.coord,b.coord);
        if(!d)continue;
        if(direction!=='-1')a.edges.push({to:b.id,d,feature:p.id});
        if(!['yes','true','1'].includes(direction))b.edges.push({to:a.id,d,feature:p.id});
      }
    }
    return nodes;
  }

  // Project onto a source segment in a local tangent plane. Never introduce a
  // junction at a visual crossing, even when two projections coincide.
  function project(a,b,p,scale=Math.cos(rad(p[1]))){
    const x=(b[0]-a[0])*scale,y=b[1]-a[1];
    const t=Math.max(0,Math.min(1,((p[0]-a[0])*scale*x+(p[1]-a[1])*y)/(x*x+y*y||1)));
    return t===0?a:t===1?b:[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];
  }
  function onLine(geometry,p){
    let best=null,distance=Infinity;
    for(const line of geometry.type==='LineString'?[geometry.coordinates]:geometry.coordinates){
      for(let i=1;i<line.length;i++){
        const coord=project(line[i-1],line[i],p),d=meters(coord,p);
        if(d<distance){best=coord;distance=d;}
      }
    }
    return best;
  }
  const snapCache=new WeakMap();
  function nearest(nodes,p,source){
    if(!snapCache.has(nodes))snapCache.set(nodes,new Map());
    const cache=snapCache.get(nodes),key=JSON.stringify([p[0],p[1],source]);
    if(cache.has(key))return cache.get(key);
    const scale=Math.cos(rad(p[1])),dx=.001/scale;
    let best={distance:Infinity};
    for(const a of nodes.values()){
      for(const edge of a.edges){
        if(source&&edge.feature!==source&&!String(edge.feature).startsWith(source+'/path-'))continue;
        const b=nodes.get(edge.to),u=a.coord,v=b.coord;
        if(p[1]<Math.min(u[1],v[1])-.001||p[1]>Math.max(u[1],v[1])+.001||
           p[0]<Math.min(u[0],v[0])-dx||p[0]>Math.max(u[0],v[0])+dx)continue;
        const coord=project(u,v,p,scale),distance=meters(p,coord);
        if(distance>=best.distance)continue;
        best={a,b,coord,distance,feature:edge.feature,node:coord===u?a:coord===v?b:null};
      }
    }
    cache.set(key,best);
    return best;
  }
  // Virtual stops exist only on this leg. The shared graph stays immutable.
  function connectors(snap,overlay){
    if(snap.node)return snap.node;
    const {a,b,coord,feature}=snap;
    const stop={id:Symbol(),coord,edges:[]};
    overlay.set(stop.id,stop);
    for(const [from,to] of [[a,b],[b,a]]){
      if(!from.edges.some(e=>e.to===to.id&&e.feature===feature))continue;
      if(!overlay.has(from.id))overlay.set(from.id,{...from,edges:[...from.edges]});
      overlay.get(from.id).edges.push({to:stop.id,d:meters(from.coord,coord),feature});
      stop.edges.push({to:to.id,d:meters(coord,to.coord),feature});
    }
    return stop;
  }
  class Heap{constructor(){this.a=[];}push(x){let i=this.a.push(x)-1;while(i){const p=(i-1)>>1;if(this.a[p][0]<=x[0])break;this.a[i]=this.a[p];i=p;}this.a[i]=x;}pop(){if(!this.a.length)return null;const root=this.a[0],last=this.a.pop();if(this.a.length){let i=0;while(i*2+1<this.a.length){let c=i*2+1;if(c+1<this.a.length&&this.a[c+1][0]<this.a[c][0])c++;if(this.a[c][0]>=last[0])break;this.a[i]=this.a[c];i=c;}this.a[i]=last;}return root;}}
  function route(features,start,end,activity='hike'){
    return routeOnGraph(graph(features,activity),start,end);
  }
  function routeOnGraph(nodes,start,end,startSource,endSource){
    if(!nodes.size)throw new Error('No usable mapped trails are loaded for this activity.');
    const a=nearest(nodes,start,startSource),b=nearest(nodes,end,endSource);
    if(a.distance>100||b.distance>100)throw new Error(`No eligible trail within 100 m of ${a.distance>100?'the start':'the destination'}. Move the point closer to a mapped trail.`);
    const overlay=new Map(),get=id=>overlay.get(id)||nodes.get(id);
    const from=connectors(a,overlay),to=connectors(b,overlay);
    if(from.id===to.id)throw new Error('Both stops snap to the same point. Choose locations farther apart.');
    if(!a.node&&!b.node&&a.feature===b.feature&&a.a===b.a&&a.b===b.b){
      const d=meters(a.coord,b.coord);
      if(d<.001)throw new Error('Both stops snap to the same point. Choose locations farther apart.');
      const onward=meters(a.a.coord,a.coord)<meters(a.a.coord,b.coord)?a.b:a.a;
      if(from.edges.some(e=>e.to===onward.id))from.edges.push({to:to.id,d,feature:a.feature});
    }
    const distances=new Map([[from.id,0]]),previous=new Map(),heap=new Heap();heap.push([0,from.id]);
    while(heap.a.length){
      const [d,id]=heap.pop();
      if(d!==distances.get(id))continue;
      if(id===to.id)break;
      for(const edge of get(id).edges){
        const next=d+edge.d;
        if(next>=(distances.get(edge.to)??Infinity))continue;
        distances.set(edge.to,next);previous.set(edge.to,{id,feature:edge.feature});heap.push([next,edge.to]);
      }
    }
    if(!distances.has(to.id))throw new Error('These stops are not connected on the loaded trail network. Check the activity and move a stop.');
    const coordinates=[to.coord],used=new Set();
    for(let id=to.id;id!==from.id;){
      const prev=previous.get(id);used.add(prev.feature);id=prev.id;coordinates.push(get(id).coord);
    }
    return {coordinates:coordinates.reverse(),length_m:distances.get(to.id),start_gap_m:a.distance,end_gap_m:b.distance,feature_ids:[...used].reverse()};
  }
  function discover(features,center,{activity='hike',distanceMiles=4,maximum=false}={}){
    const valid=features.filter(f=>f.geometry.type==='LineString'&&f.properties.category==='trail'&&Array.isArray(f.properties.node_ids)&&f.properties.node_ids.length===f.geometry.coordinates.length&&eligible(f.properties,activity)&&!(['bike','offroad'].includes(activity)&&['yes','1','true','-1'].includes(f.properties.oneway)));
    const groups=new Map();for(const f of valid){const p=f.properties;if(!p.name||/^(Unnamed|Mapped |Trailhead$)/i.test(p.name)||p.footway==='sidewalk'||/\b(avenue|road|highway|street|drive|boulevard)$/i.test(p.name)||['cycleway','steps'].includes(p.highway))continue;if(!groups.has(p.name))groups.set(p.name,[]);groups.get(p.name).push(f);}
    const access=features.filter(f=>f.geometry.type==='Point'&&['parking','trailhead'].includes(f.properties.category)&&!['private','no'].includes(f.properties.access));
    const candidates=[...groups].map(([name,ways])=>({name,ways,d:Math.min(...ways.map(f=>meters(center,f.geometry.coordinates[0]))),length:ways.reduce((n,f)=>n+length(f.geometry.coordinates),0)})).filter(x=>x.length>=500&&x.d<12000).sort((a,b)=>a.d-b.d).slice(0,18),out=[];
    for(const candidate of candidates){
      const nodes=graph(candidate.ways,activity);if(nodes.size<2)continue;
      function walk(start){const distances=new Map([[start,0]]),previous=new Map(),heap=new Heap();heap.push([0,start]);while(heap.a.length){const[d,id]=heap.pop();if(d!==distances.get(id))continue;for(const edge of nodes.get(id).edges){const next=d+edge.d;if(next<(distances.get(edge.to)??Infinity)){distances.set(edge.to,next);previous.set(edge.to,id);heap.push([next,edge.to]);}}}let far=start;for(const[id,d]of distances)if(d>distances.get(far))far=id;return{far,distances,previous};}
      // A trail name can span disconnected sections. Never bridge a missing link.
      const pending=new Set(nodes.keys());
      let first,second,last,best=Infinity;
      while(pending.size){
        const initial=walk(pending.values().next().value);
        for(const id of initial.distances.keys())pending.delete(id);
        const section=walk(initial.far),span=section.distances.get(section.far);
        if(span<500)continue;
        const near=Math.min(meters(center,nodes.get(initial.far).coord),meters(center,nodes.get(section.far).coord));
        const score=near+Math.max(0,distanceMiles*1609.344-2*span)*.55;
        if(near<=12000&&score<best){best=score;first=initial.far;second=section;last=section.far;}
      }
      if(!second)continue;
      let ids=[last],cursor=last;while(cursor!==first){cursor=second.previous.get(cursor);ids.push(cursor);}ids.reverse();
      let startFeature=null,bestGap=Infinity,reverse=false;
      for(const f of access)for(const [i,id]of [[0,first],[1,last]]){const d=meters(f.geometry.coordinates,nodes.get(id).coord);if(d<bestGap&&d<=100){bestGap=d;startFeature=f;reverse=!!i;}}
      if(reverse||(!startFeature&&meters(center,nodes.get(last).coord)<meters(center,nodes.get(first).coord)))ids.reverse();
      if(!startFeature){const c=nodes.get(ids[0]).coord;startFeature={type:'Feature',geometry:{type:'Point',coordinates:c},properties:{...candidate.ways[0].properties,id:candidate.ways[0].properties.id+'-start',name:candidate.name+' · trail endpoint',category:'trail'}};bestGap=0;}
      let total=0,index=0,target=Math.max(500,Math.min(20,distanceMiles)*1609.344/2);
      while(index+1<ids.length){const d=meters(nodes.get(ids[index]).coord,nodes.get(ids[index+1]).coord);if(total+d>target&&(maximum||total>=500&&target-total<total+d-target))break;total+=d;index++;}
      const endpoint=nodes.get(ids[index]).coord;if(meters(startFeature.geometry.coordinates,endpoint)<200)continue;
      try{
        const routed=routeOnGraph(nodes,startFeature.geometry.coordinates,endpoint);
        if(routed.length_m<500||maximum&&2*routed.length_m>distanceMiles*1609.344)continue;
        const back={...routed,coordinates:[...routed.coordinates].reverse(),feature_ids:[...routed.feature_ids].reverse(),start_gap_m:routed.end_gap_m,end_gap_m:routed.start_gap_m};
        const endFeature={type:'Feature',geometry:{type:'Point',coordinates:endpoint},properties:{...candidate.ways[0].properties,id:candidate.ways[0].properties.id+'-turnaround',name:candidate.name+' · turnaround',category:'trail'}};
        out.push({pieces:[routed,back],name:candidate.name,start:startFeature,turnaround:endFeature,length_m:routed.length_m*2,near_m:meters(center,startFeature.geometry.coordinates),snapshot:candidate.ways[0].properties.snapshot,access_m:routed.start_gap_m,parking_mapped:['parking','trailhead'].includes(startFeature.properties.category),source_url:candidate.ways[0].properties.source_url});
      }catch(_){}
    }
    return out.sort((a,b)=>(a.parking_mapped?0:2500)+a.near_m+Math.abs(a.length_m-distanceMiles*1609.344)*.55-((b.parking_mapped?0:2500)+b.near_m+Math.abs(b.length_m-distanceMiles*1609.344)*.55)).slice(0,3);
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
  function sample(coords,step=80){
    if(!coords.length)return [];
    if(!Number.isFinite(step)||step<=0)throw new Error('Choose a positive sampling interval.');
    const out=[coords[0]];let carry=0;
    for(let i=1;i<coords.length;i++){
      const a=coords[i-1],b=coords[i],d=meters(a,b);
      if(!d)continue;
      for(let at=step-carry;at<=d;at+=step)out.push([a[0]+(b[0]-a[0])*at/d,a[1]+(b[1]-a[1])*at/d]);
      carry=(carry+d)%step;
    }
    if(carry>0)out.push(coords[coords.length-1]);
    return out;
  }
  function sampleGrid(grid,x,y,size=256){
    x=Math.max(0,Math.min(size-1,x));y=Math.max(0,Math.min(size-1,y));const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(size-1,x0+1),y1=Math.min(size-1,y0+1),fx=x-x0,fy=y-y0;
    return grid[y0*size+x0]*(1-fx)*(1-fy)+grid[y0*size+x1]*fx*(1-fy)+grid[y1*size+x0]*(1-fx)*fy+grid[y1*size+x1]*fx*fy;
  }
  return {meters,length,eligible,onLine,graph,route,routeOnGraph,discover,inFeature,hazards,sample,sampleGrid};
})();
if(typeof module!=='undefined')module.exports=RouteEngine;
