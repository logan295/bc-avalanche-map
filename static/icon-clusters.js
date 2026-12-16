/* Screen-distance grouping of marker candidates. Source features and lines are untouched. */
const IconClusters={
 // Prepare the camera transform once for a whole frame of marker candidates.
 projector({center,range,heading=0,tilt=0,fov=35,width,height}){
  const a=heading*Math.PI/180,t=tilt*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
  const horizontal=111320*Math.cos(center.lat*Math.PI/180),scale=height/(2*Math.tan(fov*Math.PI/360));
  const slope=Math.sin(t),foreshorten=Math.cos(t);
  return ([lng,lat])=>{
   const e=(lng-center.lng)*horizontal,n=(lat-center.lat)*111320;
   const right=e*cos-n*sin,forward=e*sin+n*cos,depth=range+forward*slope;
   if(depth<=0)return null;
   return [width/2+right/depth*scale,height/2-forward*foreshorten/depth*scale];
  };
 },
 project(coord,camera){return this.projector(camera)(coord);},
 summary(members,styles){
  const counts=new Map();
  for(const item of members){
   const role=item.role||'place';
   counts.set(role,(counts.get(role)||0)+1);
  }
  const ranked=[...counts].sort(([a,x],[b,y])=>y-x||a.localeCompare(b));
  return {role:ranked[0][0],label:ranked.map(([id,n])=>n+' '+(styles[id]?.label||id)).join(', ')};
 },
 symbol(role,count,art){
  const digits=String(count).length,w=digits*7+10;
  const icon=art[role]||art.place;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+(21+w)+'" height="26" viewBox="0 0 '+(21+w)+' 26" style="display:block;stroke:none;shape-rendering:geometricPrecision">'+
    icon.replace(/<title>.*?<\/title>/,'')+
    '<rect x="20" y="7" width="'+w+'" height="18" rx="9" fill="#111426" stroke="white" stroke-width="2"/>'+
    '<text x="'+(20+w/2)+'" y="20" font-family="Arial,sans-serif" font-size="11" font-weight="bold" text-anchor="middle" style="stroke:none!important;fill:white!important">'+count+'</text></svg>';
 },
 // More separation at altitude, where the same area can contain hundreds of lines.
 spacing({range,tilt,width}){
  const zoom=Math.max(0,Math.log2(Math.max(1,range)/900));
  return Math.round(Math.min(114,48+zoom*9)+(width<=700?5:0)+Math.max(0,(tilt||0)-30)*.38);
 },
 obscured(rect,panels,width,height){
  // Hide an entire badge if it would be sliced by an edge or an app control.
  const {left,top,right,bottom}=rect;
  return left<1||top<1||right>width-1||bottom>height-1||
    panels.some(p=>right>p.left-2&&left<p.right+2&&bottom>p.top-2&&top<p.bottom+2);
 },
 group(items,camera,radius=42){
  if(camera.range<180)return items.map(item=>({key:String(item.id),members:[item],coord:item.coord}));
  const project=this.projector(camera),cells=new Map(),groups=[],sorted=[...items].sort((a,b)=>(b.priority||0)-(a.priority||0)||String(a.id).localeCompare(String(b.id)));
  for(const item of sorted){const point=item.pixel||project(item.coord);if(!point){groups.push({key:String(item.id),members:[item],coord:item.coord});continue;}
   const x=Math.floor(point[0]/radius),y=Math.floor(point[1]/radius);let nearest=null,distance=radius*radius;
   for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const g of cells.get((x+dx)+','+(y+dy))||[]){const d=(g.point[0]-point[0])**2+(g.point[1]-point[1])**2;if(d<distance){distance=d;nearest=g;}}
   if(nearest)nearest.members.push(item);else{const g={point,members:[item]};groups.push(g);const key=x+','+y;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(g);}
  }
  for(const g of groups){const ids=g.members.map(m=>String(m.id)).sort();g.key=ids.join('|');g.coord=[...g.members[0].coord];}
  return groups;
 }
};
if(typeof module!=='undefined')module.exports=IconClusters;
