/* Screen-distance grouping of marker candidates. Source features and lines are untouched. */
const IconClusters={
 project([lng,lat],{center,range,heading=0,tilt=0,fov=35,width,height}){
  const a=heading*Math.PI/180,t=tilt*Math.PI/180,e=(lng-center.lng)*111320*Math.cos(center.lat*Math.PI/180),n=(lat-center.lat)*111320;
  const right=e*Math.cos(a)-n*Math.sin(a),forward=e*Math.sin(a)+n*Math.cos(a),up=range*Math.cos(t),away=forward+range*Math.sin(t),depth=away*Math.sin(t)+up*Math.cos(t);
  if(depth<=0)return null;const scale=height/(2*Math.tan(fov*Math.PI/360));
  return[width/2+right/depth*scale,height/2-(away*Math.cos(t)-up*Math.sin(t))/depth*scale];
 },
 group(items,camera,radius=42){
  if(camera.range<180)return items.map(item=>({key:String(item.id),members:[item],coord:item.coord}));
  const cells=new Map(),groups=[],sorted=[...items].sort((a,b)=>(b.priority||0)-(a.priority||0)||String(a.id).localeCompare(String(b.id)));
  for(const item of sorted){const point=this.project(item.coord,camera);if(!point){groups.push({key:String(item.id),members:[item],coord:item.coord});continue;}
   const x=Math.floor(point[0]/radius),y=Math.floor(point[1]/radius);let nearest=null,distance=radius*radius;
   for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const g of cells.get((x+dx)+','+(y+dy))||[]){const d=(g.point[0]-point[0])**2+(g.point[1]-point[1])**2;if(d<distance){distance=d;nearest=g;}}
   if(nearest)nearest.members.push(item);else{const g={point,members:[item]};groups.push(g);const key=x+','+y;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(g);}
  }
  for(const g of groups){const ids=g.members.map(m=>String(m.id)).sort();g.key=ids.join('|');g.coord=[...g.members[0].coord];}
  return groups;
 }
};
if(typeof module!=='undefined')module.exports=IconClusters;
