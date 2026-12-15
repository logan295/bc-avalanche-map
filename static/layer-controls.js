function initLayerControls({map,getScene}){
 const $=id=>document.getElementById(id);let on=true;
 try{on=localStorage.getItem('bc-danger-colors')!=='off';}catch(_){}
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
