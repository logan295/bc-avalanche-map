/* Presentation and navigation. All forecast calculations stay in app.js. */
function initWorkspace({map,loadDay,showDetail,showSnotelDetail,showWeatherDetail,openHistoryView,readSlopeAt,getSlopeTile,selectPeak,esc,COLORS,NAMES,getElevation}) {
  const $=id=>document.getElementById(id), phone=()=>matchMedia('(max-width:700px)').matches;
  const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
  let forecast=null, scene=null, googleActive=false;initMapInspector();const weather=initGoogleWeather({getScene:()=>scene,esc});
  document.addEventListener('open-zone',({detail})=>showDetail(detail));
  function expandSheet(expand=true){$('workspace').classList.toggle('sheet-collapsed',!expand);$('workspace').classList.toggle('sheet-expanded',expand);$('sheetHandle').setAttribute('aria-expanded',String(expand));$('sheetHandle').setAttribute('aria-label',expand?'Collapse map workspace':'Expand map workspace');document.body.style.setProperty('--sheet-height',$('workspace').getBoundingClientRect().height+'px');}
  new ResizeObserver(entries=>{document.body.style.setProperty('--sheet-height',entries[0].target.getBoundingClientRect().height+'px');scene?.scheduleCameraChange();}).observe($('workspace'));
  document.addEventListener('workspace-collapse',e=>expandSheet(!e.detail));
  expandSheet(!phone());
  $('sheetHandle').onclick=()=>expandSheet($('workspace').classList.contains('sheet-collapsed'));
  function setTab(name){$('workspace').hidden=false;$('showPanelWidget')&&($('showPanelWidget').checked=true);
    try{localStorage.setItem('bc-tab',name);}catch(_){}
    for(const t of ['explore','destinations','plan','layers','saved']){
      const button=$(t+'Tab'),view=$(t+'View');if(!button||!view)continue;
      const on=name===t;button.classList.toggle('active',on);button.setAttribute('aria-pressed',String(on));view.hidden=!on;
    }
    if(phone()) expandSheet();
    document.dispatchEvent(new CustomEvent('workspace-view-changed',{detail:name}));
  }
  for(const t of ['explore','destinations','plan','layers','saved'])if($(t+'Tab'))$(t+'Tab').onclick=()=>setTab(t);
  $('peakSearchInput').onfocus=()=>{if(phone())expandSheet();};
  $('workspaceToggle').onclick=()=>{$('workspace').hidden=true;$('showWorkspace').hidden=false;};
  $('showWorkspace').onclick=()=>{$('workspace').hidden=false;$('showWorkspace').hidden=true;};
  document.addEventListener('keydown',e=>{
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('workspace').hidden=false;$('showWorkspace').hidden=true;$('appHeader').hidden=false;$('peakSearchInput').focus();}
  });
  function fitColorado(){const r=BCRegions.current;if(googleActive&&scene)scene.lookAt(r.center[0],r.center[1],r.range);else map.fitBounds([[r.bounds[0],r.bounds[1]],[r.bounds[2],r.bounds[3]]]);}
  $('fitColorado').onclick=fitColorado;
  document.title='BC Mapping · Colorado & Oregon';
  $('routePrompt').placeholder=BCRegions.current.example;
  $('exampleRoute').textContent=BCRegions.current.id==='oregon'?'Try a hike near Bend':'Try a hike near Minturn';
  $('fitColorado').textContent='Show '+BCRegions.current.name;
  document.querySelector('#destinationsView h2').textContent='Explore Colorado & Oregon';
  document.querySelector('#areasDialog h2').textContent='Explore Colorado & Oregon';
  document.querySelector('label[for=areaSearch]').textContent='Search Colorado and Oregon areas';
  document.querySelector('.sidebar-note span:last-child').textContent='CAIC · Oregon avalanche centers';
  $('zoomIn').onclick=()=>scene?.zoom(.65);
  $('zoomOut').onclick=()=>scene?.zoom(1.5);
  try{const t=localStorage.getItem('bc-tab');if(['explore','destinations','plan','layers','saved'].includes(t))setTab(t);}catch(_){}
  $('todayButton').onclick=()=>loadDay(null);
  $('legendHeader').onclick=()=>{const collapsed=$('legend').classList.toggle('collapsed');$('legendHeader').setAttribute('aria-expanded',String(!collapsed));$('legendToggle').textContent=collapsed?'⌃':'⌄';};
  $('legendClose').onclick=()=>{$('legend').hidden=true;};
  $('resetLayers').onclick=()=>{
    for(const id of ['slopeOn','slopeAngleOn','publicLandOn','privateLandOn','blmShadeOn','peaksOn','snotelOn','wxOn','public-trails','public-roads','public-mvum','public-blm','public-contours','cpwOn','cpwWinterOnly','countyZoningOn','countyTaxlotsOn','surfOn','iconsOn']){
      const el=$(id);
      if(el.checked===el.defaultChecked)continue;
      el.checked=el.defaultChecked;
      el.dispatchEvent(new Event('change',{bubbles:true}));
    }
    for(const id of ['op','slopeOp','minSlope','slopeAngleOp']){
      const el=$(id);el.value=el.defaultValue;el.dispatchEvent(new Event('input',{bubbles:true}));
    }
    updateLayerCount();
  };
  function updateLayerCount(){$('layerCount').textContent=[...$('controls').querySelectorAll('input[type=checkbox]')].filter(e=>e.checked).length;}
  $('controls').addEventListener('change',updateLayerCount);
  for(const b of document.querySelectorAll('.sectionToggle')){const body=$(b.id.replace('Toggle','Body'));if(body&&body.classList.contains('collapsed')){b.textContent='+';b.setAttribute('aria-label',b.getAttribute('aria-label').replace('Collapse','Expand'));}}
  document.addEventListener('forecast-updated',({detail:fc})=>{
    forecast=fc;$('legendDate').textContent=fc.day||'';$('zoneCount').textContent=fc.features.length;
    $('zoneList').innerHTML=fc.features.map((f,i)=>{const p=f.properties,l=+p.danger_level;return `<button class="zone-row" data-zone="${i}"><span class="zone-indicator" style="--danger:${COLORS[l]||'#e3e5e9'}">${l>0?l:'—'}</span><span class="zone-copy"><strong>${esc(p.name)}</strong><small>${esc(NAMES[l]||'No rating')} · ${esc(p.forecast_day||fc.day||'')}${p.forecast_stale?' · out of date':''}</small></span><span class="chevron">›</span></button>`;}).join('');
    $('zoneList').querySelectorAll('button').forEach(b=>b.onclick=()=>{const f=fc.features[+b.dataset.zone];showDetail(f.properties);const coords=f.geometry.type==='Polygon'?f.geometry.coordinates.flat():f.geometry.coordinates.flat(2);const bounds=new MapBounds();coords.forEach(c=>bounds.extend(c));if(googleActive){const c=bounds.getCenter();scene.lookAt(c.lng,c.lat,130000);}else map.fitBounds(bounds,{padding:phone()?65:{top:100,bottom:100,left:375,right:380},duration:reduced?0:850,maxZoom:10});});
    if(scene)scene.setForecast(fc);
  });
  let layers=null,publicLayers=null,localLayers=null,historyPicking=false;
  function cameraChanged(){
    if(!scene?.element)return;const e=scene.element,signature=[e.center.lng.toFixed(6),e.center.lat.toFixed(6),Math.round(e.range),e.heading.toFixed(1),e.tilt.toFixed(1),scene.container.clientWidth,scene.container.clientHeight].join('/');if(signature===cameraChanged.last)return;cameraChanged.last=signature;BCRegions.use(e.center.lng,e.center.lat);$('fitColorado').textContent='Show '+BCRegions.current.name;map.syncCamera();layers?.refresh();publicLayers?.schedule();localLayers?.schedule();
    if(!scene?.element)return;
    $('dial').style.transform=`rotate(${-scene.element.heading}deg)`;
    const on=scene.element.tilt>=10;$('btn3d').classList.toggle('on',on);$('btn3d').textContent=on?'2D':'3D';$('btn3d').setAttribute('aria-pressed',String(on));
    if(googleActive)try{const e=scene.element;localStorage.setItem('bc-google-camera',JSON.stringify({center:{lng:e.center.lng,lat:e.center.lat,altitude:e.center.altitude},range:e.range,tilt:e.tilt,heading:e.heading}));}catch(_){}
  }
  $('googleStyle').onchange=()=>{if(scene?.element)scene.element.mode=$('googleStyle').value;};
  try{
    const quality=localStorage.getItem('bc-google-quality');
    if(['PERFORMANCE','FIDELITY'].includes(quality))$('googleQuality').value=quality;
    else if(phone())$('googleQuality').value='PERFORMANCE';
  }catch(_){}
  $('googleQuality').onchange=()=>{try{localStorage.setItem('bc-google-quality',$('googleQuality').value);}catch(_){}if(scene?.element)scene.element.qualityMode=$('googleQuality').value;};
  async function connectGoogle(){
    try{
      const c=await BCRegions.config();if(!c.google_maps_api_key)throw new Error('Add GOOGLE_MAPS_API_KEY to secrets.env to connect Google Satellite 3D.');
      if(!scene)scene=new GoogleTerrainScene($('googleMap'),{onFeature:showDetail,onError:message=>{$('sceneStatus').hidden=true;$('setupMessage').textContent=message;if(!$('googleSetup').open)$('googleSetup').showModal();},onReady:()=>{$('sceneStatus').hidden=true;},onCameraChange:cameraChanged});
      let saved;
      try{saved=JSON.parse((new URLSearchParams(location.search).has('region')?null:localStorage.getItem('bc-google-camera'))||localStorage.getItem('bc-google-camera-'+BCRegions.current.id));}catch(_){}
      const initial={mode:$('googleStyle').value,qualityMode:$('googleQuality').value};
      if(!map.pendingCamera&&saved&&[saved.center?.lng,saved.center?.lat,saved.center?.altitude,saved.range,saved.tilt,saved.heading].every(Number.isFinite)&&saved.range>=30&&saved.range<=40000000){
        for(const key of ['center','range','tilt','heading'])initial[key]=saved[key];
      }
      $('sceneStatus').hidden=false;await scene.start(c.google_maps_api_key,map.getCenter(),map.getZoom(),initial);
      const pendingCamera=map.takePendingCamera?.();map.attachScene(scene);scene.getElevation=getElevation;initMapInspection({scene,getElevation,esc});scene.onLocation=(coord,name,show=true)=>weather.lookup(coord,name,{show});googleActive=true;document.body.classList.add('google-active');
      if(!publicLayers)publicLayers=new PublicTerrainLayers({scene,map,esc});
      if(!localLayers)localLayers=initLocalMapLayers({scene,map,esc});
      if(!layers){
        layers=new GoogleLayerManager({scene,map,getSlopeTile,showSnotelDetail,showWeatherDetail,selectPeak,esc});
        scene.onPointerMove=coord=>{if($('slopeAngleOn').checked)readSlopeAt({lngLat:{lng:coord[0],lat:coord[1]}});};
        scene.onHistoryCoordinate=coord=>{if(!historyPicking)return false;historyPicking=false;$('historyPick').classList.remove('on');$('historyPick').setAttribute('aria-pressed','false');$('mapSelection').hidden=true;openHistoryView(coord[1],coord[0]);return true;};

      }
      if(pendingCamera){if(pendingCamera.bounds)scene.fitCoordinates(pendingCamera.bounds);else{await scene.lookAt(pendingCamera.center.lng,pendingCamera.center.lat,scene.rangeForZoom(pendingCamera.zoom));if(Number.isFinite(pendingCamera.bearing))scene.element.heading=pendingCamera.bearing;if(Number.isFinite(pendingCamera.pitch))scene.element.tilt=pendingCamera.pitch;}}
      scene.onHeadingChange=heading=>{$('dial').style.transform=`rotate(${-heading}deg)`;$('headingValue').textContent=Math.round((heading+360)%360)+'°';};scene.onTiltChange=tilt=>{$('tiltRange').value=tilt;$('tiltValue').textContent=Math.round(tilt)+'°';};
      scene.setOpacity(+$('op').value);
      if(forecast)scene.setForecast(forecast);
      document.dispatchEvent(new Event('renderer-changed'));cameraChanged();
    }catch(e){$('sceneStatus').hidden=true;$('setupMessage').textContent=e.message;if(!$('googleSetup').open)$('googleSetup').showModal();}
  }
  map.once('style.load',connectGoogle);
  window.addEventListener('resize',()=>scene?.scheduleCameraChange());
  $('retryGoogle').onclick=()=>{$('googleSetup').close();connectGoogle();};$('closeSetup').onclick=()=>$('googleSetup').close();
  $('historyPick').onclick=()=>{historyPicking=!historyPicking;$('historyPick').classList.toggle('on',historyPicking);$('historyPick').setAttribute('aria-pressed',String(historyPicking));$('mapSelection').hidden=!historyPicking;$('selectionPrompt').textContent='Choose a spot for weather history';MapUI.close();if(phone())expandSheet(false);};
  $('cancelSelection').addEventListener('click',()=>{historyPicking=false;$('historyPick').classList.remove('on');$('historyPick').setAttribute('aria-pressed','false');});
  document.addEventListener('google-toggle-tilt',()=>{if(!scene?.element)return;const on=scene.element.tilt<10;scene.element.tilt=on?60:0;$('btn3d').classList.toggle('on',on);$('btn3d').textContent=on?'2D':'3D';$('btn3d').setAttribute('aria-pressed',String(on));});
  const resetNorth=$('compass').onclick;$('compass').onclick=()=>googleActive?scene.resetNorth():resetNorth();
  document.addEventListener('peak-selected',({detail:p})=>{if(googleActive){scene.lookAt(p.lon,p.lat,6500,p.name);weather.lookup([p.lon,p.lat],p.name,{show:false});scene.onInspectLocation?.([p.lon,p.lat],null);}});
  $('op').addEventListener('input',()=>{if(scene)scene.setOpacity(+$('op').value);});
  const terrain=$('btn3d');terrain.addEventListener('click',()=>requestAnimationFrame(()=>terrain.setAttribute('aria-pressed',String(terrain.classList.contains('on')))));
  $('navigationSettings').insertAdjacentHTML('beforeend','<p id="interactions">Google Earth controls: drag to move, scroll or pinch to zoom, Shift-drag to rotate and tilt. Shift-scroll tilts. Press N for north, U for top down, or use Look around.</p>');
  initEarthNavigation(()=>scene);
  initControls();initMapKey({map,getScene:()=>googleActive?scene:null});initPortableWidgets();
  initLayerControls({map,getScene:()=>googleActive?scene:null});
  if(typeof initRecreation==='function')initRecreation({map,esc,setTab,showDetail,loadDay,getElevation,getForecast:()=>forecast,getScene:()=>googleActive?scene:null,expandSheet});
}
