function initRecreation({map,esc,setTab,getForecast,getScene,getElevation,expandSheet}){
  const $=id=>document.getElementById(id),empty=()=>({type:'FeatureCollection',features:[]});
  let profileData=null,profileWidth=0,profileHeight=0;
  let planUI=null,selectedContext=null,tripIntent=null,aiCommitting=false,preparedTrip=null;
  document.addEventListener('map-place-selected',({detail})=>{selectedContext=detail?.feature||detail;});
  let showAllAreas=false,routeSerial=0,aiRun=0,aiController=null,activeArea=BCRegions.current.name,directLine=null;
  let waterSpots=empty(),surfSpots=empty(),areas=empty(),network=empty(),filtered=empty(),start=null,end=null,via=[],descent=null,lastRoute=null,requestSerial=0,controller=null,aiEnabled=false;
  let accessPoints=[],bundledNetwork=empty();const loadedViews=new Map();
  function mergeNetworks(latest){const features=new Map(bundledNetwork.features.map(f=>[f.properties.id,f]));for(const fc of loadedViews.values())for(const f of fc.features)features.set(f.properties.id,f);network={...latest,features:[...features.values()]};
    accessPoints=network.features.filter(p=>p.geometry.type==='Point'&&['parking','trailhead'].includes(p.properties.category)&&!['no','private'].includes(p.properties.access));
  }
  const routeStore=new SavedRouteStore();let libraryTab='places',activeSavedRouteId=null,renameRouteId=null;
  let pendingSavedRouteId=new URLSearchParams(location.search).get('route'),pendingSavedPlaceId=new URLSearchParams(location.search).get('place');
  let saved=[];try{saved=JSON.parse(localStorage.getItem('bc-saved')||'[]');saved=Array.isArray(saved)?saved.filter(f=>f?.geometry&&typeof f?.properties?.name==='string'):[];}catch(_){}
  window.bcSavedResults=q=>saved.filter(f=>f.properties.name.toLowerCase().includes(q)).slice(0,8).map(feature=>({
    feature,name:feature.properties.name,subtitle:'Saved · '+category(feature.properties),onSelect:()=>openSavedPlace(feature)
  }));
  const colors={novice:'#3c9b53',easy:'#3c9b53',intermediate:'#1676d2',advanced:'#242a35',expert:'#8c3f95',freeride:'#9a4db3',extreme:'#542866'};
  const past=[],future=[];
  let manualJob=null;
  function snapshot(){return {start,end,via:[...via],descent,directLine,tripIntent,activeSavedRouteId,activity:$('routeActivity').value};}
  function syncHistory(){
    if(!$('routeUndo'))return;
    $('routeUndo').disabled=!past.length;$('routeRedo').disabled=!future.length;
    $('outBack').disabled=!start||!end||via.length>31||RouteEngine.meters(start.coord,end.coord)<1;
  }
  function remember(){
    if(aiCommitting)return;
    past.push(snapshot());if(past.length>30)past.shift();future.length=0;syncHistory();
  }
  function restore(from,to){
    if(!from.length)return;
    aiRun++;aiController?.abort();$('interpretRoute').disabled=false;
    to.push(snapshot());const state=from.pop();
    ({start,end,via,descent,directLine,tripIntent,activeSavedRouteId}=state);
    $('routeActivity').value=state.activity;$('routeStart').value=start?.name||'';$('routeEnd').value=end?.name||'';$('routeDescent').value=descent?.properties.name||'';
    finishPicking();invalidateDraft();updateWaypoints();planUI.show('stops');
  }
  document.addEventListener('map-mode-changed',()=>{
    if(!start&&!end&&!via.length)$('routeActivity').value=MapModes.active.activity;
    updateWaypoints();planUI?.refresh();if(lastRoute)getScene()?.setRoute?.(lastRoute.hazards);
  });
  $('routeActivity').onchange=()=>{
    aiRun++;aiController?.abort();$('interpretRoute').disabled=false;
    directLine=null;if($('routeActivity').value!=='ski'){descent=null;$('routeDescent').value='';}
    invalidateDraft();updateWaypoints();
  };
  let picking=null,waypointMarkers=[],cursorMarker=null,profileSamples=[],profileValues=[];
  function invalidateDraft(message=''){
    if(!aiCommitting&&$('aiProgress').classList.contains('working')){
      $('aiProgress').hidden=true;$('routeProgressMap').hidden=true;$('planView').setAttribute('aria-busy','false');
    }
    manualJob?.abort();routeSerial++;preparedTrip=null;if(typeof RouteJobs!=='undefined')RouteJobs.cancel();lastRoute=null;profileData=null;if($('saveRoute')){$('saveRoute').disabled=true;$('saveRoute').textContent='Save';}if($('aiProgress')?.classList.contains('complete'))$('aiProgress').hidden=true;$('routeDock').hidden=true;document.body.classList.remove('route-ready','profile-collapsed');
    cursorMarker?.remove();cursorMarker=null;getScene()?.setCursor?.(null);map.getSource('plannedRoute')?.setData(empty());getScene()?.setRoute?.(empty());$('routeSummary').textContent=message;$('buildRoute').disabled=false;planUI?.refresh();
  }
  function finishPicking(){picking=null;$('mapSelection').hidden=true;map.getCanvas().style.cursor='';}
  function beginPicking(which){picking=which;setTab('plan');if(matchMedia('(max-width:700px)').matches)expandSheet(false);MapUI.close();$('mapSelection').hidden=false;$('selectionPrompt').textContent=which==='descent'?'Choose a mapped ski line for your descent':which==='start'?'Choose your start or parking location':which==='via'?'Choose an intermediate waypoint':'Choose your destination';map.getCanvas().style.cursor='crosshair';}
  function waypointList(){return[start&&{...start,label:'A',role:'start'},...via.map((p,i)=>({...p,label:String(i+1),role:'via'})),end&&{...end,label:'B',role:'end'}].filter(Boolean);}
  function renderVias(){
    $('viaWaypoints').innerHTML=via.map((p,i)=>`<div class="waypoint-row"><span class="waypoint-symbol via">${MapModes.waypoint(i+1)}</span><div class="waypoint-field"><label>Waypoint ${i+1}</label><button class="via-name" data-view="${i}">${esc(p.name)}</button></div><button class="small-icon" data-remove="${i}" aria-label="Remove waypoint ${i+1}">${uiIcon('close')}</button></div>`).join('');
    $('viaWaypoints').querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{remember();via.splice(+b.dataset.remove,1);invalidateDraft();updateWaypoints();});
    $('viaWaypoints').querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{const p=via[+b.dataset.view];navigate({type:'Feature',geometry:{type:'Point',coordinates:p.coord},properties:{name:p.name,category:'selected'}});});
  }
  function updateWaypoints(){
    waypointMarkers.forEach(m=>m.remove());waypointMarkers=[];
    syncHistory();renderVias();getScene()?.setWaypoints?.(waypointList());$('clearDescent').classList.toggle('has-descent',!!descent);
  }
  function pickCoordinate(coord){if(!picking||picking==='descent')return false;const which=picking;setPoint({type:'Feature',geometry:{type:'Point',coordinates:coord},properties:{id:'selected-'+which,name:which==='start'?'Selected start':which==='via'?'Selected waypoint':'Selected destination',category:'selected'}},which);return true;}
  $('pickStart').onclick=()=>beginPicking('start');$('pickEnd').onclick=()=>beginPicking('end');$('pickDescent').onclick=()=>beginPicking('descent');$('cancelSelection').onclick=finishPicking;
  $('swapRoute').onclick=()=>{remember();directLine=null;[start,end]=[end,start];via.reverse();descent=null;$('routeDescent').value='';$('routeStart').value=start?.name||'';$('routeEnd').value=end?.name||'';invalidateDraft();updateWaypoints();};
  $('exampleRoute').onclick=()=>{$('routePrompt').value='Find me a 4-mile hike in Beaverton';$('routePrompt').dispatchEvent(new Event('input'));$('routePrompt').focus();};
  document.addEventListener('keydown',e=>{if(/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)||document.querySelector('dialog[open]')||e.metaKey||e.ctrlKey)return;if(e.key.toLowerCase()==='a')beginPicking('start');if(e.key.toLowerCase()==='b')beginPicking('end');if(e.key==='Escape')finishPicking();});
  for(const [id,which,boxId]of [['routeStart','start','startSuggestions'],['routeEnd','end','endSuggestions']]){
    const input=$(id),box=$(boxId);let options=[],active=0;
    function suggest(){const q=input.value.trim().toLowerCase();options=[...allCandidates(),...(q?peaks.map(f=>({id:f.properties.id,name:f.properties.name,kind:'Peak',feature:f})):[])].filter(c=>q?c.name.toLowerCase().includes(q):['Parking','Trailhead'].includes(c.kind)).slice(0,12);active=0;box.innerHTML=options.map((c,i)=>`<button type="button" role="option" data-index="${i}">${esc(c.name)}<small>${esc(c.kind)}</small></button>`).join('')||'<p class="small" style="padding:5px 8px">No matching mapped places.</p>';box.hidden=false;input.setAttribute('aria-expanded','true');box.querySelectorAll('button').forEach(b=>b.onclick=()=>choose(+b.dataset.index));}
    function choose(i){const c=options[i];if(!c)return;setPoint(c.feature,which);box.hidden=true;input.setAttribute('aria-expanded','false');input.blur();}
    input.oninput=()=>{if(which==='start'?start:end)remember();directLine=null;aiRun++;aiController?.abort();$('interpretRoute').disabled=false;if(which==='start')start=null;else end=null;invalidateDraft();updateWaypoints();suggest();};input.onfocus=suggest;
    input.onkeydown=e=>{if(e.key==='Escape'){box.hidden=true;input.blur();}if(['ArrowDown','ArrowUp'].includes(e.key)&&options.length){e.preventDefault();active=(active+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;box.querySelectorAll('button').forEach((b,i)=>b.classList.toggle('active',i===active));}if(e.key==='Enter'&&options.length){e.preventDefault();choose(active);}};
    document.addEventListener('pointerdown',e=>{if(!input.parentElement.contains(e.target)){box.hidden=true;input.setAttribute('aria-expanded','false');}},true);
  }
  function fitPlan(){
    if(!lastRoute)return;const coords=lastRoute.legs.flat(),scene=getScene();
    if(scene){scene.fitCoordinates?.(coords);return;}
    const bounds=new MapBounds();coords.forEach(c=>bounds.extend(c));map.fitBounds(bounds,{padding:matchMedia('(max-width:700px)').matches?{top:100,bottom:330,left:35,right:50}:{top:110,bottom:250,left:395,right:85},maxZoom:15,duration:750});
  }
  $('fitRoute').onclick=()=>{if(lastRoute)$('routeDock').hidden=false;fitPlan();};$('routeOverview').onclick=fitPlan;
  $('toggleProfile').onclick=()=>{const collapsed=$('routeDock').classList.toggle('collapsed');document.body.classList.toggle('profile-collapsed',collapsed);$('toggleProfile').setAttribute('aria-expanded',String(!collapsed));$('toggleProfile').setAttribute('aria-label',collapsed?'Expand elevation profile':'Collapse elevation profile');};
  function showDock(result){
    $('routeDock').hidden=false;$('saveRoute').disabled=false;$('saveRoute').textContent='Save';document.body.classList.add('route-ready');$('dockTitle').textContent=directLine?.properties.name||(via.length&&RouteEngine.meters(start.coord,end.coord)<50?via[0].name.replace(' · turnaround',''):start.name+' → '+end.name);$('dockShape').textContent=RouteEngine.meters(start.coord,end.coord)<50?'Return route':'Point to point';$('dockDistance').textContent=(result.length_m/1609.344).toFixed(2)+' mi';
    for(const id of ['dockAscent','dockDescent','dockHigh'])$(id).textContent='—';$('profileChart').innerHTML='<span class="profile-loading">Sampling terrain elevation…</span>';$('profileReadout').textContent='';
  }
  function drawProfile(sampleGroups,groups,gain,loss){
    profileData=[sampleGroups,groups,gain,loss];if(lastRoute)lastRoute.profile=profileData;profileWidth=$('profileChart').clientWidth;profileHeight=$('profileChart').clientHeight;
    profileSamples=sampleGroups.flat();profileValues=groups.flat();if(!profileValues.every(Number.isFinite)){$('profileChart').innerHTML='<span class="profile-loading">Elevation unavailable for part of this route.</span>';return;}
    const ft=v=>Math.round(v*3.28084).toLocaleString(),min=Math.min(...profileValues),max=Math.max(...profileValues);
    $('dockAscent').textContent=ft(gain)+' ft';$('dockDescent').textContent=ft(loss)+' ft';$('dockHigh').textContent=ft(max)+' ft';
    const walkingHours=lastRoute?.length_m/4000+gain/600;$('dockTime').textContent=$('routeActivity').value==='hike'?Math.floor(walkingHours)+'h '+Math.round(walkingHours%1*60)+'m':'—';$('dockTime').title='Walking estimate: 4 km/h plus 1 hour per 600 m of ascent. Excludes stops, snow and changing conditions.';
    $('profileRange').textContent=ft(min)+'–'+ft(max)+' ft';
    let distance=0;const xs=[],paths=[];sampleGroups.forEach((samples,groupIndex)=>{const path=[];samples.forEach((c,i)=>{if(i)distance+=RouteEngine.meters(samples[i-1],c);xs.push(distance);path.push([distance,groups[groupIndex][i]]);});paths.push(path);});
    const total=Math.max(1,distance),tick=(max-min)*3.28084>1500?500:(max-min)*3.28084>600?200:100,lo=Math.floor(min*3.28084/tick)*tick,hi=Math.max(lo+tick,Math.ceil(max*3.28084/tick)*tick),W=Math.max(180,profileWidth),H=Math.max(110,profileHeight),left=58,right=W-12,top=12,bottom=H-30;
    const x=d=>left+d/total*(right-left),y=v=>bottom-(v*3.28084-lo)/(hi-lo)*(bottom-top),grid=[];
    const step=Math.max(tick,Math.ceil((hi-lo)/4/tick)*tick);
    for(let value=lo;value<=hi;value+=step){const yy=bottom-(value-lo)/(hi-lo)*(bottom-top);grid.push(`<line x1="${left}" y1="${yy}" x2="${right}" y2="${yy}" stroke="#cfdfef" stroke-dasharray="3 5"/><text x="50" y="${yy+3}" text-anchor="end">${value.toLocaleString()}</text>`);}
    const divisions=W<360?2:4;for(let i=0;i<=divisions;i++){const xx=x(total*i/divisions);grid.push(`<line x1="${xx}" y1="${top}" x2="${xx}" y2="${bottom}" stroke="#dce8f5"/><text x="${xx}" y="${H-7}" text-anchor="${i===0?'start':i===divisions?'end':'middle'}">${(total*i/divisions/1609.344).toFixed(i===0?0:i===divisions?2:1)}${i===divisions?' mi':''}</text>`);}
    const lines=paths.map(path=>path.map(([d,v],i)=>(i?'L':'M')+x(d).toFixed(2)+','+y(v).toFixed(2)).join('')),fills=paths.map((path,i)=>lines[i]+`L${x(path[path.length-1][0])},${bottom}L${x(path[0][0])},${bottom}Z`);
    $('profileChart').innerHTML=`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="routeElevationFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3d91ff" stop-opacity=".34"/><stop offset="100%" stop-color="#3d91ff" stop-opacity=".025"/></linearGradient></defs>${grid.join('')}${fills.map(d=>`<path d="${d}" fill="url(#routeElevationFill)"/>`).join('')}${lines.map(d=>`<path d="${d}" fill="none" stroke="#126cf2" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`).join('')}<line id="profileCrosshair" x1="0" y1="${top}" x2="0" y2="${bottom}" stroke="#1769ef" stroke-width="1" stroke-dasharray="3 3" visibility="hidden"/><circle id="profileDot" r="4" cx="0" cy="0" fill="#1769ef" stroke="#fff" stroke-width="2" visibility="hidden"/></svg><div id="profileTooltip" class="profile-tooltip" hidden></div>`;
    $('profileCaption').textContent='Terrain estimate · Mapzen / AWS · sampled trail grade';$('profileReadout').textContent=matchMedia('(max-width:700px)').matches?'Tap profile to explore':'Hover, tap or use ← → to explore';let active=0;
    function inspect(index){active=Math.max(0,Math.min(xs.length-1,index));const xx=x(xs[active]),cy=y(profileValues[active]),cross=$('profileCrosshair'),dot=$('profileDot');cross?.setAttribute('x1',xx);cross?.setAttribute('x2',xx);cross?.setAttribute('visibility','visible');dot?.setAttribute('cx',xx);dot?.setAttribute('cy',cy);dot?.setAttribute('visibility','visible');
      const delta=active?xs[active]-xs[active-1]:0,grade=delta>0?(profileValues[active]-profileValues[active-1])/delta*100:0;const position=(xs[active]/1609.344).toFixed(2)+' mi';$('profileReadout').textContent=position+' · '+ft(profileValues[active])+' ft · '+(grade>=0?'+':'')+grade.toFixed(1)+'% grade';
      const tooltip=$('profileTooltip');tooltip.hidden=false;tooltip.style.left=Math.max(17,Math.min(83,xx/W*100))+'%';tooltip.style.top=Math.max(18,cy/H*100)+'%';tooltip.innerHTML='<strong>'+ft(profileValues[active])+' ft</strong><small>'+position+' · '+(grade>=0?'+':'')+grade.toFixed(1)+'% sampled grade</small>';getScene()?.setCursor?.(profileSamples[active]);
    }
    const nearest=e=>{const rect=$('profileChart').getBoundingClientRect(),d=Math.max(0,Math.min(1,((e.clientX-rect.left)/rect.width*W-left)/(right-left)))*total;let i=0;for(let j=1;j<xs.length;j++)if(Math.abs(xs[j]-d)<Math.abs(xs[i]-d))i=j;return i;};
    $('profileChart').onpointermove=e=>inspect(nearest(e));$('profileChart').onclick=e=>{inspect(nearest(e));const c=profileSamples[active];getScene()?.lookAt(c[0],c[1],3500);};
    $('profileChart').onpointerleave=()=>{getScene()?.setCursor?.(null);$('profileCrosshair')?.setAttribute('visibility','hidden');$('profileDot')?.setAttribute('visibility','hidden');$('profileTooltip').hidden=true;};
    $('profileChart').onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();inspect(e.key==='Home'?0:e.key==='End'?xs.length-1:active+(e.key==='ArrowRight'?1:-1));}};
  }
  new ResizeObserver(()=>{const width=$('profileChart').clientWidth,height=$('profileChart').clientHeight;if(profileData&&lastRoute&&(Math.abs(width-profileWidth)>1||Math.abs(height-profileHeight)>1)&&!$('routeDock').hidden)requestAnimationFrame(()=>{if(profileData&&lastRoute)drawProfile(...profileData);});}).observe($('profileChart'));
  function point(f){const g=f.geometry;if(g.type==='Point')return g.coordinates;if(g.type==='LineString')return g.coordinates[Math.floor(g.coordinates.length/2)];if(g.type==='MultiLineString')return g.coordinates[0][Math.floor(g.coordinates[0].length/2)];const coords=[];function walk(a){if(typeof a[0]==='number')coords.push(a);else a.forEach(walk);}walk(g.coordinates);return[(Math.min(...coords.map(c=>c[0]))+Math.max(...coords.map(c=>c[0])))/2,(Math.min(...coords.map(c=>c[1]))+Math.max(...coords.map(c=>c[1])))/2];}
  function category(p){return ({dispersed:'Dispersed camping area',waterfall:'Waterfall',swimming:'Swimming hole',hotSpring:'Hot spring',surf:'Surf spot',parking:'Parking',trailhead:'Trailhead',piste:'Ski run',lift:'Lift',tour:'Ski tour',trail:'Mapped trail',climb:'Climbing',resort:'Resort',destination:p.kind||'Area',peak:'Peak',zone:'Forecast zone',camp:'Campsite / hut',road:'Mapped road',selected:'Selected point'})[p.category]||'Map feature';}
  function controls(){return{activity:$('activity').value,maxMiles:+$('maxDistance').value,difficulty:$('difficulty').value,unrated:$('includeUnrated').checked};}
  function matches(f,c){const p=f.properties;
    if(c.maxMiles<26&&p.length_m>c.maxMiles*1609.344)return false;
    if(!p.difficulty&&!c.unrated&&['piste','tour','trail'].includes(p.category))return false;
    if(c.difficulty!=='any'&&p.difficulty&&p.difficulty!==c.difficulty&&!(c.difficulty==='expert'&&['freeride','extreme'].includes(p.difficulty)))return false;
    if(['parking','trailhead','resort','destination'].includes(p.category))return true;
    if(c.activity==='ski')return p.category==='tour'||p.category==='trail'&&p.ski!=='no';
    if(c.activity==='resort')return p.category==='lift'||p.category==='piste'&&p.piste_type==='downhill';
    if(c.activity==='offroad')return ['yes','designated','permissive'].includes(p.motorcar||p.motor_vehicle)&&['track','unclassified','service','road'].includes(p.highway);
    if(c.activity==='backpack'&&p.category==='camp')return true;
    if(c.activity==='hike'||c.activity==='backpack')return p.category==='trail'&&p.foot!=='no';
    if(c.activity==='bike')return p.category==='trail'&&p.bicycle!=='no'&&p.highway!=='steps';
    if(c.activity==='surf')return false;
    if(c.activity==='climb')return p.category==='climb';return true;
  }
  const trailLayers=['runsOn','toursOn','liftsOn','trailsOn','bikeTrailsOn','tracksOn','campOn','climbOn'];
  const waterLayers={waterfall:'waterfallsOn',swimming:'swimOn',hotSpring:'hotSpringsOn'};
  const boards=initSharedMaps({getScene,getSaved:()=>saved,syncScene,point});
  const refs=referenceLayers({getScene,syncScene,esc,notify});
  const layerIds=[...refs.ids,...Object.values(waterLayers),...trailLayers,'parkingOn','trailheadsOn','destinationsOn'];
  const featureLayers={piste:'runsOn',tour:'toursOn',lift:'liftsOn',camp:'campOn',climb:'climbOn',road:'tracksOn',parking:'parkingOn',trailhead:'trailheadsOn'};
  function visibleFeature(f,view){
    const p=f.properties;
    if((view==='bike'||view==='hiking')&&f.geometry.type!=='Point')return TrailViews.includes(view,p);
    const layer=p.category==='trail'?({bike:'bikeTrailsOn',tracks:'tracksOn'}[markerRole(p)]||'trailsOn'):featureLayers[p.category];
    return $(layer||'destinationsOn').checked;
  }
  function apply(){const children=trailLayers.map(id=>$(id).checked);$('recreationOn').checked=children.some(Boolean);$('recreationOn').indeterminate=children.some(Boolean)&&!children.every(Boolean);for(const id of layerIds)try{localStorage.setItem('bc-layer-'+id,$(id).checked?'on':'off');}catch(_){}const criteria=controls(),view=$('layersView').dataset.trailView;
    const visible=network.features.filter(f=>matches(f,criteria)&&visibleFeature(f,view));
    filtered={...network,features:visible};map.getSource('recreation')?.setData(filtered);
    const trails=$('recreationOn').checked,parking=$('parkingOn').checked||$('trailheadsOn').checked||$('destinationsOn').checked;
    for(const id of ['rec-halo','rec-lines','rec-labels'])if(map.getLayer(id))map.setLayoutProperty(id,'visibility',trails?'visible':'none');
    for(const id of ['rec-points','rec-point-labels'])if(map.getLayer(id))map.setLayoutProperty(id,'visibility',parking?'visible':'none');
    if(map.getLayer('destination-points'))for(const id of ['destination-points','destination-labels'])map.setLayoutProperty(id,'visibility',$('destinationsOn').checked?'visible':'none');
    syncScene();
    // Don't sort and rebuild the entire discovery list while its panel is hidden.
    if(!$('destinationsView').hidden)renderNearby();
    $('openFilters').innerHTML=uiIcon('sliders')+'Filters'+((+$('maxDistance').value<26||$('difficulty').value!=='any'||!$('includeUnrated').checked)?' •':'');
  }
  document.addEventListener('workspace-view-changed',({detail})=>{if(detail==='destinations')renderNearby();});
  function renderNearby(){
    const ft=$('featureType').value;
    const named=filtered.features.filter(f=>f.properties.name&&!f.properties.name.startsWith('Unnamed')&&!['Mapped parking','Ski lift','Trailhead','Ski area'].includes(f.properties.name)&&f.properties.category!=='destination'&&(ft==='all'||ft==='access'&&['parking','trailhead'].includes(f.properties.category)||f.properties.category===ft));
    named.sort((a,b)=>{const order={parking:0,trailhead:1,tour:2,piste:3,lift:4};return(order[a.properties.category]??5)-(order[b.properties.category]??5)||a.properties.name.localeCompare(b.properties.name);});
    $('nearbyList').innerHTML=named.slice(0,80).map((f,i)=>`<button class="destination-row" data-feature="${i}"><span class="destination-icon">${categoryBadgeHTML(f.properties)}</span><span class="zone-copy"><strong>${esc(f.properties.name)}</strong><small>${category(f.properties)}${f.properties.difficulty?' · '+esc(f.properties.difficulty):''}${f.properties.length_m?' · '+(f.properties.length_m/1609.344).toFixed(1)+' mi':''}</small></span><span class="chevron">›</span></button>`).join('')||'<p class="empty-state">No matching public features in the loaded area.</p>';
    $('nearbyList').querySelectorAll('button').forEach(b=>b.onclick=()=>showFeature(named[+b.dataset.feature],true));

  }
  function syncScene(){const scene=getScene();if(!scene)return;scene.onRecreationFeature=(f,coord)=>showFeature(f,false,coord);scene.onMapClick=pickCoordinate;scene.onWaypoint=p=>{if(picking)pickCoordinate(p.coord);else{setTab('plan');planUI?.show('stops');}};
    scene.previewTrail=(feature,coord)=>picking?null:TrailDetail.mount({feature,coord:coord||point(feature),scene,esc,loading:true});
    const role=$('layersView').dataset.trailView;
    scene.setRecreation?.({type:'FeatureCollection',features:[...boards.pins,...refs.visible(),...($('destinationsOn').checked&&$('activity').value!=='surf'?areas.features:[]),...($('surfOn')?.checked?surfSpots.features:[]),...waterSpots.features.filter(f=>$(waterLayers[f.properties.category]).checked),...filtered.features.filter(f=>f.properties.dataset!=='cpw').map(f=>{
      return (role==='bike'||role==='hiking')&&f.properties.category==='trail'&&markerRole(f.properties)!==role
        ?{...f,properties:{...f.properties,displayRole:role}}:f;
    })]});}
  function navigate(f){const c=point(f),scene=getScene();BCRegions.use(...c);if(scene)scene.lookAt(c[0],c[1],f.properties.category==='destination'?10000:4000,f.properties.name);else if(f.geometry.type==='LineString'){const b=new MapBounds();f.geometry.coordinates.forEach(c=>b.extend(c));map.fitBounds(b,{padding:matchMedia('(max-width:700px)').matches?{top:70,bottom:250,left:40,right:60}:{top:100,bottom:110,left:380,right:390},maxZoom:15,duration:700});}else map.flyTo({center:c,zoom:f.properties.category==='destination'?12:15,duration:850,padding:{left:matchMedia('(max-width:700px)').matches?0:280}});}
  function directions(c){const dest=encodeURIComponent(c[1]+','+c[0]);return `<div class="detail-links"><a aria-label="Directions with Google Maps" title="Google Maps directions" href="https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving" target="_blank" rel="noopener"><img src="/icons/brands/google-maps.png" alt=""></a><a aria-label="Directions with Apple Maps" title="Apple Maps directions" href="https://maps.apple.com/?daddr=${dest}&dirflg=d" target="_blank" rel="noopener"><img src="/icons/brands/apple-maps.png" alt=""></a><a aria-label="Directions with Waze" title="Waze directions" href="https://www.waze.com/ul?ll=${dest}&navigate=yes&utm_source=bc-mapping" target="_blank" rel="noopener"><img src="/icons/brands/waze.png" alt=""></a></div>`;}
  function accessFor(f){const coords=f.geometry.type==='Point'?f.geometry.coordinates:f.geometry.type==='LineString'?f.geometry.coordinates[0]:point(f);let selected=null,distance=100;for(const p of accessPoints){const d=RouteEngine.meters(coords,p.geometry.coordinates);if(d<distance){selected=p;distance=d;}}return selected;}
  function setPoint(f,which){remember();if(!aiCommitting&&$('interpretRoute').disabled){aiRun++;aiController?.abort();$('interpretRoute').disabled=false;}directLine=null;invalidateDraft();finishPicking();const c=point(f),p=f.properties,obj={id:p.id,name:p.name,coord:c,category:p.category,sourceId:p.sourceId};if(which==='start'){start=obj;$('routeStart').value=p.name;}else if(which==='via'){if(via.length>=64){notify('Up to 64 intermediate waypoints are supported.');return;}via.push(obj);}else{end=obj;$('routeEnd').value=p.name;}MapUI.close();document.dispatchEvent(new Event('detail-closed'));$('startSuggestions').hidden=$('endSuggestions').hidden=true;updateWaypoints();setTab('plan');}
  function showFeature(f,fly=false,clickedCoord){
    if(f.properties.category==='shared'){boards.show();return;}
    if(refs.has(f.properties)){refs.inspect(f,fly);return;}
    if(['start','end','via'].includes(picking)){
      if(clickedCoord&&['LineString','MultiLineString'].includes(f.geometry.type)){
        const coord=RouteEngine.onLine(f.geometry,clickedCoord);
        if(coord)f={...f,geometry:{type:'Point',coordinates:coord},properties:{...f.properties,sourceId:f.properties.node_ids||f.properties.dataset==='cpw'?f.properties.id:null}};
      }
      setPoint(f,picking);return;
    }
    if(picking==='descent'&&['tour','piste'].includes(f.properties.category)&&f.geometry.type==='LineString'){descent=f;$('routeDescent').value=f.properties.name;invalidateDraft();finishPicking();updateWaypoints();setTab('plan');return;}
    const fitWater=fly&&waterLayers[f.properties.category]&&getScene();
    if(fly&&!fitWater)navigate(f);
    const p=f.properties,c=clickedCoord||point(f),isArea=p.category==='destination',isLine=f.geometry.type==='LineString',hasLine=isLine||f.geometry.type==='MultiLineString',isParking=['parking','trailhead'].includes(p.category),access=isLine?accessFor(f):null,startCoord=access?.geometry.coordinates||(isLine?f.geometry.coordinates[0]:c);
    document.dispatchEvent(new CustomEvent('map-place-selected',{detail:f}));
    if(waterLayers[p.category]){MapUI.selectLocation(c,()=>getScene()?.onLocation?.(c,p.name,true));getScene()?.setSelectedFeature(null);}
    else if(!hasLine){MapUI.selectLocation(c);getScene()?.setSelectedFeature(null);getScene()?.onLocation?.(c,p.name,false);}
    let h=`<span class="pill-label">${esc(category(p))}</span><h2>${esc(p.name)}</h2>`;
    if(hasLine)h+=`<div class="feature-distance"><strong>${p.length_m?(p.length_m/1609.344).toFixed(2)+' mi':'—'}</strong><span>Mapped section${p.difficulty?' · '+esc(p.difficulty):''}</span></div>`;
    if(waterLayers[p.category])h='<div class="water-type">'+categoryBadgeHTML(p,28)+esc(category(p))+'</div><h2>'+esc(p.name)+'</h2><p class="small">Mapped location only. Access, swimming conditions and water temperature are unverified.</p>';
    if(p.description)h+=`<p class="small">${esc(p.description)}</p>`;
    if(isArea)h+='<button id="loadAreaDetails" class="feature-action">'+uiIcon('discover')+' Explore this area</button>';
    if(isLine&&(['private','no'].includes(p.access)||p.category==='trail'&&p.foot==='no'))h+='<p class="small">Walking access is restricted in this source.</p>';
    else if(isLine&&p.category!=='lift')h+=`<button id="quickPlanTrail" class="feature-action">${uiIcon('route')} Plan this ${p.category==='piste'||p.category==='tour'?'ski line':'trail'}</button>`;
    h+=`<div class="feature-actions-secondary"><button id="saveFeature">${uiIcon('pin')}${saved.some(x=>x.properties.id===p.id)?'Saved':'Save'}</button><button id="featureWeather">${uiIcon('weather')}Weather</button>${!isArea?'<button id="featureRouteActions">'+uiIcon('more')+'More</button>':''}</div>`;
    if(isLine||isParking)h+=`<div class="directions-title">Directions to ${isParking?esc(p.category):access?'mapped access':'the section start'}</div>${access?'<p class="small">'+esc(access.properties.name)+'</p>':''}${directions(startCoord)}${!isParking&&!access?'<p class="small">Parking is not mapped at this endpoint. Verify road access before driving.</p>':''}`;
    if(!isLine&&!isParking)h+=directions(c);
    h+='<div id="featureEnrichment"></div>';
    const officialMap=p.official_map_url||({'Breckenridge':'https://www.breckenridge.com/the-mountain/about-the-mountain/trail-map','Copper Mountain':'https://www.coppercolorado.com/the-mountain/trail-area-maps/winter-trail-map/'})[p.name];if(isArea&&officialMap)h+=`<a class="provider-link" href="${officialMap}" target="_blank" rel="noopener">Official resort trail maps ${uiIcon('external')}</a>`;
    const fc=getForecast(),zones=fc?.features.filter(z=>RouteEngine.inFeature(c,z))||[];
    let selectedZone; if(zones.length){const z=zones.reduce((a,b)=>+a.properties.danger_level>+b.properties.danger_level?a:b),level=+z.properties.danger_level;selectedZone=z;h+=`<button id="openFeatureForecast" class="forecast-link">${uiIcon('shield')}<span>Regional avalanche forecast<small>${esc(({1:'1 · Low',2:'2 · Moderate',3:'3 · Considerable',4:'4 · High',5:'5 · Extreme'})[level]||'No rating')} · ${esc(z.properties.forecast_day||fc.day)}</small></span>${uiIcon('chevronRight')}</button>`;}
    h+=`<details class="detail-section"><summary>Access & source details</summary>${p.location_accuracy?'<p>'+esc(p.location_accuracy)+'</p>':''}<div class="feature-facts"><div><small>Access</small><strong>${esc(p.access||'Not documented')}</strong></div><div><small>Winter access</small><strong>${esc(p.winter_service||'Unverified')}</strong></div>${p.fee?'<div><small>Fee</small><strong>'+esc(p.fee)+'</strong></div>':''}${p.opening_hours?'<div><small>Hours</small><strong>'+esc(p.opening_hours)+'</strong></div>':''}</div><p>Public mapping does not confirm trail status, seasonal access or slope safety.</p></details><p class="feature-source"><a href="${esc(p.source_url)}" target="_blank" rel="noopener">${esc(p.source||'OpenStreetMap')} ${uiIcon('external')}</a>${network.fetched_at&&!isArea&&!waterLayers[p.category]?'<br>Downloaded '+esc(new Date(network.fetched_at).toLocaleDateString()):''}</p>`;
    $('detailBody').innerHTML=h;
    if(hasLine)TrailDetail.mount({feature:f,scene:getScene(),coord:c,esc});
    else{
      if(waterLayers[p.category]){
        const body=$('detailBody'),card=document.createElement('article');
        card.className='trail-card water-card';
        card.append(...body.children);
        const access=card.querySelector('.detail-section');
        access.className='trail-more';
        access.querySelector('summary').textContent='Directions, access & source';
        access.querySelector('summary').after(card.querySelector('.detail-links'));
        access.append(card.querySelector('.feature-source'));
        body.append(card);
      }
      MapUI.open('detail');
      if(fitWater){BCRegions.use(...c);fitWater.fitCoordinates([c]);}
    }
    $('detail').scrollTop=0;
    $('featureWeather').onclick=()=>getScene()?.onLocation?.(c,p.name,true);
    $('saveFeature').onclick=()=>{const found=saved.some(x=>x.properties.id===p.id),next=found?saved.filter(x=>x.properties.id!==p.id):[...saved,{...f,properties:{...p,region:p.region||BCRegions.forCoordinate(point(f)).id}}];if(persistPlaces(next))$('saveFeature').innerHTML=uiIcon('pin')+(found?'Save':'Saved');};
    if($('featureRouteActions'))$('featureRouteActions').onclick=()=>openActionMenu($('featureRouteActions'),[{label:'Use as start',icon:'pin',tone:'waypoint',onSelect:()=>setPoint(f,'start')},{label:'Use as destination',icon:'flag',tone:'route',onSelect:()=>setPoint(f,'end')},...(isLine&&['piste','tour'].includes(p.category)?[{label:'Use as descent',icon:'descent',tone:'route',onSelect:()=>{descent=f;$('routeDescent').value=p.name;invalidateDraft();finishPicking();updateWaypoints();MapUI.close();setTab('plan');}}]:[])]);
    if($('loadAreaDetails'))$('loadAreaDetails').onclick=()=>{navigate(f);MapUI.close();setTab('destinations');const[x,y]=point(f);loadBounds([x-.07,y-.05,x+.07,y+.05]);};
    if($('quickPlanTrail'))$('quickPlanTrail').onclick=async()=>{
      if(['no','private'].includes(p.access)||p.foot==='no'&&p.category==='trail'){notify('This source does not permit public walking access.');return;}
      const coords=f.geometry.coordinates,endpoint=(coord,label)=>({...f,geometry:{type:'Point',coordinates:coord},properties:{...p,id:p.id+'-'+label,name:p.name+' · '+label,category:'trail'}});
      setPoint(access||endpoint(coords[0],'start'),'start');setPoint(endpoint(coords[coords.length-1],'finish'),'end');directLine=f;via=[];MapUI.close();setTab('plan');await $('buildRoute').onclick();loadEnrichment(p.name,c,activeArea);
    };
    if($('openFeatureForecast'))$('openFeatureForecast').onclick=()=>document.dispatchEvent(new CustomEvent('open-zone',{detail:selectedZone.properties}));
    if(p.category==='surf'&&typeof SurfForecast!=='undefined')SurfForecast.mount(f);
    if(!hasLine&&!waterLayers[p.category]&&(p.category!=='surf'||p.region==='oregon'))PlaceReports.mount({name:p.name,coord:point(f),kind:p.category||'place'});
  }
  function closeFeature(){getScene()?.setSelectedFeature(null);}
  document.addEventListener('place-context-change',()=>{if(!$('detailBody').querySelector('.trail-card'))closeFeature();});
  $('closeDetail').addEventListener('click',closeFeature);document.addEventListener('detail-closed',closeFeature);

  document.addEventListener('open-cpw-feature',({detail:feature})=>showFeature(feature,true));
  document.addEventListener('open-recent-place',({detail:f})=>{const original=[...refs.camp,...areas.features,...surfSpots.features,...waterSpots.features,...network.features].find(x=>x.properties.id===f.properties.id);showFeature(original||f,true);});
  function persistPlaces(next){try{localStorage.setItem('bc-saved',JSON.stringify(next));saved=next;renderSaved();return true;}catch(_){notify('Your browser could not save this place.');return false;}}
  function openSavedPlace(feature){showFeature(feature,true);}
  function routeDownload(record){try{const url=URL.createObjectURL(new Blob([SavedRouteStore.gpx(record)],{type:'application/gpx+xml'})),a=document.createElement('a');a.href=url;a.download=record.name.replace(/[^a-z0-9]+/gi,'-').slice(0,80)+'.gpx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){notify(error.message);}}
  function savedHazards(legs,record={}){const parts=legs.map(line=>RouteEngine.hazards(line,getForecast())),zones=new Map();for(const h of parts)for(const z of h.zones){const id=String(z.id??z.zone_id??z.name),old=zones.get(id);zones.set(id,old?{...z,length_m:old.length_m+z.length_m}:z);}return{type:'FeatureCollection',features:parts.flatMap((h,i)=>h.features.map(f=>({...f,properties:{...f.properties,leg:record.descent&&i===legs.length-1?'descent':'approach',leg_index:i,leg_name:record.itinerary?.legs?.[i]?.name||'Leg '+(i+1)}}))),zones:[...zones.values()],uncovered_m:parts.reduce((n,h)=>n+h.uncovered_m,0)};}
  function openSavedRoute(record){
    if(!record)return;past.length=future.length=0;BCRegions.select(record.region);
    aiRun++;aiController?.abort();controller?.abort();clearPlanningRoute();activeSavedRouteId=record.id;tripIntent={days:record.trip_days||null,overnight_queries:(record.via||[]).filter(p=>p.overnight).map(p=>p.name)};start=record.start;end=record.end;via=record.via;descent=record.descent||null;directLine=record.directLine||null;
    $('routeStart').value=start.name;$('routeEnd').value=end.name;$('routeDescent').value=descent?.properties?.name||'';$('routeActivity').value=record.activity||'hike';
    if(Array.isArray(record.source_features)){const features=new Map(network.features.map(f=>[f.properties.id,f]));for(const f of record.source_features)if(f?.properties?.id&&f.geometry&&!features.has(f.properties.id))features.set(f.properties.id,f);network={...network,features:[...features.values()]};}
    const hazards=savedHazards(record.legs,record);lastRoute={...record,saved_id:record.id,hazards,day:getForecast()?.day,coordinates:record.legs.flat()};updateWaypoints();showDock(lastRoute);$('dockTitle').textContent=record.name;map.getSource('plannedRoute')?.setData(hazards);getScene()?.setRoute?.(hazards);MapUI.close();setTab('plan');fitPlan();planUI?.results();
    $('routeSummary').innerHTML='<h3>'+esc(record.name)+'</h3><p>'+(record.length_m/1609.344).toFixed(2)+' mi · saved route</p><div class="row"><button id="downloadSavedGpx">Export GPX</button></div><p class="small" id="savedRouteForecast">Regional forecast: '+esc(getForecast()?.day||'Unavailable')+'</p><details class="detail-section"><summary>Route details</summary><p>Saved '+esc(new Date(record.updated_at).toLocaleDateString())+'. Edit waypoints above, then build to update the route.</p></details>';
    $('downloadSavedGpx').onclick=()=>routeDownload(record);
    const profile=record.profile;
    if(Array.isArray(profile)&&profile.length===4&&Array.isArray(profile[0])&&Array.isArray(profile[1])&&profile[0].length===profile[1].length&&profile[0].every((group,i)=>Array.isArray(group)&&Array.isArray(profile[1][i])&&group.length===profile[1][i].length&&group.every(SavedRouteStore.validCoordinate)&&profile[1][i].every(v=>v===null||Number.isFinite(v)))&&Number.isFinite(profile[2])&&Number.isFinite(profile[3]))drawProfile(...profile);
    else $('profileChart').innerHTML='<span class="profile-loading">Build this route to refresh elevation.</span>';
    apply();planUI?.results();$('saveRoute').textContent='Save changes';
  }
  function saveCurrentRoute(){
    if(!lastRoute){notify('Build a mapped route first.');return;}
    const old=activeSavedRouteId?routeStore.get(activeSavedRouteId):null;
    try{const record=routeStore.put({version:1,id:activeSavedRouteId||undefined,name:old?.name||$('dockTitle').textContent||start.name+' to '+end.name,region:BCRegions.forCoordinate(start.coord).id,activity:$('routeActivity').value,start,end,via,descent,directLine,legs:lastRoute.legs,length_m:lastRoute.length_m,start_gap_m:lastRoute.start_gap_m||0,end_gap_m:lastRoute.end_gap_m||0,source_features:lastRoute.source_features||[],profile:profileData,forecast_day:lastRoute.day,itinerary:lastRoute.itinerary||old?.itinerary,leg_metadata:lastRoute.leg_metadata||old?.leg_metadata,trip_days:lastRoute.trip_days||old?.trip_days});activeSavedRouteId=record.id;lastRoute.saved_id=record.id;$('saveRoute').textContent='Saved';setLibraryTab('routes');notify('Route saved');}catch(error){notify(error.message);}
  }
  $('saveRoute').onclick=saveCurrentRoute;$('saveRouteQuick').onclick=saveCurrentRoute;
  function setLibraryTab(tab){libraryTab=tab;$('savedPlacesTab').setAttribute('aria-pressed',String(tab==='places'));$('savedRoutesTab').setAttribute('aria-pressed',String(tab==='routes'));$('savedPlaces').hidden=tab!=='places';$('savedRoutes').hidden=tab!=='routes';renderSaved();}
  function renderSaved(){
    const q=($('savedSearch')?.value||'').trim().toLowerCase(),routes=routeStore.list();$('savedCount').textContent=saved.length+routes.length;
    const places=saved.filter(f=>f?.properties?.name&&f.geometry&&f.properties.name.toLowerCase().includes(q));
    $('savedPlaces').innerHTML=places.length?places.map((f,i)=>'<div class="saved-library-row"><button class="saved-library-open" data-saved="'+i+'">'+categoryBadgeHTML(f.properties)+'<span class="saved-library-copy"><strong>'+esc(f.properties.name)+'</strong><small>'+esc(category(f.properties))+'</small></span></button><button class="saved-library-more" data-place-more="'+i+'" aria-label="More actions for '+esc(f.properties.name)+'">'+uiIcon('more')+'</button></div>').join(''):'<div class="saved-library-empty">'+uiIcon('pin')+'<strong>'+(q?'No matching places':'Keep your places together')+'</strong>'+(q?'Try another name.':'Save an area, resort, trail or access point from its place card.')+'</div>';
    $('savedPlaces').querySelectorAll('[data-saved]').forEach(button=>button.onclick=()=>openSavedPlace(places[+button.dataset.saved]));
    $('savedPlaces').querySelectorAll('[data-place-more]').forEach(button=>button.onclick=()=>{const f=places[+button.dataset.placeMore];openActionMenu(button,[{label:'Open place',icon:'pin',onSelect:()=>openSavedPlace(f)},{label:'Remove from saved',icon:'trash',onSelect:()=>persistPlaces(saved.filter(p=>p.properties.id!==f.properties.id))}]);});
    const shown=routes.filter(r=>r.name.toLowerCase().includes(q));$('savedRoutes').innerHTML=routeStore.problem?'<p class="saved-library-empty">'+esc(routeStore.problem)+'</p>':shown.length?shown.map((r,i)=>'<div class="saved-library-row"><button class="saved-library-open" data-route="'+i+'"><span class="saved-route-symbol">'+uiIcon('route')+'</span><span class="saved-library-copy"><strong>'+esc(r.name)+'</strong><small>'+(r.length_m/1609.344).toFixed(1)+' mi · '+esc(r.region==='oregon'?'Oregon':'Colorado')+'</small></span></button><button class="saved-library-more" data-route-more="'+i+'" aria-label="More actions for '+esc(r.name)+'">'+uiIcon('more')+'</button></div>').join(''):'<div class="saved-library-empty">'+uiIcon('route')+'<strong>'+(q?'No matching routes':'Your next trip starts here')+'</strong>'+(q?'Try another name.':'Build a route, save it, and return to your waypoints anytime.')+'</div>';
    $('savedRoutes').querySelectorAll('[data-route]').forEach(button=>button.onclick=()=>openSavedRoute(shown[+button.dataset.route]));
    $('savedRoutes').querySelectorAll('[data-route-more]').forEach(button=>button.onclick=()=>{const route=shown[+button.dataset.routeMore];openActionMenu(button,[{label:'Open route',icon:'route',onSelect:()=>openSavedRoute(route)},{label:'Rename',icon:'sliders',onSelect:()=>{renameRouteId=route.id;$('savedRouteNameForm').hidden=false;$('savedRouteName').value=route.name;$('savedRouteName').focus();}},{label:'Export GPX',icon:'download',onSelect:()=>routeDownload(route)},{label:'Remove from saved',icon:'trash',onSelect:()=>{try{routeStore.remove(route.id);if(activeSavedRouteId===route.id)activeSavedRouteId=null;renderSaved();notify('Route removed from saved');}catch(error){notify(error.message);}}}]);});
  }
  $('savedSearch').oninput=renderSaved;$('savedPlacesTab').onclick=()=>setLibraryTab('places');$('savedRoutesTab').onclick=()=>setLibraryTab('routes');
  $('savedRouteNameForm').onsubmit=event=>{event.preventDefault();try{routeStore.rename(renameRouteId,$('savedRouteName').value);$('savedRouteNameForm').hidden=true;renameRouteId=null;renderSaved();}catch(error){notify(error.message);}};
  function installLayers(){
    map.addSource('destinations',{type:'geojson',data:areas,attribution:'© OpenStreetMap contributors (ODbL)'});
    map.addLayer({id:'destination-points',type:'circle',source:'destinations',paint:{'circle-radius':7,'circle-color':'#7946ad','circle-stroke-color':'#fff','circle-stroke-width':2}});
    map.addLayer({id:'destination-labels',type:'symbol',source:'destinations',minzoom:7.5,layout:{'text-field':['get','name'],'text-font':['Open Sans Semibold'],'text-size':12,'text-offset':[0,1.5],'text-anchor':'top'},paint:{'text-color':'#643790','text-halo-color':'#fff','text-halo-width':1.5}});
    map.addSource('recreation',{type:'geojson',data:network,attribution:'© OpenStreetMap contributors (ODbL)'});
    const lineFilter=['==',['geometry-type'],'LineString'];
    map.addLayer({id:'rec-halo',type:'line',source:'recreation',minzoom:10,filter:lineFilter,paint:{'line-color':'#fff','line-width':['interpolate',['linear'],['zoom'],10,2.5,15,5.5],'line-opacity':.9}});
    map.addLayer({id:'rec-lines',type:'line',source:'recreation',minzoom:10,filter:lineFilter,paint:{'line-color':['case',['==',['get','category'],'lift'],'#c94865',['==',['get','category'],'tour'],'#9347b3',['==',['get','category'],'trail'],'#858c90',['match',['get','difficulty'],'novice','#3c9b53','easy','#3c9b53','intermediate','#1676d2','advanced','#242a35','expert','#8c3f95','freeride','#9a4db3','extreme','#542866','#858c90']],'line-width':['interpolate',['linear'],['zoom'],10,1,15,3]}});
    map.addLayer({id:'rec-labels',type:'symbol',source:'recreation',minzoom:13,filter:['all',lineFilter,['!=',['get','category'],'trail']],layout:{'symbol-placement':'line','text-field':['get','name'],'text-size':10,'text-font':['Open Sans Semibold'],'text-max-angle':35},paint:{'text-color':'#303340','text-halo-color':'#fff','text-halo-width':1.2}});
    map.addLayer({id:'rec-points',type:'circle',source:'recreation',minzoom:11,filter:['==',['geometry-type'],'Point'],paint:{'circle-radius':6,'circle-color':['match',['get','category'],'parking','#007aff','trailhead','#465269','#7b45ac'],'circle-stroke-width':2,'circle-stroke-color':'#fff'}});
    map.addLayer({id:'rec-point-labels',type:'symbol',source:'recreation',minzoom:13,filter:['==',['geometry-type'],'Point'],layout:{'text-field':['case',['==',['get','category'],'parking'],'P',['==',['get','category'],'trailhead'],'TH',['get','name']],'text-size':10,'text-font':['Open Sans Semibold'],'text-offset':[0,1.2],'text-anchor':'top'},paint:{'text-color':'#1c4476','text-halo-color':'#fff','text-halo-width':1.5}});
    map.addSource('plannedRoute',{type:'geojson',data:empty()});
    map.addLayer({id:'route-halo',type:'line',source:'plannedRoute',paint:{'line-color':'#fff','line-width':9}});
    map.addLayer({id:'route-line',type:'line',source:'plannedRoute',paint:{'line-color':['match',['get','danger_level'],1,'#50B848',2,'#c0aa00',3,'#F7941E',4,'#ED1C24',5,'#231F20','#007aff'],'line-width':5}});
    for(const layer of ['destination-points','rec-lines','rec-points']){map.on('mouseenter',layer,()=>map.getCanvas().style.cursor='pointer');map.on('mouseleave',layer,()=>map.getCanvas().style.cursor='');map.on('click',layer,e=>{const id=e.features[0].properties.id;const f=[...areas.features,...network.features].find(f=>f.properties.id===id);if(f)showFeature(f);});}
    map.on('click',e=>{if(picking&&picking!=='descent')pickCoordinate([e.lngLat.lng,e.lngLat.lat]);});
    apply();
  }
  async function metroTrails([x,y],signal){
    if(x< -122.915||x> -122.695||y<45.41||y>45.56)return null;
    const url='/data/oregon/metro-trails.geojson';
    if(loadedViews.has(url))return loadedViews.get(url);
    try{
      const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])});
      if(!response.ok)return null;
      const fc=await response.json();
      if(signal.aborted||!fc.features?.length)return null;
      loadedViews.set(url,fc);mergeNetworks(fc);apply();
      return fc;
    }catch(e){if(signal.aborted)throw e;return null;}
  }
  async function loadBounds(bounds,{strict=false}={}){
    bounds=BCRegions.clip(bounds);const viewKey=bounds.map(x=>x.toFixed(4)).join(',');
    if(controller)controller.abort();controller=new AbortController();const serial=++requestSerial,signal=controller.signal;
    $('recreationStatus').textContent='Loading public trails and parking…';$('loadNearby').disabled=true;if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.set({id:'recreation',label:'Trails & ski areas',phase:'fetching'});
    try{let fc=loadedViews.get(viewKey)||await LayerViews.find('recreation-v1',bounds,'source');if(!fc){const r=await fetch('/api/recreation?bbox='+viewKey,{signal:strict?AbortSignal.any([signal,AbortSignal.timeout(12000)]):signal});fc=await r.json();if(!r.ok)throw new Error(fc.error||'Public trail data could not load.');if(!fc.stale&&!fc.warnings?.length)void LayerViews.put('recreation-v1',bounds,'source',fc);}if(serial!==requestSerial||signal.aborted)return;loadedViews.delete(viewKey);loadedViews.set(viewKey,fc);while(loadedViews.size>6)loadedViews.delete(loadedViews.keys().next().value);mergeNetworks(fc);apply();$('recreationStatus').textContent=`${fc.features.length.toLocaleString()} mapped features · ${new Date(fc.fetched_at).toLocaleDateString()}${fc.stale?' · saved data':''}`;if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.finish('recreation');return fc;}
    catch(e){if(e.name==='AbortError')return;if(e.name==='TimeoutError')e=new Error('Trail data took too long. Retry or choose another area.');if(serial===requestSerial&&typeof LayerLoadProgress!=='undefined')LayerLoadProgress.set({id:'recreation',label:'Trails & ski areas',phase:'error',message:e.message});if(serial===requestSerial)$('recreationStatus').textContent=e.message;if(strict)throw e;}
    finally{if(serial===requestSerial){$('loadNearby').disabled=false;if(typeof LayerLoadProgress!=='undefined'&&controller.signal.aborted)LayerLoadProgress.cancel('recreation');}}
  }
  document.addEventListener('load-public-nearby',({detail:{coord}})=>{MapUI.close();setTab('destinations');$('featureType').value='all';loadBounds([coord[0]-.07,coord[1]-.05,coord[0]+.07,coord[1]+.05]);document.dispatchEvent(new CustomEvent('public-layers-nearby',{detail:{coord}}));});
  $('loadNearby').onclick=()=>{const scene=getScene();if(scene?.center){const {lng,lat}=scene.center;loadBounds([lng-.07,lat-.05,lng+.07,lat+.05]);}else{const b=map.getBounds();loadBounds([b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]);}};
  document.addEventListener('trail-view-change',()=>{
    if(getScene()?.selectedFeature)MapUI.close();
    if($('layersView').dataset.trailView){
      if($('activity').value!=='all'){$('activity').value='all';$('activity').dispatchEvent(new Event('change'));return;}
      $('featureType').value='all';
    }
    apply();
  });
  BCRegions.read('/data/water.geojson','low').then(data=>{
    waterSpots=data;syncScene();
    for(const [category,id] of Object.entries(waterLayers)){
      const places=data.features.filter(f=>f.properties.category===category);
      const browse=document.createElement('button');
      browse.className='browse-water';browse.type='button';
      browse.textContent=places.length+' ›';
      browse.setAttribute('aria-label','Browse '+places.length+' '+document.querySelector('label[for="'+id+'"]').textContent.toLowerCase());
      browse.onclick=()=>{
        const group=$('layer-places'),list=$('layerList'),center=getScene()?.center;
        const origin=center?[center.lng,center.lat]:BCRegions.current.center;
        const entries=places.map(f=>({f,d:RouteEngine.meters(origin,point(f))})).sort((a,b)=>a.d-b.d);
        const results=document.createElement('div');results.id='waterResults';
        results.innerHTML='<button class="back-to-places">‹ Places</button><h3>Nearest to map center</h3>'+entries.map(({f,d},i)=>
          '<button class="water-site" data-site="'+i+'">'+categoryBadgeHTML(f.properties,24)+'<span>'+esc(f.properties.name)+'<small>'+esc(BCRegions.forCoordinate(point(f)).name)+' · '+(d/1609.344).toFixed(1)+' mi</small></span></button>').join('');
        group.hidden=true;group.after(results);list.scrollTop=0;
        const back=results.firstElementChild;
        back.onclick=()=>{results.remove();group.hidden=false;list.scrollTop=0;browse.focus({preventScroll:true});};
        back.focus({preventScroll:true});
        results.querySelectorAll('[data-site]').forEach(b=>b.onclick=()=>{
          if(!$(id).checked)$(id).click();
          showFeature(entries[Number(b.dataset.site)].f,true);
        });
      };
      $(id).before(browse);
    }
  }).catch(()=>{
    const message=document.createElement('p');message.textContent='Water locations unavailable.';$('swimOn').closest('.layer-row').after(message);
  });
  $('featureType').onchange=apply;$('activity').onchange=()=>{if($('activity').value==='ski')$('featureType').value='tour';else if($('activity').value==='resort')$('featureType').value='piste';else if(['hike','bike','backpack','offroad'].includes($('activity').value))$('featureType').value='trail';else $('featureType').value='all';apply();};$('recreationOn').onchange=()=>{for(const id of trailLayers)$(id).checked=$('recreationOn').checked;apply();};

  for(const id of layerIds){$(id).dataset.localRecreation='true';try{const v=localStorage.getItem('bc-layer-'+id)??(['bikeTrailsOn','tracksOn','campOn','climbOn'].includes(id)?localStorage.getItem('bc-layer-trailsOn'):null);if(v!==null)$(id).checked=v==='on';}catch(_){}$(id).onchange=apply;}
  $('resetLayers').addEventListener('click',()=>{for(const id of layerIds)$(id).checked=$(id).defaultChecked;
    if(getScene()?.selectedFeature)MapUI.close();
    if($('activity').value!=='all'){$('activity').value='all';$('activity').dispatchEvent(new Event('change'));}
    else apply();});
  $('openFilters').onclick=()=>{MapUI.close();$('filterDialog').showModal();};$('closeFilters').onclick=()=>$('filterDialog').close();$('applyFilters').onclick=()=>{apply();$('filterDialog').close();};
  $('maxDistance').oninput=()=>$('maxDistanceValue').value=+$('maxDistance').value===26?'Any':$('maxDistance').value+' mi';
  $('resetFilters').onclick=()=>{$('maxDistance').value=26;$('maxDistanceValue').value='Any';$('difficulty').value='any';$('includeUnrated').checked=true;apply();};
  function allCandidates(){const list=[...saved.filter(f=>f.geometry.type==='Point'&&f.properties.category!=='dispersed'),...areas.features,...surfSpots.features,...waterSpots.features,...network.features].filter(f=>!f.properties.name.startsWith('Unnamed'));
    // Peaks come from the bundled OSM dataset, never model-generated coordinates.
    return [...new Map(list.map(f=>[f.properties.id,f])).values()].map(f=>({id:f.properties.id,name:f.properties.name,kind:category(f.properties),feature:f}));
  }
  let toastTimer;
  function notify(message){let el=$('appToast');if(!el){el=document.createElement('div');el.id='appToast';el.role='status';document.body.append(el);}el.textContent=message;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,4000);}
  document.addEventListener('search-action',({detail:{action,feature:f}})=>{
    const p=f.properties,isArea=['dispersed','destination','zone','resort'].includes(p.category);
    if(action==='save'){
      const normalized={...f,properties:{...p,source:p.source||'Public map data',source_url:p.source_url||p.link||'https://www.openstreetmap.org/'}};
      if(!saved.some(x=>x.properties.id===p.id)&&!persistPlaces([...saved,{...normalized,properties:{...normalized.properties,region:BCRegions.forCoordinate(point(normalized)).id}}]))return;setLibraryTab('places');navigate(f);notify('Saved '+p.name);return;
    }
    if(action==='route'){
      $('clearRoute').click();navigate(f);setTab('plan');
      if(isArea){const c=point(f);loadBounds([c[0]-.07,c[1]-.05,c[0]+.07,c[1]+.05]);beginPicking('start');notify('Choose a precise start or parking place in '+p.name);}
      else if(['parking','trailhead'].includes(p.category)){setPoint(f,'start');beginPicking('end');}
      else{setPoint(f,'end');beginPicking('start');}return;
    }
    if(action==='waypoint'){
      if(isArea){navigate(f);const c=point(f);loadBounds([c[0]-.07,c[1]-.05,c[0]+.07,c[1]+.05]);beginPicking('via');notify('Choose a precise waypoint in '+p.name);}
      else{setPoint(f,!start?'start':!end?'end':'via');notify('Added '+p.name+' to your route');}
    }
  });
  let peaks=[];window.bcPeaksData.then(fc=>{peaks=fc.features.map((f,i)=>({...f,properties:{...f.properties,id:'peak-'+i,category:'peak',source:'OpenStreetMap contributors',source_url:'https://www.openstreetmap.org/'}}));}).catch(()=>{});
  window.bcSearchPlaces=q=>[...refs.camp,...areas.features,...surfSpots.features,...waterSpots.features,...network.features,...(getForecast()?.features||[]).map((f,i)=>({...f,properties:{...f.properties,id:'zone-'+i,category:'zone'}}))].filter(f=>f.properties.name.toLowerCase().includes(q)&&!f.properties.name.startsWith('Unnamed')).slice(0,12).map(f=>({name:f.properties.name,feature:f,subtitle:category(f.properties)+(f.properties.category==='surf'?' · '+SurfForecast.region(f):''),onSelect:()=>{if(f.properties.category==='zone')document.dispatchEvent(new CustomEvent('open-zone',{detail:f.properties}));else showFeature(f,true);}}));
  SwellMap.init({getScene,notify});
  if(typeof SurfForecast!=='undefined')SurfForecast.initDirectory({onSelect:f=>showFeature(f,true),onChange:syncScene}).then(fc=>{surfSpots=fc;syncScene();}).catch(()=>{});
  document.addEventListener('open-researched-place',({detail:f})=>{const local=[...areas.features,...surfSpots.features,...waterSpots.features,...network.features,...peaks].find(x=>x.properties.id===f.properties.id||x.properties.name===f.properties.name&&RouteEngine.meters(point(x),point(f))<100);const agency=window.bcSearchAgencyPlaces?.(f.properties.name).find(x=>x.feature?.properties?.id===f.properties.id);if(agency?.onSelect)agency.onSelect();else showFeature(local||f,true);});
  document.addEventListener('surf-coast-view',({detail:coords})=>{const scene=getScene();if(scene)scene.fitCoordinates(coords);else map.fitBounds(new MapBounds(coords),{padding:80});});
  let providerName='AI';
  async function refreshAIConfig(){
    const c=await BCRegions.config();aiEnabled=c.ai_enabled;providerName=c.ai_provider_name||'AI';
    $('aiConnectionLabel').textContent=aiEnabled?providerName+' · How it works':'Local commands';
    const describe=document.querySelector('.plan-describe');if(describe)describe.textContent=aiEnabled?'Ask '+providerName:'Describe route';
    $('aiConnection').classList.toggle('connected',aiEnabled);$('aiConnection').classList.remove('unavailable');
    $('aiConnection').title=aiEnabled?providerName+' key configured':('AI not configured');
    $('aiStatus').classList.remove('ai-error');
    $('aiStatus').textContent=aiEnabled?providerName+' configured. Complex requests send your prompt, activity and place names. Paths come from map data.':'AI is not connected. Basic “from [name] to [name]” matching works locally. Add GEMINI_API_KEY to secrets.env to enable Gemini.';
  }
  refreshAIConfig().catch(()=>$('aiStatus').textContent='Server configuration unavailable. Restart the Python server.');
  const stageNames=['Understand','Find place','Load trails','Trace route','Read terrain'];
  function planProgress(step,label,note='',state='working'){
    const el=$('aiProgress');el.hidden=false;el.className='ai-progress '+state;
    $('progressTitle').textContent=label;$('progressNote').textContent=note;
    $('progressSteps').innerHTML=stageNames.map((name,i)=>`<li class="${i<step?'done':i===step?'current':''}"><span>${i<step?uiIcon('check'):i+1}</span>${name}</li>`).join('');
    $('routeProgressMap').hidden=state!=='working';$('mapProgressText').textContent=label;
    $('cancelAI').hidden=state!=='working';$('planView').setAttribute('aria-busy',String(state==='working'));
  }
  $('cancelAI').onclick=()=>{manualJob?.abort();aiRun++;aiController?.abort();controller?.abort();$('interpretRoute').disabled=false;routeSerial++;if(typeof RouteJobs!=='undefined')RouteJobs.cancel();$('buildRoute').disabled=false;getScene()?.setRoute?.(lastRoute?.hazards||empty());map.getSource('plannedRoute')?.setData(lastRoute?.hazards||empty());planProgress(0,'Planning cancelled','Change your request and try again.','error');};
  function clearPlanningRoute(){tripIntent=null;activeSavedRouteId=null;loadEnrichment.serial++;invalidateDraft();finishPicking();start=end=descent=null;via=[];directLine=null;$('routeStart').value=$('routeEnd').value=$('routeDescent').value='';updateWaypoints();$('routeOptions').innerHTML='';$('routeEnrichment').innerHTML='';}
  async function aiRequest(body,signal){const r=await fetch('/api/route-intent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,region:BCRegions.current.id}),signal});const data=await r.json();if(!r.ok)throw new Error(data.error||'Planning service unavailable.');return data;}
  function asFeature(place,id){return {type:'Feature',geometry:{type:'Point',coordinates:place.coord},properties:{id,name:place.name,sourceId:place.sourceId,category:'selected',source:place.source,source_url:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(place.coord[1]+','+place.coord[0])}};}
  function findLocal(query){if(!query)return null;const q=query.toLowerCase().trim(),candidates=[...allCandidates(),...peaks.map(f=>({feature:f,name:f.properties.name}))];let matches=candidates.filter(c=>c.name.toLowerCase()===q);if(!matches.length)matches=candidates.filter(c=>c.name.toLowerCase().includes(q));return matches.length===1?matches[0].feature:null;}
  function showChoices(options,intent){
    const el=$('routeOptions');el.replaceChildren();
    const heading=document.createElement('h3');heading.className='choice-heading';heading.textContent='Out & back · '+intent.area_query;el.append(heading);
    planProgress(5,'Choose an out & back','Sorted by nearby access and distance to your target.','complete');
    for(const option of options){
      const button=document.createElement('button');button.className='route-preview';
      const coords=option.pieces[0].coordinates,x=coords.map(c=>c[0]*Math.cos(coords[0][1]*Math.PI/180)),y=coords.map(c=>-c[1]);
      const west=Math.min(...x),north=Math.min(...y),scale=50/Math.max(Math.max(...x)-west,Math.max(...y)-north,1e-7);
      const path=x.map((v,i)=>((v-west)*scale+5).toFixed(1)+','+((y[i]-north)*scale+5).toFixed(1));
      button.innerHTML='<svg viewBox="0 0 60 60" aria-hidden="true"><polyline stroke="currentColor" stroke-linejoin="round" stroke-width="3" fill="none" points="'+path.join(' ')+'"/></svg><span><strong>'+esc(option.name)+'</strong><small>'+(option.length_m/1609.344).toFixed(1)+' mi · '+(option.parking_mapped?Math.round(option.access_m)+' m access gap':'Trail endpoint')+'</small></span>';
      button.onclick=()=>chooseDiscovery(option,intent);el.append(button);
    }
    const stamp=options.find(o=>o.snapshot)?.snapshot;
    const note=document.createElement('small');note.className='route-source';
    note.textContent='© OpenStreetMap contributors'+(stamp?' · '+stamp:'')+' · Check access and closures.';
    el.append(note);planUI.results();
  }
  async function chooseDiscovery(option,intent){
    remember();clearPlanningRoute();tripIntent=intent;$('routeActivity').value=intent.activity;
    aiCommitting=true;try{setPoint(option.start,'start');setPoint(option.start,'end');}finally{aiCommitting=false;}via=[{id:option.turnaround.properties.id,name:option.turnaround.properties.name,coord:point(option.turnaround),category:'trail'}];updateWaypoints();
    $('routeOptions').querySelectorAll('button').forEach(b=>b.classList.toggle('selected',b.dataset.name===option.name));
    preparedTrip={key:JSON.stringify([start,...via,end].map(p=>p.coord)),activity:intent.activity,pieces:option.pieces};
    planProgress(3,'Tracing '+option.name,'Following mapped trail connections.');
    await $('buildRoute').onclick({fromAI:true});
  }
  async function loadEnrichment(name,coord,area,target='routeEnrichment'){
    const el=$(target),request=++loadEnrichment.serial;el.innerHTML='<div class="info-loading">'+uiIcon('image')+' Finding trail photos & information…</div>';
    try{const info=await getScene()?.trailInfo(name,coord,area);if(request!==loadEnrichment.serial)return;if(!info){el.innerHTML='<p class="enrichment-note">No matching trail photos or reviews found. Public map sources remain available below.</p>';return;}
      const safe=url=>/^https?:\/\//i.test(url||'')?esc(url):'#';
      el.innerHTML=`<div class="trail-media">${info.photos.map(photo=>`<figure><img src="${safe(photo.url)}" alt="${esc(info.name)}" loading="lazy"><figcaption>${photo.authors.map(a=>`<a href="${safe(a.uri)}" target="_blank" rel="noopener">${esc(a.displayName||'Photographer')}</a>`).join(' · ')}</figcaption></figure>`).join('')}</div><div class="place-heading"><span><strong>${esc(info.name)}</strong><small>Place information from Google Maps</small></span>${Number.isFinite(info.rating)?`<b>${uiIcon('star')}${info.rating.toFixed(1)} <small>(${info.count||0})</small></b>`:''}</div>${info.reviews.map(r=>`<blockquote><p>“${esc(r.text)}…”</p><footer><a href="${safe(r.authorUrl||info.url)}" target="_blank" rel="noopener">${esc(r.author)}</a> · ${esc(r.date)}</footer></blockquote>`).join('')}<a class="provider-link" href="${safe(info.url)}" target="_blank" rel="noopener">View place & reviews on Google Maps ${uiIcon('external')}</a>`;
    }catch(error){console.warn('Places lookup:',String(error.message||error).replace(/AIza[A-Za-z0-9_-]+/g,'[redacted]'));if(request===loadEnrichment.serial)el.innerHTML='';}
  }
  loadEnrichment.serial=0;
  async function resolveQuery(query,index=0,surf=false){
    const q=String(query||'').trim().toLowerCase();let ref;
    if(['here','selected','this place','selected place'].includes(q))ref=selectedContext;
    if(['start','my start'].includes(q)&&start)ref=asFeature(start,start.id);
    if(['finish','end','my finish'].includes(q)&&end)ref=asFeature(end,end.id);
    // OSM city node 150968642 anchors the metro index even before Google loads.
    if(/^beaverton(?:,? (?:or|oregon))?$/.test(q))ref=asFeature({name:'Beaverton',coord:[-122.80378,45.4871723],source:'OpenStreetMap contributors',sourceId:'osm-node-150968642'},'osm-node-150968642');
    if(ref)return ref;
    if(['here','selected','this place','selected place'].includes(q))throw new Error('Select a named place on the map first, then ask about “here”.');
    const pinned=saved.find(f=>f.properties.name.toLowerCase()===q);
    if(pinned?.properties.category==='dispersed')throw new Error('Choose a precise trailhead instead of a camping area reference.');
    const local=findLocal(query);
    if(local)return local;
    const scene=getScene();
    if(!scene)throw new Error('The map is still loading. Try again in a moment.');
    return asFeature(await scene.resolvePlace(query,surf),'resolved-'+index);
  }
  async function connectStops(coords,activity,sources,signal,run){
    const solve=()=>RouteJobs.run(network.features,coords,activity,null,null,sources);
    try{return await solve();}
    catch(error){
      if(error.name==='AbortError'||!/No eligible trail|No usable|not connected/.test(error.message))throw error;
      await loadTripNetwork(coords,signal,run);
      if(signal.aborted||run!==aiRun)throw new DOMException('Cancelled','AbortError');
      return solve();
    }
  }
  async function loadTripNetwork(coords,signal,run){
    const boxes=MapCommands.tiles(coords),merged=new Map(network.features.map(f=>[f.properties.id,f]));let next=0,done=0;
    await Promise.all(Array.from({length:Math.min(2,boxes.length)},async()=>{while(next<boxes.length){const box=boxes[next++];if(signal.aborted)throw new DOMException('Cancelled','AbortError');planProgress(2,'Loading mapped trails',done+' / '+boxes.length+' source areas loaded.');const deadline=new AbortController(),abort=()=>deadline.abort();signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,45000);try{const r=await fetch('/api/recreation?bbox='+box.join(','),{signal:deadline.signal}),fc=await r.json();if(!r.ok)throw new Error(fc.error||'Trail coverage unavailable for part of this trip.');for(const f of fc.features)merged.set(f.properties.id,f);done++;}catch(e){if(deadline.signal.aborted&&!signal.aborted)throw new Error('Trail service timed out. Try a smaller area.');throw e;}finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}}}));
    if(run!==aiRun||signal.aborted)return;const features=[...merged.values()];if(features.length>50000||features.reduce((n,f)=>n+(f.geometry.type==='LineString'?f.geometry.coordinates.length:0),0)>1000000)throw new Error('This route needs more trail geometry than the interactive planner can load at once. Split it into smaller trips.');network={type:'FeatureCollection',features};apply();
  }
  function showSearchResults(options,label){
    let index=0;const el=$('routeOptions');
    function render(){const item=options[index],f=item.feature;el.innerHTML=`<div class="plan-search-card"><p>${esc(label)} · ${index+1} / ${options.length}</p><h3>${esc(f.properties.name)}</h3><p>${(item.distance_m/1609.344).toFixed(1)} mi from the search area</p><div class="plan-search-actions"><button data-result-view>Explore</button><button data-result-start>Start here</button></div><div class="plan-pager"><button data-result-prev ${index?'':'disabled'} aria-label="Previous place">←</button><span>${index+1} / ${options.length}</span><button data-result-next ${index===options.length-1?'disabled':''} aria-label="Next place">→</button></div></div>`;el.querySelector('[data-result-view]').onclick=()=>showFeature(f,true);el.querySelector('[data-result-start]').hidden=f.properties.category==='dispersed'||f.geometry.type!=='Point';el.querySelector('[data-result-start]').onclick=()=>{setPoint(f,'start');planUI?.show('stops');};el.querySelector('[data-result-prev]').onclick=()=>{index--;navigate(options[index].feature);render();};el.querySelector('[data-result-next]').onclick=()=>{index++;navigate(options[index].feature);render();};}
    render();planUI?.results();getScene()?.fitCoordinates?.(options.slice(0,6).map(x=>point(x.feature)));
  }
  async function executeMapCommand(intent,run,signal){
    if(intent.mode==='layers'){for(const action of intent.layer_actions||[]){const el=$(action.id);if(el?.type==='checkbox'){el.checked=action.enabled;el.dispatchEvent(new Event('change',{bubbles:true}));}}if(intent.layer_actions?.some(a=>a.id==='swellOn'&&a.enabled))document.dispatchEvent(new CustomEvent('show-swell',{detail:intent.coast}));planProgress(5,'Layers updated','Your map now uses the requested layers.','complete');return true;}
    if(intent.mode==='camera'){const ids={zoom_in:'zoomIn',zoom_out:'zoomOut',north:'compass',terrain:'viewTerrain',flat:'viewFlat',fit_route:'fitRoute',hide_widgets:'focusMode'};$(ids[intent.camera_action])?.click();planProgress(5,'View updated','Your route draft is preserved.','complete');return true;}
    if(!['search','navigate','weather','directions','save'].includes(intent.mode))return false;
    if(!intent.area_query)throw new Error(intent.clarification||'Which place would you like to explore?');
    planProgress(1,'Finding '+intent.area_query,'Matching real map records.');const f=await resolveQuery(intent.area_query,0,intent.category==='surf'),coord=point(f);if(run!==aiRun)return true;
    if(intent.mode==='search'){
      let source=[...areas.features,...network.features,...surfSpots.features,...peaks];
      if(intent.category==='dispersed'){
        source=await refs.camps;if(run!==aiRun)return true;
        if(!$('dispersedOn').checked)$('dispersedOn').click();
      }
      if(intent.category==='camp'||intent.category==='trail'||intent.category==='parking'||intent.category==='trailhead'){
        const fc=(intent.category==='trail'&&await metroTrails(coord,signal))||await loadBounds([coord[0]-.09,coord[1]-.065,coord[0]+.09,coord[1]+.065],{strict:true});if(run!==aiRun)return true;if(fc)source=[...source,...fc.features];
      }
      const filter=p=>intent.category!=='trail'||RouteEngine.eligible(p,intent.activity==='bike'?'bike':'hike');
      const options=MapCommands.rank(source,coord,intent.category||'all',RouteEngine.meters,filter);if(!options.length)throw new Error('No matching sourced '+(intent.category||'place')+' records were found near '+intent.area_query+'. Try a named place or load another area.');
      planProgress(5,'Found '+options.length+' places','Choose a place to explore; your route draft is preserved.','complete');showSearchResults(options,(intent.category==='dispersed'?'USFS area references near ':'Near ')+intent.area_query);return true;
    }
    navigate(f);if(intent.mode==='navigate')showFeature(f,false);
    if(intent.mode==='weather'){MapUI.selectLocation(coord);getScene()?.onLocation?.(coord,f.properties.name,true);MapUI.open('weather');}
    if(intent.mode==='save')document.dispatchEvent(new CustomEvent('search-action',{detail:{action:'save',feature:f}}));
    if(intent.mode==='directions'){$('routeOptions').innerHTML='<h3>Directions to '+esc(f.properties.name)+'</h3>'+directions(coord);planUI?.results();}
    planProgress(5,'Location ready',f.properties.name,'complete');return true;
  }
  $('routePrompt').addEventListener('keydown',e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('interpretRoute').click();}
  });
  $('routePrompt').addEventListener('input',()=>{
    if(!$('interpretRoute').disabled)$('aiProgress').hidden=true;
  });
  $('interpretRoute').onclick=async()=>{
    const prompt=$('routePrompt').value.trim();if(!prompt){$('routePrompt').focus();return;}
    $('routePrompt').blur();manualJob?.abort();const run=++aiRun;aiController?.abort();aiController=new AbortController();const signal=aiController.signal;
    MapUI.close();setTab('plan');$('interpretRoute').disabled=true;planProgress(0,'Understanding your plan','Your current draft stays available while I find the next step.');
    try{
      let intent=MapCommands.parse(prompt);
      if(!intent){planProgress(0,'Asking '+providerName,'Looking for places and route preferences.');await refreshAIConfig();if(run!==aiRun)return;if(!aiEnabled)throw new Error('Connect Gemini for complex plans, or try “find ski resorts near Bend” or “from [name] to [name]”.');intent=await aiRequest({version:2,stage:'understand',prompt,context:{activity:$('routeActivity').value,selected_name:selectedContext?.properties?.name,start_name:start?.name,end_name:end?.name,stop_names:via.map(p=>p.name)}},signal);}
      if(run!==aiRun)return;
      if(intent.clarification?.trim())throw new Error(intent.clarification);
      if(await executeMapCommand(intent,run,signal))return;
      if(intent.activity==='all')intent.activity=['hike','bike','ski','backpack','offroad'].includes($('routeActivity').value)?$('routeActivity').value:'hike';
      if(intent.mode==='discover'&&intent.activity==='ski'){await executeMapCommand({...intent,mode:'search',category:'resort'},run,signal);return;}
      if(intent.mode==='discover'){
        if(!intent.area_query)throw new Error(intent.clarification||'Which town or area would you like to explore?');
        planProgress(1,'Finding '+intent.area_query,'Matching the area to a mapped place.');
        const place=await resolveQuery(intent.area_query);if(run!==aiRun)return;activeArea=intent.area_query;const [lng,lat]=point(place);
        if(!BCRegions.contains(lng,lat))throw new Error('Trail routing currently covers Colorado and Oregon. You can explore West Coast surf spots in Water.');getScene()?.lookAt(lng,lat,21000);
        planProgress(2,'Exploring trails near '+intent.area_query,'Loading public trails, parking and trailheads.');
        await metroTrails([lng,lat],signal);
        if(run!==aiRun)return;
        const discover=()=>RouteJobs.discover(network.features,[lng,lat],{activity:intent.activity,distanceMiles:intent.distance_miles||4,maximum:intent.maximum||/\b(under|less than|up to|at most|maximum|no more than)\b/i.test(prompt)})
        let options=await discover();
        if(run!==aiRun)return;
        if(!options.length){
          await loadBounds([lng-.09,lat-.065,lng+.09,lat+.065],{strict:true});
          if(run!==aiRun)return;
          options=await discover();
          if(run!==aiRun)return;
        }
        if(!options.length)throw new Error('No connected, named route was found in this dataset near '+intent.area_query+'. Choose sourced trail endpoints or another area.');
        showChoices(options,intent);return;
      }
      if(intent.route_action&&intent.route_action!=='new')intent={...intent,days:intent.days||tripIntent?.days||null,overnight_queries:[...new Set([...(tripIntent?.overnight_queries||[]),...(intent.overnight_queries||[])])]};
      let prepared=null;let queries=[intent.start_query,...(intent.waypoint_queries||[]),intent.end_query],features=[];
      if(intent.route_action==='add_stop'){
        if(!start||!end)throw new Error('Create a start and finish before extending your draft.');
        queries=[...(intent.waypoint_queries||[]),intent.end_query].filter(Boolean);if(!queries.length)throw new Error(intent.clarification||'Which stop should I add?');
        features=[asFeature(start,start.id),...via.map(p=>asFeature(p,p.id)),asFeature(end,end.id)];
      }else if(['reverse','out_and_back'].includes(intent.route_action)){
        if(!start||!end)throw new Error('Choose a start and finish first.');
        const ordered=[start,...via,end];
        if(intent.route_action==='out_and_back'&&RouteEngine.meters(start.coord,end.coord)<1)throw new Error('This route already ends at the start.');
        features=(intent.route_action==='reverse'?ordered.reverse():[...ordered,...ordered.slice(0,-1).reverse()]).map(p=>asFeature(p,p.id));queries=[];
      }else if(intent.route_action==='return_to_start'){
        if(!start||!end)throw new Error('Choose a start and finish first.');features=[start,...via,end,start].map(p=>asFeature(p,p.id));queries=[];
      }else if(intent.route_action==='replace_finish'){
        if(!start||!intent.end_query)throw new Error('Choose a start and name the new finish.');features=[start,...via].map(p=>asFeature(p,p.id));queries=[intent.end_query];
      }else if(!intent.start_query||!intent.end_query)throw new Error(intent.clarification||'Name a start and finish, or ask for a hike near a town.');
      planProgress(1,'Finding your stops','Resolving named places and mapped trailheads.');
      for(let i=0;i<queries.length;i++){features.push(await resolveQuery(queries[i],i));if(run!==aiRun)return;}
      if(features.length>66)throw new Error('This itinerary supports 64 intermediate stops. Split a larger expedition into trips.');
      const coords=features.map(point);getScene()?.fitCoordinates(coords);
      // Reuse loaded geometry if all legs already connect; otherwise load bounded source areas.
      prepared=await connectStops(coords,intent.activity,features.map(f=>f.properties.sourceId),signal,run);
      if(run!==aiRun)return;
      remember();clearPlanningRoute();tripIntent=intent;$('routeActivity').value=intent.activity;
      aiCommitting=true;try{setPoint(features[0],'start');setPoint(features[features.length-1],'end');}finally{aiCommitting=false;}via=features.slice(1,-1).map(f=>({id:f.properties.id,name:f.properties.name,coord:point(f),category:f.properties.category,sourceId:f.properties.sourceId,overnight:(intent.overnight_queries||[]).some(q=>q.toLowerCase()===f.properties.name.toLowerCase())}));updateWaypoints();
      preparedTrip=prepared?{key:JSON.stringify(coords),activity:intent.activity,pieces:prepared}:null;planProgress(3,'Connecting your itinerary','Tracing only verified trail connections.');await $('buildRoute').onclick({fromAI:true});
    }catch(e){if(run!==aiRun||e.name==='AbortError')return;planProgress(0,'Couldn’t complete this request',e.message,'error');}
    finally{if(run===aiRun){$('interpretRoute').disabled=false;$('cancelAI').hidden=true;$('routeProgressMap').hidden=true;$('planView').setAttribute('aria-busy','false');}}
  };

  document.addEventListener('plan-source-section',async({detail:{feature:f}})=>{
    if(f.geometry.type!=='LineString'){notify('This source has disconnected parts. Select a continuous section instead.');return;}
    const coords=f.geometry.coordinates,endpoint=(coord,label)=>({...f,geometry:{type:'Point',coordinates:coord},properties:{...f.properties,id:f.properties.id+'-'+label,name:f.properties.name+' · '+label,category:'selected'}});
    setPoint(endpoint(coords[0],'start'),'start');setPoint(endpoint(coords[coords.length-1],'finish'),'end');directLine=f;via=[];updateWaypoints();setTab('plan');await $('buildRoute').onclick();
  });
  $('buildRoute').onclick=async(event)=>{
    if(!event?.fromAI&&$('interpretRoute').disabled){aiRun++;aiController?.abort();$('interpretRoute').disabled=false;}MapUI.close();if(!start||!end){planUI?.show('stops');planUI?.message('Choose a start and destination.');(!start?$('routeStart'):$('routeEnd')).focus();return;}
    if(typeof RouteJobs!=='undefined')RouteJobs.cancel();const serial=++routeSerial;$('routeSummary').textContent='';$('buildRoute').disabled=true;$('routeSummary').textContent='Checking trail connectivity…';
    try{
      $('routeOptions').innerHTML='';const stops=[start,...via,end],pieces=[],animations=[],drawn=[];let drawing=Promise.resolve();getScene()?.setRoute?.(empty());
      const drawLeg=(piece,index,total)=>{if(serial!==routeSerial)return;const h=RouteEngine.hazards(piece.coordinates,getForecast());h.features.forEach(f=>{f.properties.leg='approach';f.properties.leg_index=index;});drawn.push(...piece.coordinates);const visible=index===total-1?drawn:null;if(getScene()?.appendRouteLeg){drawing=drawing.then(()=>{if(serial!==routeSerial)return false;planProgress(3,'Drawing leg '+(index+1)+' of '+total,'Following verified mapped paths.');if(visible)getScene()?.fitCoordinates?.(visible);return getScene().appendRouteLeg(h,{animate:true,durationMs:Math.min(480,1600/total)});});animations.push(drawing);}else{if(visible)getScene()?.fitCoordinates?.(visible);planProgress(3,'Verified leg '+(index+1)+' of '+total,'Following verified mapped paths.');}};
      if(directLine){const current=network.features.find(f=>f.properties.id===directLine.properties.id);if(current)directLine=current;if(!RouteEngine.eligible(directLine.properties,$('routeActivity').value))throw new Error('The current source does not permit this route. Choose another mapped line.');const coords=directLine.geometry.coordinates;pieces.push({coordinates:coords,length_m:RouteEngine.length(coords),start_gap_m:RouteEngine.meters(start.coord,coords[0]),end_gap_m:RouteEngine.meters(end.coord,coords[coords.length-1])});}
      else if(preparedTrip?.key===JSON.stringify(stops.map(p=>p.coord))&&preparedTrip.activity===$('routeActivity').value){pieces.push(...preparedTrip.pieces);pieces.forEach((p,i)=>drawLeg(p,i,pieces.length));preparedTrip=null;}else{
        manualJob?.abort();manualJob=new AbortController();
        pieces.push(...await connectStops(stops.map(p=>p.coord),$('routeActivity').value,stops.map(p=>p.sourceId),manualJob.signal,aiRun));
        if(serial!==routeSerial)return;pieces.forEach((p,i)=>drawLeg(p,i,pieces.length));
      }
      if(serial!==routeSerial)return;await Promise.all(animations);if(serial!==routeSerial)return;
      const result={coordinates:pieces.flatMap((piece,i)=>i?piece.coordinates.slice(1):piece.coordinates),length_m:pieces.reduce((n,p)=>n+p.length_m,0),start_gap_m:pieces[0].start_gap_m,end_gap_m:pieces[pieces.length-1].end_gap_m,waypoint_gaps_m:pieces.slice(0,-1).map(p=>p.end_gap_m)},fc=getForecast();
      const approachLength=result.length_m,legs=pieces.map(p=>p.coordinates);
      if(descent){let line=descent.geometry.coordinates;const approachEnd=result.coordinates[result.coordinates.length-1];
        if(RouteEngine.meters(approachEnd,line[line.length-1])<RouteEngine.meters(approachEnd,line[0]))line=[...line].reverse();
        const gap=RouteEngine.meters(approachEnd,line[0]);
        if(gap>100)throw new Error('The selected descent does not meet the approach within 100 m. Choose a matching trail destination or another sourced line; no connector is invented.');
        legs.push(line);result.length_m+=RouteEngine.length(line);result.descent_gap_m=gap;
      }
      let stageDay=1;const itineraryLegs=legs.map((line,i)=>{const target=stops[i+1],day=(tripIntent?.overnight_queries||[]).length?stageDay:null;if(target?.overnight)stageDay++;return {name:(stops[i]?.name||'Mapped start')+' → '+(target?.name||descent?.properties.name||'Mapped finish'),overnight:!!target?.overnight,day};});
      const assessed=legs.map(line=>RouteEngine.hazards(line,fc)),zoneMap=new Map();
      for(const h of assessed)for(const z of h.zones){const id=String(z.id??z.zone_id??z.name),prev=zoneMap.get(id);zoneMap.set(id,prev?{...z,length_m:prev.length_m+z.length_m}:z);}
      const hazards={type:'FeatureCollection',features:assessed.flatMap((h,i)=>h.features.map(f=>({...f,properties:{...f.properties,leg:descent&&i===legs.length-1?'descent':'approach',leg_index:i,leg_name:'Leg '+(i+1)}}))),zones:[...zoneMap.values()],uncovered_m:assessed.reduce((n,h)=>n+h.uncovered_m,0)};
      lastRoute={...result,start,end,via:[...via],descent,legs,trip_days:tripIntent?.days||null,itinerary:{legs:itineraryLegs,requested_distance_miles:tripIntent?.distance_miles||null},leg_metadata:pieces.map(p=>({start_gap_m:p.start_gap_m,end_gap_m:p.end_gap_m})),day:fc?.day,forecast_stale:!!fc?.stale,forecast_demo:!!fc?.demo,hazards,source_features:[...new Map([...network.features.filter(f=>pieces.some(piece=>piece.feature_ids?.includes(f.properties.id))),...(directLine?[directLine]:[]),...(descent?[descent]:[])].map(f=>[f.properties.id,f])).values()]};showDock(result);map.getSource('plannedRoute').setData(hazards);if(directLine||descent||!getScene()?.appendRouteLeg)getScene()?.setRoute?.(hazards,{animate:true});planUI?.results();
      const b=new MapBounds();legs.flat().forEach(c=>b.extend(c));if(!getScene())map.fitBounds(b,{padding:matchMedia('(max-width:700px)').matches?{top:70,bottom:300,left:40,right:50}:{top:100,bottom:110,left:380,right:100},maxZoom:15,duration:800});
      
      getScene()?.fitCoordinates?.(legs.flat());
      let html=`<h3>Mapped route draft</h3><p>${(result.length_m/1609.344).toFixed(2)} mi · ${descent?'approach + selected descent':RouteEngine.meters(start.coord,end.coord)<50?'return route':'point to point'}</p>${descent?`<p class="small">Approach: ${(approachLength/1609.344).toFixed(2)} mi. Selected line: ${esc(descent.properties.name)}. ${Math.round(result.descent_gap_m)} m between legs is unconnected and not drawn.</p>`:''}<p class="small">Starts ${Math.round(result.start_gap_m)} m from your selected location; ends ${Math.round(result.end_gap_m)} m from the destination. These gaps are not routed.</p>`;
      html+='<p class="small">Checking sampled elevation…</p><div id="routeElevation"></div>';
      html+=`<h4>Regional avalanche zones</h4><p class="small">Forecast date: ${esc(fc?.day||'Unavailable')}${fc?.stale?' · OUT OF DATE':''}${fc?.demo?' · DEMO DATA':''}. These ratings describe regions, not the safety of this route.</p>`;
      html+=hazards.zones.map(z=>`<button class="zone-row" data-hazard="${esc(String(z.id??z.zone_id??z.name))}"><span class="zone-copy"><strong>${esc(z.name)}</strong><small>${esc(({1:'1 Low',2:'2 Moderate',3:'3 Considerable',4:'4 High',5:'5 Extreme'})[+z.danger_level]||'No rating')} · ${(z.length_m/1609.344).toFixed(2)} mi in region</small></span><span class="chevron">›</span></button>`).join('');
      if(hazards.uncovered_m>1)html+=`<p class="small">${(hazards.uncovered_m/1609.344).toFixed(2)} mi is outside the loaded forecast polygons. Exposure is unknown there.</p>`;
      if(['parking','trailhead'].includes(start.category))html+='<h4>Drive to the start</h4>'+directions(start.coord);
      html+=`<div class="row"><button id="downloadGpx">Export GPX draft</button></div><p class="small">${descent?'Descent geometry follows the selected public map feature. Verify direction, access and conditions.':'No descent selected. Pick a sourced ski line to add one.'} A public path is not evidence of winter passability or permitted access.</p>`;
      $('routeSummary').innerHTML=html;
      $('routeSummary').querySelectorAll('[data-hazard]').forEach(el=>el.onclick=()=>{const z=hazards.zones.find(z=>String(z.id??z.zone_id??z.name)===el.dataset.hazard);document.dispatchEvent(new CustomEvent('open-zone',{detail:z}));});
      $('downloadGpx').onclick=()=>{const xml=`<?xml version="1.0"?><gpx version="1.1" creator="BC Mapping" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(start.name+' to '+end.name)}</name><desc>Public trail planning draft; access and safety unverified.</desc>${legs.map(line=>`<trkseg>${line.map(([lon,lat])=>`<trkpt lat="${lat}" lon="${lon}"/>`).join('')}</trkseg>`).join('')}</trk></gpx>`;const url=URL.createObjectURL(new Blob([xml],{type:'application/gpx+xml'}));const a=document.createElement('a');a.href=url;a.download='bc-mapping-route-draft.gpx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
      // Bounded, deduplicated terrain tile sampling. Missing samples remain unknown.
      if(!$('aiProgress').hidden)planProgress(4,'Reading the terrain','Sampling elevation and calculating ascent, descent and grade.');
      const sampleGroups=legs.map(line=>RouteEngine.sample(line,Math.max(80,result.length_m/250))),groups=[];
      for(const samples of sampleGroups){const values=[];
        for(let i=0;i<samples.length;i+=12){if(serial!==routeSerial)return;values.push(...await Promise.all(samples.slice(i,i+12).map(c=>getElevation(c).catch(()=>null))));}
        groups.push(values);
      }
      if(serial!==routeSerial||!$('routeElevation'))return;
      const values=groups.flat(),complete=values.every(Number.isFinite);let gain=0,loss=0;
      for(const group of groups)for(let i=1;i<group.length;i++)if(Number.isFinite(group[i])&&Number.isFinite(group[i-1])){const delta=group[i]-group[i-1];if(delta>0)gain+=delta;else loss-=delta;}
      drawProfile(sampleGroups,groups,gain,loss);
      $('routeElevation').previousElementSibling.remove();$('routeElevation').innerHTML=complete?`<div class="feature-facts"><div><small>Estimated ascent</small><strong>${Math.round(gain*3.28084).toLocaleString()} ft</strong></div><div><small>Estimated descent</small><strong>${Math.round(loss*3.28084).toLocaleString()} ft</strong></div><div><small>Low point</small><strong>${Math.round(Math.min(...values)*3.28084).toLocaleString()} ft</strong></div><div><small>High point</small><strong>${Math.round(Math.max(...values)*3.28084).toLocaleString()} ft</strong></div></div><p class="source-line">Estimated from Mapzen/AWS terrain tiles, sampled approximately every ${Math.round(Math.max(80,result.length_m/250))} m. Not a survey or slope hazard measurement.</p>`:'<p class="small">Elevation data incomplete. Ascent and descent are unknown.</p>';
      planProgress(5,'Your route is ready',(result.length_m/1609.344).toFixed(2)+' miles of mapped trail · check current access and conditions.','complete');planUI?.results();
    }catch(e){if(e.name==='AbortError')return;if(serial===routeSerial){lastRoute=null;$('saveRoute').disabled=true;planProgress(0,'A mapped connection is missing',e.message,'error');}}finally{if(serial===routeSerial)$('buildRoute').disabled=false;}
  };
  $('clearDescent').onclick=()=>{remember();descent=null;$('routeDescent').value='';invalidateDraft();updateWaypoints();};
  $('clearRoute').onclick=()=>{remember();$('routeActivity').value=MapModes.active.activity;aiRun++;aiController?.abort();controller?.abort();clearPlanningRoute();lastRoute=null;$('routePrompt').value='';$('routeSummary').textContent='';$('buildRoute').disabled=false;$('interpretRoute').disabled=false;$('aiProgress').hidden=true;$('routeProgressMap').hidden=true;$('planView').setAttribute('aria-busy','false');planUI?.show('stops');};

  document.addEventListener('forecast-updated',()=>{if(!lastRoute)return;lastRoute.hazards=savedHazards(lastRoute.legs,lastRoute);const fc=getForecast();lastRoute.day=fc?.day;lastRoute.forecast_stale=!!fc?.stale;lastRoute.forecast_demo=!!fc?.demo;map.getSource('plannedRoute')?.setData(lastRoute.hazards);getScene()?.setRoute?.(lastRoute.hazards);if($('savedRouteForecast'))$('savedRouteForecast').textContent='Regional forecast: '+(lastRoute.day||'Unavailable');planUI?.refresh();});

  document.addEventListener('renderer-changed',()=>{
    const scene=getScene();scene?.setWaypoints?.(waypointList());scene?.setRoute?.(lastRoute?.hazards||empty());syncScene();
  });
  if(map.getLayer('danger-fill'))installLayers();else map.once('style.load',installLayers);
  planUI=PlanWorkspace.init({esc,getRoute:()=>lastRoute,getStops:()=>[start,...via,end].filter(Boolean),addStop:()=>beginPicking('via'),focusLeg:coords=>getScene()?.fitCoordinates?.(coords),directions,exportRoute:()=>($('downloadGpx')||$('downloadSavedGpx'))?.click()});
  $('routeUndo').onclick=()=>restore(past,future);$('routeRedo').onclick=()=>restore(future,past);
  $('outBack').onclick=()=>{
    remember();directLine=descent=null;$('routeDescent').value='';
    via=[...via,end,...[...via].reverse()];end=start;$('routeEnd').value=start.name;
    invalidateDraft();updateWaypoints();
  };syncHistory();
  Promise.all([BCRegions.collection('directory',a=>{areas=a;map.getSource('destinations')?.setData(areas);syncScene();}),BCRegions.collection('starter',n=>{bundledNetwork=n;mergeNetworks(n);if(map.getSource('recreation'))apply();})]).then(([a,n])=>{
    areas=a;
    $('destinationCount').textContent=a.features.length;
    function areaRow(f,i){return `<button class="destination-row" data-area="${i}"><span class="destination-icon">${categoryBadgeHTML(f.properties)}</span><span class="zone-copy"><strong>${esc(f.properties.name)}</strong><small>${esc(f.properties.kind)}</small></span><span class="chevron">›</span></button>`;}
    const featuredNames=BCRegions.all.flatMap(r=>r.featured),preferred=featuredNames.map(n=>areas.features.find(f=>f.properties.name===n)).filter(Boolean);const featured=preferred.length?preferred:areas.features.slice(0,4);
    $('destinationList').innerHTML=featured.map(areaRow).join('');$('destinationList').querySelectorAll('button').forEach(b=>b.onclick=()=>showFeature(featured[+b.dataset.area],true));
    let previews={};
    BCRegions.read('/data/area-previews.json','low').then(data=>{previews=data;renderDirectory();}).catch(()=>{});
    function previewRow(f,i){
      const p=f.properties,photo=previews[p.id];if(!photo)return areaRow(f,i);
      return '<figure class="area-cover"><button data-area="'+i+'"><img loading="lazy" decoding="async" alt="" src="'+esc(photo.url)+'"><small>'+esc(p.kind)+' · '+esc(BCRegions.forCoordinate(point(f)).state)+'</small><strong>'+esc(p.name)+'</strong></button><figcaption><a target="_blank" rel="noopener" href="'+esc(photo.source_url)+'">'+esc(photo.authors[0].displayName)+'</a> · <a target="_blank" rel="noopener" href="'+esc(photo.license_url)+'">'+esc(photo.license)+'</a></figcaption></figure>';
    }
    function renderDirectory(){const q=$('areaSearch').value.toLowerCase().trim(),list=areas.features.filter(f=>f.properties.name.toLowerCase().includes(q));list.sort((a,b)=>Number(!!previews[b.properties.id])-Number(!!previews[a.properties.id]));$('allAreasList').innerHTML=list.map(previewRow).join('')||'<p class="empty-state">No matching areas.</p>';$('allAreasList').querySelectorAll('button').forEach(b=>b.onclick=()=>showFeature(list[+b.dataset.area],true));}
    $('toggleAreas').textContent='Browse all '+areas.features.length+' areas →';$('toggleAreas').onclick=()=>{renderDirectory();$('areaSearch').focus();};$('closeAreas').onclick=()=>$('areasDialog').close();$('areaSearch').oninput=renderDirectory;renderDirectory();

    $('recreationStatus').textContent=`${n.features.length.toLocaleString()} bundled features · Colorado & Oregon${[...(a.warnings||[]),...(n.warnings||[])].length?' · some sources unavailable':''}`;
    if(pendingSavedRouteId){const record=routeStore.get(pendingSavedRouteId);pendingSavedRouteId=null;if(record)openSavedRoute(record);}
    else if(pendingSavedPlaceId){const feature=saved.find(f=>f.properties.id===pendingSavedPlaceId);pendingSavedPlaceId=null;if(feature)openSavedPlace(feature);}
  }).catch(e=>{$('recreationStatus').textContent='Starter data could not load. '+e.message;});renderSaved();
}
