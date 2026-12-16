/* Source overlays are drawn directly on Google terrain; camera movement never changes renderer. */
class GoogleLayerManager {
 constructor({scene,map,getSlopeTile,showSnotelDetail,showWeatherDetail,selectPeak,esc}){
  Object.assign(this,{scene,map,getSlopeTile,showSnotelDetail,showWeatherDetail,selectPeak,esc,revision:0,serial:0,cache:new Map(),visibleTiles:new Set()});
  this.$=id=>document.getElementById(id);
  this.scene.setIconsVisible(this.$('iconsOn')?.checked!==false);
  document.addEventListener('change',e=>{if(e.target.id==='iconsOn')this.scene.setIconsVisible(e.target.checked);});
  map.on('sourcechange',({id})=>{if(['publicLand','privateLand','blmShade','snotel','wx','peaks'].includes(id))this.renderSource(id);});
  document.addEventListener('change',e=>{if(['publicLandOn','privateLandOn','blmShadeOn','snotelOn','wxOn','peaksOn'].includes(e.target.id))this.renderSource(e.target.id.replace('On',''));if(['slopeOn','slopeAngleOn','forecastOn'].includes(e.target.id))this.refreshTerrain();});
  document.addEventListener('analysis-layers-changed',()=>{this.revision++;this.refreshTerrain();});
  document.addEventListener('forecast-updated',()=>{this.revision++;this.refreshTerrain();});
  document.addEventListener('input',e=>{const kind=e.target.id==='slopeOp'?'danger':e.target.id==='slopeAngleOp'?'angle':null;if(kind)for(const key of this.visibleTiles)if(key.startsWith(kind))scene.setOverlayOpacity('terrain-'+key,+e.target.value);});
  document.addEventListener('renderer-changed',()=>this.refresh());
  this.$('blmShadeColor').addEventListener('input',()=>this.renderSource('blmShade'));
  this.$('blmShadeOpacity').addEventListener('input',()=>this.scene.setOverlayOpacity('blmShade',+this.$('blmShadeOpacity').value));

  this.$('googleQuality').addEventListener('change',()=>this.refreshTerrain());
  this.$('toggleHazards').addEventListener('click',()=>this.refreshTerrain());
  for(const id of ['publicLand','privateLand','blmShade','snotel','wx','peaks'])this.renderSource(id);
 }
 refresh(){this.renderSource('peaks');this.refreshTerrain();}
 renderSource(id){
  const fc=this.map.getSource(id)?.data;if(!fc)return;
  if(!this.$(id+'On')?.checked){this.scene.clearOverlay(id);if(id==='peaks')this.peakData=null;return;}
  const features=fc.features||[];
  if(id==='publicLand'||id==='privateLand'||id==='blmShade'){
   const fill=id==='blmShade',color=fill?this.$('blmShadeColor').value:id==='publicLand'?'#17723e':'#c7334b',items=[];
   for(const f of features){if(fill){const polygons=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.type==='MultiPolygon'?f.geometry.coordinates:[];polygons.forEach((rings,i)=>items.push({key:f.id+'/'+i,rings,feature:f,color}));}else{const paths=f.properties?._boundaryPaths||[];paths.forEach((path,i)=>items.push({key:f.id+'/'+i,path,feature:f,color}));}}
   this.scene.setOwnershipOverlay(id,items,{fill,opacity:fill?+this.$('blmShadeOpacity').value:1,onClick:item=>{const p=item.feature.properties||{};this.$('detailBody').innerHTML='<div class="pill-label">BLM Surface Management Agency</div><h2>'+this.esc(p.ADMIN_UNIT_NAME||p.ADMIN_AGENCY_CODE||(id==='privateLand'?'Private or unknown land':'Public land'))+'</h2><p>General ownership classification. Boundaries are generalized for this view and do not confirm public access.</p><a href="https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_LimitedScale/MapServer" target="_blank" rel="noopener">View BLM source ↗</a>';MapUI.open('detail');}}).then(stats=>{if(stats?.limited){const note=this.$('landNote');if(!note.textContent.includes('Display detail is limited'))note.textContent+=' Display detail is limited; zoom closer for the remaining boundaries.';}});return;
  }
  if(id==='snotel'){
   const color=depth=>depth>=60?'#7b1fa2':depth>=48?'#1a3c8c':depth>=36?'#1e88e5':depth>=24?'#00779c':depth>=12?'#536618':depth>=1?'#886128':'#354b56';
   this.scene.setOverlay(id,features.map(f=>({point:f.geometry.coordinates,color:color(+f.properties.depth_in),glyph:Math.round(f.properties.depth_in)+'″',title:f.properties.name+': '+f.properties.depth_in+' inches · '+f.properties.asof,feature:f})),{onClick:item=>this.showSnotelDetail(item.feature.properties)});return;
  }
  if(id==='wx'){this.scene.setOverlay(id,features.map(f=>({point:f.geometry.coordinates,color:'#ffffff',role:'weather',icon:'cloud-sun',title:f.properties.name,feature:f})),{onClick:item=>this.showWeatherDetail(item.feature.properties)});return;}
  if(id==='peaks'){
   if(this.peakData===fc)return;this.peakData=fc;
   const visible=features;
   this.scene.setOverlay(id,visible.map(f=>({point:f.geometry.coordinates,color:'#345780',role:'peak',icon:'mountain-snow',scale:.85,title:f.properties.name+(f.properties.ele_m?' · '+Math.round(f.properties.ele_m*3.28084)+' ft':''),feature:f})),{onClick:item=>{const f=item.feature;this.selectPeak({...f.properties,lon:f.geometry.coordinates[0],lat:f.geometry.coordinates[1]});}});
  }
 }
 async refreshTerrain(){
  clearTimeout(this.terrainIdle);
  const serial=++this.serial,active=[];if(this.$('slopeAngleOn').checked)active.push('angle');if((BCRegions.at?.(this.scene.center.lng,this.scene.center.lat)?.id||BCRegions.current.id)==='colorado'&&this.$('forecastOn').checked&&this.$('slopeOn').checked)active.push('danger');
  const zoom=this.map.getZoom();if(!active.length||zoom<7){if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.cancel('terrain');for(const k of this.visibleTiles)this.scene.clearOverlay('terrain-'+k);this.visibleTiles.clear();this.$('terrainStatus').textContent=active.length?'Zoom in to see terrain analysis.':'';return;}
  // Clear disabled analysis immediately, even mid-gesture or before the next draw.
  for(const key of this.visibleTiles){
    const [kind,,revision]=key.split('/');
    if(active.includes(kind)&&(kind!=='danger'||+revision===this.revision))continue;
    this.scene.clearOverlay('terrain-'+key);this.visibleTiles.delete(key);
  }
  if(performance.now()-(this.scene.lastCameraEvent||0)<320){if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.cancel('terrain');this.terrainIdle=setTimeout(()=>this.refreshTerrain(),340);return;}
  const b=this.map.getBounds(),[w,s,e,n]=(BCRegions.clip?BCRegions.clip([b.w,b.s,b.e,b.n]):BCRegions.current.bounds),west=Math.max(w,b.w),east=Math.min(e,b.e),south=Math.max(s,b.s),north=Math.min(n,b.n);
  if(west>=east||south>=north){if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.cancel('terrain');this.$('terrainStatus').textContent='Terrain analysis covers '+BCRegions.current.name+'.';for(const k of this.visibleTiles)this.scene.clearOverlay('terrain-'+k);this.visibleTiles.clear();return;}
  const tile=(z,lng,lat)=>[(lng+180)/360*2**z,(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*2**z];
  let z=Math.min(14,Math.max(6,Math.round(zoom))),x0,x1,y0,y1;
  do{const a=tile(z,west,north),c=tile(z,east,south);[x0,y0]=a.map(Math.floor);[x1,y1]=c.map(Math.floor);if((x1-x0+1)*(y1-y0+1)<=9||z===6)break;z--;}while(true);
  const wanted=new Set(),jobs=[];
  for(const kind of active)for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){const key=`${kind}/${this.$('googleQuality').value}/${kind==='danger'?this.revision:0}/${z}/${x}/${y}`;wanted.add(key);jobs.push({kind,x,y,key});}
  // Retain overlapping warm tiles during replacement, never old forecast revisions or distant tiles.
  const latFor=(y,level)=>Math.atan(Math.sinh(Math.PI*(1-2*y/2**level)))*180/Math.PI;
  for(const key of this.visibleTiles)if(!wanted.has(key)){const[kind,,revision,level,x,y]=key.split('/'),l=+level,tx=+x,ty=+y,tw=tx/2**l*360-180,te=(tx+1)/2**l*360-180,tn=latFor(ty,l),ts=latFor(ty+1,l);if(!active.includes(kind)||(kind==='danger'&&+revision!==this.revision)||te<west||tw>east||tn<south||ts>north){this.scene.clearOverlay('terrain-'+key);this.visibleTiles.delete(key);}}
  for(const key of [...this.visibleTiles])if(this.visibleTiles.size>54&&!wanted.has(key)){this.scene.clearOverlay('terrain-'+key);this.visibleTiles.delete(key);}
  const pending=jobs.filter(j=>!this.visibleTiles.has(j.key));
  const meters=40075016.686*Math.cos(this.scene.center.lat*Math.PI/180)/(256*2**z);
  const gridStatus=`Terrain grid ≈ ${Math.round(meters*(this.$('googleQuality').value==='PERFORMANCE'?2:1))} m · Mapzen / AWS. Regional forecast model; not measured slope danger.`;
  if(!pending.length){
    // Returning to a warm zoom can interrupt a replacement. Release the abandoned tiles.
    for(const key of this.visibleTiles)if(!wanted.has(key)){
      this.scene.clearOverlay('terrain-'+key);this.visibleTiles.delete(key);
    }
    if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.finish('terrain');
    this.$('terrainStatus').textContent=gridStatus;
    return;
  }
  this.$('terrainStatus').textContent='Loading terrain analysis…';
  let errors=0,completed=0;if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.set({id:'terrain',label:'Terrain shading',phase:'preparing',done:0,total:pending.length});
  // Two worker jobs at a time keep native map interactions responsive.
  for(let i=0;i<pending.length;i+=2){if(serial!==this.serial)return;await Promise.all(pending.slice(i,i+2).map(async job=>{
    try{const longitude=x=>x/2**z*360-180,latitude=y=>Math.atan(Math.sinh(Math.PI*(1-2*y/2**z)))*180/Math.PI,box=[longitude(job.x),latitude(job.y+1),longitude(job.x+1),latitude(job.y)],namespace='slope-angle-v2/'+this.$('googleQuality').value;let items=this.cache.get(job.key);if(!items&&job.kind==='angle'&&typeof LayerViews!=='undefined')items=await LayerViews.find(namespace,box,job.key);if(!items){items=await this.getSlopeTile(job.kind,z,job.x,job.y,this.$('googleQuality').value==='PERFORMANCE');if(job.kind==='angle'&&typeof LayerViews!=='undefined')void LayerViews.put(namespace,box,job.key,items);}if(!this.cache.has(job.key)){this.cache.set(job.key,items);if(this.cache.size>96)this.cache.delete(this.cache.keys().next().value);}
      if(serial!==this.serial)return;this.visibleTiles.add(job.key);await this.scene.setOverlay('terrain-'+job.key,items,{opacity:+this.$(job.kind==='angle'?'slopeAngleOp':'slopeOp').value,zIndex:job.kind==='angle'?2:3,yieldEvery:24});completed++;if(typeof LayerLoadProgress!=='undefined'&&serial===this.serial)LayerLoadProgress.set({id:'terrain',label:'Terrain shading',phase:'drawing',done:completed,total:pending.length});
    }catch(e){errors++;console.warn('Terrain analysis unavailable for a tile');}
  }));}
  if(serial===this.serial&&!errors)for(const key of this.visibleTiles)if(!wanted.has(key)){this.scene.clearOverlay('terrain-'+key);this.visibleTiles.delete(key);}
  if(serial===this.serial&&typeof LayerLoadProgress!=='undefined'){if(errors)LayerLoadProgress.set({id:'terrain',label:'Terrain shading',phase:'error',message:'Some terrain tiles could not load.'});else LayerLoadProgress.finish('terrain');}
  if(serial===this.serial)this.$('terrainStatus').textContent=errors?'Some terrain tiles could not load. Missing shading is not a safety signal.':gridStatus;
 }
}
