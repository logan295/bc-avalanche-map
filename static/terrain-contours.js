/* Exact categorical raster boundaries, including holes. Runs inside the terrain worker. */
const TerrainContours={
 // Performance mode displays the highest category in each 2×2 block. The source remains unchanged.
 reduce(rgba,n,kind){
  const colors=kind==='angle'?['#ffffff','#90ee90','#fff59d','#cc5500','#ff0000','#800080','#4169e1']:['#50b848','#fff200','#f7941e','#ed1c24','#231f20'];
  const ranks=new Map(colors.map((c,i)=>[parseInt(c.slice(1),16),i]));const out=new Uint8ClampedArray(n*n);
  for(let y=0;y<n;y+=2)for(let x=0;x<n;x+=2){let best=-1,selected=-1;for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){const p=((y+dy)*n+x+dx)*4,key=rgba[p]*65536+rgba[p+1]*256+rgba[p+2],rank=ranks.get(key)??-1;if(rgba[p+3]&&rank>best){best=rank;selected=p;}}if(selected>=0)out.set(rgba.slice(selected,selected+4),((y/2)*(n/2)+x/2)*4);}
  return out;
 },
 fromPixels(rgba,n,z,tx,ty){
  const stride=n+1,colors=new Map(),value=(x,y)=>{if(x<0||y<0||x>=n||y>=n)return -1;const i=(y*n+x)*4;return rgba[i+3]?rgba[i]*65536+rgba[i+1]*256+rgba[i+2]:-1;};
  function edge(color,a,b){let graph=colors.get(color);if(!graph)colors.set(color,graph=new Map());let targets=graph.get(a);if(!targets)graph.set(a,targets=new Set());targets.add(b);}
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){const c=value(x,y);if(c<0)continue;const p=y*stride+x;
   if(value(x,y-1)!==c)edge(c,p,p+1);if(value(x+1,y)!==c)edge(c,p+1,p+1+stride);
   if(value(x,y+1)!==c)edge(c,p+1+stride,p+stride);if(value(x-1,y)!==c)edge(c,p+stride,p);
  }
  const direction=(a,b)=>b===a+1?0:b===a+stride?1:b===a-1?2:3;
  const area=ring=>ring.reduce((s,p,i)=>{const q=ring[(i+1)%ring.length];return s+p[0]*q[1]-q[0]*p[1];},0)/2;
  const inside=(p,ring)=>{let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;};
  const convert=ring=>ring.map(([x,y])=>{const size=2**z;return [(tx+x/n)/size*360-180,Math.atan(Math.sinh(Math.PI*(1-2*(ty+y/n)/size)))*180/Math.PI];});
  const output=[];
  for(const [color,graph]of colors){const rings=[];
   while(graph.size){const first=graph.keys().next().value;let a=first,b=graph.get(a).values().next().value;const points=[];
    do{points.push([a%stride,Math.floor(a/stride)]);const nexts=graph.get(a);nexts.delete(b);if(!nexts.size)graph.delete(a);const dir=direction(a,b);a=b;if(a===first)break;
     const candidates=graph.get(a);if(!candidates)throw new Error('Open terrain contour');
     const rank=[1,0,3,2];b=[...candidates].sort((u,v)=>rank[(direction(a,u)-dir+4)%4]-rank[(direction(a,v)-dir+4)%4])[0];
    }while(points.length<=n*n*4);
    const simple=points.filter((p,i)=>{const prev=points[(i+points.length-1)%points.length],next=points[(i+1)%points.length];return (p[0]-prev[0])*(next[1]-p[1])!==(p[1]-prev[1])*(next[0]-p[0]);});
    if(simple.length>=3)rings.push({points:simple,area:area(simple)});
   }
   const outers=rings.filter(r=>r.area>0).map(r=>({...r,holes:[]}));
   for(const h of rings.filter(r=>r.area<0)){const outer=outers.filter(r=>inside(h.points[0],r.points)).sort((a,b)=>a.area-b.area)[0];if(outer)outer.holes.push(h.points);else throw new Error('Uncontained terrain hole');}
   for(const outer of outers)output.push({color:'#'+color.toString(16).padStart(6,'0'),rings:[convert(outer.points),...outer.holes.map(convert)]});
  }
  return output;
 }
};
if(typeof module!=='undefined')module.exports=TerrainContours;
