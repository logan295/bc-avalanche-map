function initLayerControls({map,getScene}){
 const $=id=>document.getElementById(id);let on=true;
 try{on=localStorage.getItem('bc-danger-colors')!=='off';}catch(_){}
 // Read preferences before the SDK starts. A toggle during startup must win over an old value.
 for(const id of ['public-trails','public-roads','public-mvum','public-blm','public-contours','cpwOn','cpwWinterOnly','countyZoningOn','countyTaxlotsOn','peaksOn','slopeOn']){
   const input=$(id),key=id.startsWith('public-')?'bc-'+id:'bc-local-'+id;
   try{const saved=localStorage.getItem(key);if(saved!==null)input.checked=saved==='on';}catch(_){}
   input.addEventListener('change',()=>{try{localStorage.setItem(key,input.checked?'on':'off');}catch(_){}});
 }
 // Use the same artwork here as on the map and in search results.
 const symbols={waterfallsOn:'waterfall',swimOn:'swimming',hotSpringsOn:'hotSpring',runsOn:'ski',toursOn:'backcountry',liftsOn:'lift',trailsOn:'hiking',bikeTrailsOn:'bike',
  tracksOn:'tracks',dispersedOn:'dispersed',nuclearOn:'nuclear',flightHistoryOn:'flightHistory',investigationOn:'investigation',campOn:'backpacking',climbOn:'climb',parkingOn:'parking',trailheadsOn:'trailhead',
  surfOn:'surf',destinationsOn:'place',cpwOn:'cpw',peaksOn:'peak',wxOn:'weather',snotelOn:'snow',
  'public-trails':'trails','public-roads':'roads','public-mvum':'mvum','public-blm':'blm'};
 for(const [id,role] of Object.entries(symbols)){
  const input=$(id),holder=input.closest('.layer-row')?.querySelector('.layer-glyph');
  if(holder){
   holder.removeAttribute('data-icon');
   holder.classList.add('layer-art');
   holder.replaceChildren(categoryBadge(role,24));
  }else input.after(categoryBadge(role,22));
 }
 $('forecastOn').checked=on;
 function apply(){
  const on=$('forecastOn').checked;
  for(const id of ['danger-fill','danger-line','danger-label','avy'])if(map.getLayer(id)){const visibility=on?'visible':'none';if(map.getLayoutProperty(id,'visibility')!==visibility)map.setLayoutProperty(id,'visibility',visibility);}
  if(map.getLayer('route-line'))map.setPaintProperty('route-line','line-color',on?['match',['get','danger_level'],1,'#50B848',2,'#c0aa00',3,'#F7941E',4,'#ED1C24',5,'#231F20','#2563eb']:'#2563eb');
  getScene()?.setForecastVisibility(on);
  $('toggleHazards').setAttribute('aria-pressed',String(on));$('toggleHazards').classList.toggle('off',!on);$('hazardState').textContent=on?'On':'Off';$('inspectorHazards').setAttribute('aria-pressed',String(on));$('inspectorHazards').classList.toggle('off',!on);$('inspectorHazardState').textContent=on?'On':'Off';$('legend').hidden=!on;
  try{localStorage.setItem('bc-danger-colors',on?'on':'off');}catch(_){}
 }
 $('inspectorHazards').onclick=()=>$('toggleHazards').click();$('forecastOn').onchange=apply;$('toggleHazards').onclick=()=>{$('forecastOn').checked=!$('forecastOn').checked;apply();};
 document.addEventListener('analysis-layers-changed',apply);document.addEventListener('renderer-changed',apply);document.addEventListener('forecast-updated',()=>queueMicrotask(apply));
 $('resetLayers').addEventListener('click',()=>{$('forecastOn').checked=true;apply();});
 if(map.getLayer('danger-fill'))apply();else map.once('style.load',apply);
 return {apply};
}
