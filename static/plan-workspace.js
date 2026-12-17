/* Persistent, compact Plan pages. Existing controls keep their IDs and listeners. */
const PlanWorkspace=(()=>{
  function init({esc,getRoute,getStops,addStop,focusLeg,directions,exportRoute}){
    const $=id=>document.getElementById(id),root=$('planView');let page='stops',stopMode='main',stopPage=0,legPage=0,infoPage='terrain',zonePage=0,ownedHeight=null,previousHeight=null;
    root.classList.add('plan-paged');const title=root.querySelector('.page-title');title.querySelector('h2').textContent='Plan';
    const panels={};for(const id of ['ask','stops','plan','info']){const el=document.createElement('div');el.className='plan-page';el.dataset.planPage=id;el.role='tabpanel';root.append(el);panels[id]=el;}
    for(const selector of ['.route-composer']){const el=root.querySelector(selector);if(el)panels.ask.append(el);}
    const describeBack=document.createElement('button');describeBack.className='plan-back';describeBack.textContent='← Locations';describeBack.onclick=()=>show('stops');panels.ask.prepend(describeBack);
    const prompts=root.querySelector('.prompt-examples');
    const nearby=document.createElement('button');nearby.textContent='Ski resorts near Bend ↗';
    nearby.onclick=()=>{$('routePrompt').value='Find ski resorts near Bend';$('routePrompt').dispatchEvent(new Event('input'));$('routePrompt').focus();};
    prompts.append(nearby);
    $('routeStart').placeholder='Search start';$('routeEnd').placeholder='Search destination';$('routePrompt').placeholder='Describe a hike, find a place or edit your route…';$('interpretRoute').removeAttribute('data-icon');$('interpretRoute').textContent='Run request';$('interpretRoute').setAttribute('aria-label','Plan from description');
    const list=root.querySelector('.waypoint-list'),method=root.querySelector('.route-method');if(method){method.querySelector('span').textContent='Locations';panels.stops.append(method);}panels.stops.append(list);
    const stopNav=document.createElement('div');stopNav.className='plan-pager';stopNav.innerHTML='<button data-stop-delta="-1" aria-label="Previous stop">←</button><span id="planStopCount"></span><button data-stop-delta="1" aria-label="Next stop">→</button>';panels.stops.append(stopNav);
    const add=document.createElement('button');add.className='plan-add-stop';add.textContent='＋ Add stop';add.onclick=addStop;const extras=document.createElement('div');extras.className='plan-stop-extras';extras.append(add);const describe=document.createElement('button');describe.textContent='Ask Gemini';describe.title='Describe a route in your own words';describe.className='plan-describe';describe.onclick=()=>show('ask');extras.append(describe);panels.stops.append(extras);
    const edits=document.createElement('div');edits.className='route-edits';
    edits.innerHTML='<button id="routeUndo" disabled>Undo</button><button id="routeRedo" disabled>Redo</button><button id="outBack">Out & back</button>';panels.stops.append(edits);
    const more=document.createElement('div');more.className='plan-stop-more';const viaButton=document.createElement('button');viaButton.onclick=()=>{stopMode='via';renderStops();};more.append(viaButton);const skiButton=document.createElement('button');skiButton.textContent='Ski descent';skiButton.onclick=()=>{stopMode='ski';renderStops();};more.append(skiButton);panels.stops.append(more);panels.stops.append($('clearDescent'));
    for(const id of ['stops','info']){const back=document.createElement('button');back.className='plan-back';back.textContent='← Route overview';back.onclick=()=>{if(id==='stops'&&stopMode!=='main'){stopMode='main';renderStops();}else show(getRoute()?'plan':'stops');};panels[id].prepend(back);}
    const tools=document.createElement('div');tools.className='plan-route-tools';tools.innerHTML='<button data-route-tool="stops">Edit stops</button><button data-route-tool="info">Terrain & info</button>';const retry=document.createElement('button');retry.textContent='Edit request';retry.dataset.routeTool='ask';tools.append(retry);
    tools.onclick=e=>{const id=e.target.dataset.routeTool;if(!id)return;if(id==='ask'){$('aiProgress').hidden=true;show('ask');return;}if(id==='stops'&&$('routeOptions').children.length){$('routeOptions').innerHTML='';show(getRoute()?'plan':'stops');}else show(id);};panels.plan.append(tools);
    const card=document.createElement('div');card.className='plan-itinerary';panels.plan.append(card);panels.plan.append($('routeOptions'));
    const infoNav=document.createElement('div');infoNav.className='plan-info-nav';infoNav.innerHTML='<label class="sr-only" for="planInfoSelect">Route information</label><select id="planInfoSelect"><option value="terrain">Elevation profile</option><option value="access">Access & gaps</option><option value="forecast">Regional forecast</option><option value="directions">Directions & GPX</option></select>';panels.info.append(infoNav);
    const info=document.createElement('div');info.className='plan-info';panels.info.append(info);const terrain=document.createElement('div');terrain.className='plan-terrain';terrain.append($('profileBody'));panels.info.append(terrain);
    // Legacy summary/enrichment stay available to existing calculation handlers, not another tall surface.
    const legacy=document.createElement('div');legacy.hidden=true;legacy.className='plan-legacy';legacy.append($('routeSummary'),$('routeEnrichment'));root.append(legacy);
    const notes=root.querySelector('.planning-notes');if(notes)legacy.append(notes);
    const actions=root.querySelector('.route-action-row');root.append($('aiProgress'),actions);for(const selector of ['.prompt-examples','.ai-privacy']){const el=root.querySelector(selector);if(el)panels.ask.append(el);}
    function show(id){page=id;panels[id].scrollTop=0;title.querySelector('h2').textContent=id==='ask'?describe.textContent:id==='plan'&&$('routeOptions').children.length?'Results':'Plan';if(id==='stops'&&$('aiProgress').classList.contains('error'))$('aiProgress').hidden=true;root.dataset.planActive=id;for(const key in panels)panels[key].hidden=key!==id;render();size();if(id==='info')window.dispatchEvent(new Event('resize'));}
    stopNav.onclick=e=>{if(e.target.dataset.stopDelta){stopPage+=+e.target.dataset.stopDelta;renderStops();}};
    function renderStops(){
      root.dataset.stopMode=stopMode;edits.hidden=stopMode!=='main';
      for(const [role,label] of [['start','A'],['end','B']])list.querySelector('.waypoint-symbol.'+role).innerHTML=MapModes.waypoint(label);
      const vias=[...$('viaWaypoints').children],rows=[...list.children].filter(el=>el.classList.contains('waypoint-row')),descent=rows.find(el=>el.classList.contains('descent-row'));
      if(stopMode==='via'&&!vias.length)stopMode='main';stopPage=Math.max(0,Math.min(vias.length-1,stopPage));
      rows.forEach(row=>row.hidden=stopMode==='ski'?row!==descent:stopMode!=='main'||row===descent);vias.forEach((row,i)=>row.hidden=stopMode!=='via'||i!==stopPage);
      stopNav.hidden=stopMode!=='via';extras.hidden=stopMode!=='main';more.hidden=stopMode!=='main';skiButton.hidden=!['ski','resort'].includes($('routeActivity').value);viaButton.hidden=!vias.length;viaButton.textContent=vias.length+' intermediate '+(vias.length===1?'stop':'stops');
      const back=panels.stops.querySelector('.plan-back');back.hidden=stopMode==='main'&&!getRoute();back.textContent=stopMode==='main'?'← Route overview':'← Start & destination';$('clearDescent').hidden=stopMode!=='ski';
      if(stopMode==='via'){$('planStopCount').textContent=(stopPage+1)+' / '+vias.length;stopNav.querySelector('[data-stop-delta="-1"]').disabled=stopPage===0;stopNav.querySelector('[data-stop-delta="1"]').disabled=stopPage===vias.length-1;}
    }
    function render(){renderStops();const route=getRoute(),stops=getStops();root.classList.toggle('has-route',!!route);$('saveRoute').hidden=!route;$('fitRoute').hidden=!route;card.hidden=!!$('routeOptions').children.length;
      tools.querySelector('[data-route-tool=info]').hidden=card.hidden;
      root.classList.toggle('has-options',card.hidden);
      tools.querySelector('[data-route-tool=stops]').textContent=card.hidden?(route?'Back to route':'Route builder'):'Edit stops';if(!route){card.innerHTML='<p>Choose mapped stops or ask for a route.</p><p class="plan-muted">Your draft stays here while you explore the map.</p>';info.textContent='Build a route to see terrain, access and regional forecasts.';terrain.hidden=true;return;}
      const legs=route.legs||[];legPage=Math.max(0,Math.min(legs.length-1,legPage));const meta=route.itinerary?.legs?.[legPage],line=legs[legPage]||[],length=RouteEngine.length(line);
      card.innerHTML=`<div class="plan-trip-facts"><strong>${(route.length_m/1609.344).toFixed(1)} mi</strong><span>${legs.length} mapped legs${route.trip_days?' · '+route.trip_days+' days requested':''}</span></div><p class="plan-muted">Leg ${legPage+1} of ${legs.length}${meta?.day?' · Day '+meta.day:''}</p><h3 data-focus-leg tabindex="0" role="button" title="View this route leg">${esc(meta?.name||(stops[legPage]?.name||'Mapped start')+' → '+(stops[legPage+1]?.name||'Mapped finish'))}</h3><p>${(length/1609.344).toFixed(2)} mi${meta?.overnight?' · Named overnight stop':''}</p><div class="plan-pager"><button data-leg-delta="-1" ${legPage===0?'disabled':''} aria-label="Previous route leg">←</button><span>${legPage+1} / ${legs.length}</span><button data-leg-delta="1" ${legPage===legs.length-1?'disabled':''} aria-label="Next route leg">→</button></div>`;
      const profile=document.createElement('button');profile.className='trip-elevation';
      profile.textContent='↑ '+$('dockAscent').textContent+'   ↓ '+$('dockDescent').textContent+'   ·   Elevation profile ›';
      const heights=route.profile?.[1]?.flat()||[];
      if(heights.length>1&&heights.every(Number.isFinite)){
        const low=Math.min(...heights),range=Math.max(1,Math.max(...heights)-low);
        const trace=heights.map((h,i)=>(i*250/(heights.length-1)).toFixed(1)+','+(50-(h-low)*46/range).toFixed(1)).join(' ');
        profile.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 250 56" aria-hidden="true"><polygon fill="currentColor" opacity=".17" points="0,56 '+trace+' 250,56"/><polyline fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" points="'+trace+'"/></svg>');
      }
      profile.onclick=()=>{infoPage='terrain';show('info');};card.append(profile);
      card.querySelector('[data-focus-leg]').onclick=()=>focusLeg(line);card.querySelector('[data-focus-leg]').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();focusLeg(line);}};card.querySelectorAll('[data-leg-delta]').forEach(b=>b.onclick=()=>{legPage+=+b.dataset.legDelta;render();});
      terrain.hidden=infoPage!=='terrain';info.hidden=infoPage==='terrain';$('planInfoSelect').value=infoPage;
      if(infoPage==='access')info.innerHTML=`<h3>Access & gaps</h3><p>Start ${Math.round(route.start_gap_m||0)} m · finish ${Math.round(route.end_gap_m||0)} m from the mapped path.</p><p>${route.waypoint_gaps_m?.length?Math.max(...route.waypoint_gaps_m.map(x=>Number(x)||0))+' m maximum intermediate offset. ':''}Offsets are not routed or drawn.</p><p>Verify closures, vehicle restrictions and overnight permission with the land manager.</p>`;
      if(infoPage==='directions'){info.innerHTML='<h3>To the start</h3><p>'+esc(route.start?.name||'Selected start')+'</p>'+directions(route.start.coord)+'<button class="plan-export">Export GPX draft</button>';info.querySelector('.plan-export').onclick=exportRoute;}
      if(infoPage==='forecast'){
        const zones=route.hazards?.zones||[];zonePage=Math.max(0,Math.min(zones.length-1,zonePage));const z=zones[zonePage],level={1:'1 · Low',2:'2 · Moderate',3:'3 · Considerable',4:'4 · High',5:'5 · Extreme'}[+z?.danger_level]||'No rating';
        info.innerHTML=`<p>${esc(route.day||'Forecast date unavailable')}${route.forecast_stale?' · Out of date':''}${route.forecast_demo?' · Demo':''}</p><h3>${esc(level)}</h3><p class="plan-zone-name">${esc(z?.name||'No forecast region intersects this route.')}</p><p>${((route.hazards?.uncovered_m||0)/1609.344).toFixed(1)} mi outside coverage. Regional ratings do not establish route safety.</p>${zones.length>1?'<div class="plan-pager"><button data-zone-prev aria-label="Previous forecast region">←</button><span>'+(zonePage+1)+' / '+zones.length+'</span><button data-zone-next aria-label="Next forecast region">→</button></div>':''}`;
        if(zones.length>1){info.querySelector('[data-zone-prev]').disabled=zonePage===0;info.querySelector('[data-zone-next]').disabled=zonePage===zones.length-1;info.querySelector('[data-zone-prev]').onclick=()=>{zonePage--;render();};info.querySelector('[data-zone-next]').onclick=()=>{zonePage++;render();};}
      }

    }
    $('planInfoSelect').onchange=e=>{infoPage=e.target.value;render();window.dispatchEvent(new Event('resize'));};
    const observer=new MutationObserver(()=>{if(page==='stops')renderStops();});observer.observe($('viaWaypoints'),{childList:true});
    function size(){const host=$('workspace');if(root.hidden){if(ownedHeight&&host.style.getPropertyValue('height')===ownedHeight){previousHeight?.value?host.style.setProperty('height',previousHeight.value,previousHeight.priority):host.style.removeProperty('height');}ownedHeight=null;previousHeight=null;return;}if(!previousHeight)previousHeight={value:host.style.getPropertyValue('height'),priority:host.style.getPropertyPriority('height')};const target=page==='stops'?(getRoute()||getStops().length>2?635:550):page==='ask'?555:root.classList.contains('has-options')?595:555,limit=Math.max(340,Math.min(670,innerHeight-host.getBoundingClientRect().top-16));ownedHeight=Math.min(target,limit)+'px';if(host.style.getPropertyValue('height')!==ownedHeight)host.style.setProperty('height',ownedHeight,'important');const available=root.parentElement.getBoundingClientRect().bottom-root.getBoundingClientRect().top-12;root.style.setProperty('height',Math.max(240,available)+'px','important');}new ResizeObserver(size).observe(root.parentElement);window.addEventListener('resize',size);new MutationObserver(size).observe(root,{attributes:true,attributeFilter:['hidden']});requestAnimationFrame(size);
    show('stops');return {show,refresh:render,results:()=>show('plan'),message:text=>{const el=$('aiProgress');el.hidden=false;el.className='ai-progress error';$('progressTitle').textContent=text;$('progressNote').textContent='';$('cancelAI').hidden=true;}};
  }
  return {init};
})();
