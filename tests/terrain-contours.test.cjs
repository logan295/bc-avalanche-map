const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const TerrainContours=require('../static/terrain-contours.js');
const context={self:{},importScripts(){},Uint8Array,Uint8ClampedArray,Math};vm.createContext(context);vm.runInContext(fs.readFileSync('static/slope-worker.js','utf8'),context);
const N=256,z=13,lat=39,res=40075016.686*Math.cos(lat*Math.PI/180)/(N*2**z);
const flat=new Float32Array(N*N).fill(3000);
assert.equal(vm.runInContext('shadeSlopeAngleTile',context)(flat,z,lat)[0],255);
const plane=Float32Array.from({length:N*N},(_,i)=>3000+(i%N)*res*Math.tan(32*Math.PI/180));
const rgba=vm.runInContext('shadeSlopeAngleTile',context)(plane,z,lat);
for(const i of [0,400,16383,65535])assert.deepEqual([...rgba.slice(i*4,i*4+4)],[204,85,0,255]);
function pixels(rows){const n=rows.length,rgba=new Uint8ClampedArray(n*n*4);rows.flatMap(r=>[...r]).forEach((v,i)=>{if(v!=='0'){rgba[i*4]=v==='1'?255:0;rgba[i*4+2]=v==='2'?255:0;rgba[i*4+3]=255;}});return TerrainContours.fromPixels(rgba,n,0,0,0);}
assert.equal(pixels(['11','11']).length,1);
assert.equal(pixels(['10','01']).length,2,'diagonal cells stay separate');
const donut=pixels(['111','101','111']);assert.equal(donut.length,1);assert.equal(donut[0].rings.length,2,'holes remain holes');
assert.equal(pixels(['12','21']).length,4,'categories remain separate');
assert.equal(TerrainContours.fromPixels(rgba,256,z,1700,3100).length,1,'uniform plane becomes one polygon');
const inside=(p,ring)=>{let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;};
let seed=17;for(let test=0;test<60;test++){const n=8,rows=Array.from({length:n},()=>Array.from({length:n},()=>{seed=(seed*1664525+1013904223)>>>0;return String(seed%3);}).join('')),polys=pixels(rows);
for(let y=0;y<n;y++)for(let x=0;x<n;x++){const p=[(x+.5)/n*360-180,Math.atan(Math.sinh(Math.PI*(1-2*(y+.5)/n)))*180/Math.PI];const matches=polys.filter(poly=>inside(p,poly.rings[0])&&!poly.rings.slice(1).some(r=>inside(p,r)));assert.equal(matches.length,rows[y][x]==='0'?0:1);if(matches.length)assert.equal(matches[0].color,rows[y][x]==='1'?'#ff0000':'#0000ff');}}
const block=new Uint8ClampedArray([255,255,255,255,65,105,225,255,144,238,144,255,255,255,255,255]);assert.deepEqual([...TerrainContours.reduce(block,2,'angle')],[65,105,225,255]);
console.log('Terrain math, category boundaries, holes and randomized pixel coverage passed.');
