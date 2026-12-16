/* Compact marine views: no scrolling, only useful forecast pages. */
const SurfForecast=(()=>{
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const finite=n=>typeof n==='number'&&Number.isFinite(n);
 let active=null,units='imperial';try{units=localStorage.getItem('bc-surf-units')==='metric'?'metric':'imperial';}catch(_){}
 function quantity(value,type){if(!finite(value))return '—';if(type==='height')return (units==='imperial'?value*3.28084:value).toFixed(1).replace(/^-0[.]0$/,'0.0')+(units==='imperial'?' ft':' m');if(type==='temperature')return Math.round(units==='imperial'?value*9/5+32:value)+(units==='imperial'?'°F':'°C');if(type==='wind')return Math.round(value)+' kt';if(type==='period')return value.toFixed(1)+' s';return String(value);}
 function direction(degrees){if(!finite(degrees))return '—';const names=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];return names[Math.round(((degrees%360)+360)%360/22.5)%16]+' '+Math.round(degrees)+'°';}
 const localTime=(seconds,options={hour:'numeric'})=>finite(seconds)?new Date(seconds*1000).toLocaleString(undefined,{timeZone:'America/Los_Angeles',...options}):'Unavailable';
 const colors=['#61ecff','#c6a1ff','#ffbf73'];
 const partitions=[['swell_wave','Primary'],['secondary_swell_wave','Secondary'],['wind_wave','Wind sea']];
 function rose(data){
   const arrows=partitions.map(([key],i)=>{
     const a=data[key+'_direction'];
     if(!finite(a)||!(data[key+'_height']>0))return '';
     return '<g transform="rotate('+a+' 55 55)" stroke="'+colors[i]+'" stroke-linecap="round" stroke-width="3.5" fill="none"><path d="M55 18V42m-6-6 6 6 6-6"/></g>';
   });
   return '<svg class="swell-rose" viewBox="0 0 110 110" aria-label="Swell and wind waves travel inward from these bearings" role="img"><g fill="none" stroke="#b5edff44"><circle cx="55" cy="55" r="38"/><circle cx="55" cy="55" r="25" stroke-dasharray="2 3"/><path d="M55 15v80M15 55h80"/></g><g fill="#e0f6ff" text-anchor="middle" font-size="11"><text x="55" y="11">N</text><text x="103" y="59">E</text><text x="55" y="107">S</text><text x="7" y="59">W</text></g>'+arrows.join('')+'<circle cx="55" cy="55" r="3" fill="#fff"/></svg>';
 }
 function components(data){
   return partitions.map(([key,label],i)=>`<div class="sea-part" style="--sea:${colors[i]}"><b>${label}</b><strong>${quantity(data[key+'_height'],'height')}</strong><span>${quantity(data[key+'_period'],'period')}</span><span>${direction(data[key+'_direction'])}</span></div>`).join('');
 }
 function grid(items){
   return '<div class="sea-grid">'+items.map(([label,value])=>`<div><small>${label}</small><strong>${value}</strong></div>`).join('')+'</div>';
 }
 function snapshot(data,wind){
   const height=quantity(data.wave_height,'height'),period=quantity(data.wave_period,'period');
   return `<div class="sea-hero">${rose(data)}<div><small>Combined waves</small><strong>${height}</strong><span>${period} · ${direction(data.wave_direction)}</span></div></div>
    <div class="sea-head"><span>System</span><span>Height</span><span>Period</span><span>From</span></div>${components(data)}
    ${grid([['Wind from '+direction(wind.wind_direction_10m).split(' ')[0],quantity(wind.wind_speed_10m,'wind')],['Gusts',quantity(wind.wind_gusts_10m,'wind')],['Water',quantity(data.sea_surface_temperature,'temperature')]])}`;
 }
 function sample(series,i){
   return Object.fromEntries(Object.entries(series).map(([key,values])=>[key,values?.[i]]));
 }
 function outlook(state,h,wh){
   const times=h.time||[];
   const labels=state.labels??=times.map(t=>localTime(t,{weekday:'short',day:'numeric',month:'short'}));
   const days=[...new Set(labels)];
   if(!days.length)return 'Hourly forecast unavailable.';
   const index=state.index??Math.max(0,times.findIndex(t=>t>=(state.data.forecast.current?.time||Date.now()/1000)));
   const day=days.indexOf(labels[index]),indices=times.map((_,i)=>i).filter(i=>labels[i]===days[day]);
   const ref=sample(h,index),wind=sample(wh,wh.time?.indexOf(times[index]));
   const values=indices.map(i=>h.wave_height?.[i]).filter(finite),max=values.length?Math.max(...values):null;
   const bars=indices.map(i=>{
     const v=h.wave_height?.[i],size=finite(v)&&max>0?Math.max(2,v/max*100):0;
     return `<i style="height:${size}%" class="${i===index?'sea-chosen':''}"></i>`;
   }).join('');
   return `<div class="sea-day"><button data-day="-1" aria-label="Previous day" ${day===0?'disabled':''}>‹</button>
    <b>${esc(days[day])} · ${esc(localTime(times[index]))} PT</b><button data-day="1" aria-label="Next day" ${day===days.length-1?'disabled':''}>›</button></div>
    <div class="sea-scale"><span>Combined waves</span><span>High ${quantity(max,'height')}</span></div>
    <div class="sea-chart">${bars}<input type="range" min="${indices[0]}" max="${indices.at(-1)}" value="${index}" aria-label="Forecast hour" aria-valuetext="${esc(localTime(times[index]))} Pacific"></div>
    <div class="sea-scale"><span>12 am</span><span>6 am</span><span>Noon</span><span>6 pm</span><span>11 pm</span></div>
    <div class="sea-head"><span>System</span><span>Height</span><span>Period</span><span>From</span></div>${components(ref)}
    ${grid([['Waves',quantity(ref.wave_height,'height')],['Wind · '+direction(wind.wind_direction_10m).split(' ')[0],quantity(wind.wind_speed_10m,'wind')],['MSL',quantity(ref.sea_level_height_msl,'height')]])}`;
 }
 function render(state){
  if(active!==state||!state.host.isConnected)return;
  const reportHost=state.host.querySelector('#placeReportMount'),r=state.data,d=r?.forecast,c=d?.current||{},h=d?.hourly||{},w=r?.wind?.current||{},wh=r?.wind?.hourly||{};
  let content='';
  if(state.error)content=`<p role="alert">${esc(state.error)}</p><button class="surf-retry">Retry forecast</button>`;
  else if(!r)content='<p role="status">Loading waves and wind…</p>';
  else if(state.view==='now')content=`<div class="sea-stamp">Model · ${esc(localTime(c.time,{weekday:'short',hour:'numeric',minute:'2-digit'}))} PT</div>${snapshot(c,w)}<button class="sea-coast">View Oregon swell map ↗</button>`;
  else if(state.view==='outlook')content=outlook(state,h,wh);
  else if(state.view==='info'){
   const daily=r.wind?.daily||{},clock=v=>finite(v)?esc(localTime(v,{hour:'numeric',minute:'2-digit'})):'—';
   const current=finite(c.ocean_current_velocity)?(c.ocean_current_velocity/1.852).toFixed(1)+' kt':'—';
   content=grid([['Sunrise PT',clock(daily.sunrise?.[0])],['Sunset PT',clock(daily.sunset?.[0])],['Sea · MSL',quantity(c.sea_level_height_msl,'height')],['Current',current],['Flows to',direction(c.ocean_current_direction)],['Wind from',direction(w.wind_direction_10m)]])+
     `<div class="sea-notes">Sea level includes tides and weather relative to mean sea level. Coastal estimates can be inaccurate. Do not use for navigation.<br><br>${esc(state.feature.properties.location_accuracy)}<br>Marine grid · ${d.latitude.toFixed(3)}, ${d.longitude.toFixed(3)}<br><a href="${esc(state.feature.properties.source_url)}" target="_blank" rel="noopener noreferrer">Spot source ↗</a>${state.feature.properties.coordinate_source_url?' · <a href="'+esc(state.feature.properties.coordinate_source_url)+'" target="_blank" rel="noopener noreferrer">Location source ↗</a>':''}</div>`;
  }
  state.host.innerHTML=`<section class="surf-forecast" aria-label="Marine forecast"><nav class="surf-tabs" aria-label="Surf details">${[['now','Now'],['outlook','7 days'],['place','Place'],['info','Sea']].map(([id,label])=>`<button data-view="${id}" aria-pressed="${state.view===id}">${label}</button>`).join('')}</nav><div class="surf-page" ${state.view==='place'?'hidden':''}>${content}</div><div class="surf-about-target" ${state.view!=='place'?'hidden':''}></div>${state.view==='place'?'':`<div class="sea-disclaimer">Modeled significant heights, not breaking surf.</div><div class="surf-bottom"><a href="https://open-meteo.com/en/docs/marine-weather-api" target="_blank" rel="noopener noreferrer">Open-Meteo ↗</a>${state.view!=='place'?`<div class="surf-units"><button data-units="imperial" aria-pressed="${units==='imperial'}">ft / °F</button><button data-units="metric" aria-pressed="${units==='metric'}">m / °C</button></div>`:''}</div>`}</section>`;
  const target=state.host.querySelector('.surf-about-target');if(reportHost)target.append(reportHost);else{const host=document.createElement('div');host.id='placeReportMount';target.append(host);}
  state.host.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>{state.view=button.dataset.view;render(state);});
  state.host.querySelectorAll('[data-units]').forEach(button=>button.onclick=()=>{units=button.dataset.units;try{localStorage.setItem('bc-surf-units',units);}catch(_){}render(state);});
  state.host.querySelector('.sea-coast')?.addEventListener('click',()=>document.dispatchEvent(new Event('show-swell')));
  function bindForecast(){
    const slider=state.host.querySelector('.sea-chart input');
    if(!slider)return;
    const pane=state.host.querySelector('.surf-page');
    slider.oninput=()=>{
      state.index=Number(slider.value);
      const fresh=document.createElement('div');
      fresh.innerHTML=outlook(state,h,wh);
      slider.setAttribute('aria-valuetext',fresh.querySelector('input').getAttribute('aria-valuetext'));
      // Keep the live slider in the DOM throughout a touch drag.
      pane.querySelector('.sea-day b').textContent=fresh.querySelector('.sea-day b').textContent;
      pane.querySelectorAll('.sea-chart i').forEach((bar,i)=>bar.classList.toggle('sea-chosen',i+Number(slider.min)===state.index));
      const values=fresh.querySelectorAll('.sea-part,.sea-grid');
      pane.querySelectorAll('.sea-part,.sea-grid').forEach((row,i)=>row.replaceWith(values[i]));
    };
    state.host.querySelectorAll('[data-day]').forEach(button=>button.onclick=()=>{
      state.index=Math.min(h.time.length-1,Math.max(0,Number(slider.value)+24*Number(button.dataset.day)));render(state);
    });
  }
  bindForecast();
  state.host.querySelector('.surf-retry')?.addEventListener('click',()=>load(state));
 }
 async function load(state){state.controller?.abort();state.controller=new AbortController();state.error=null;render(state);try{const response=await fetch('/api/marine?spot='+encodeURIComponent(state.feature.properties.id),{signal:state.controller.signal});const data=await response.json();if(!response.ok)throw new Error(data.error||'Marine forecast is unavailable.');if(active!==state)return;state.data=data;}catch(error){if(error.name==='AbortError'||active!==state)return;state.error=error.message;}render(state);}
 function reset(){active?.controller?.abort();active=null;document.getElementById('detailBody')?.removeAttribute('data-kind');}
 function mount(feature){reset();const body=document.getElementById('detailBody');body.dataset.kind='surf';const host=document.createElement('div');host.id='surfForecastMount';body.querySelector('h2').after(host);const state=active={feature,host,view:'now'};load(state);}
 async function initDirectory({onSelect,onChange}){
  const row=document.getElementById('surfOn')?.closest('.layer-row'),option=document.querySelector('#activity option[value="surf"]');
  if(row)row.hidden=false;if(option)option.hidden=false;
  const section=document.createElement('section');section.id='surfDirectory';section.className='surf-directory';section.innerHTML='<div class="section-title"><h2>Oregon surf</h2><button class="text-button surf-coast">Coast view</button></div><label class="sr-only" for="surfSearch">Find an Oregon surf spot</label><input id="surfSearch" class="route-field" placeholder="Find a surf spot"><p class="surf-directory-count" role="status">Loading spots…</p><div class="surf-spots-list"></div><div class="surf-directory-pager"></div><p class="source-line">Approximate spot locations · source links in Details</p>';
  document.getElementById('destinationList').before(section);
  try{
   const response=await fetch('/api/surf-spots');if(!response.ok)throw new Error('Surf directory could not load.');const collection=await response.json(),features=collection.features;
   const input=section.querySelector('#surfSearch'),list=section.querySelector('.surf-spots-list'),count=section.querySelector('.surf-directory-count'),pager=section.querySelector('.surf-directory-pager');let page=0;
   function show(){const q=input.value.toLowerCase().trim(),found=features.filter(f=>[f.properties.name,...(f.properties.aliases||[])].some(n=>n.toLowerCase().includes(q))),pages=Math.max(1,Math.ceil(found.length/3));page=Math.min(page,pages-1);count.textContent=(q?found.length+' matching spots':features.length+' documented spots');const rows=found.slice(page*3,page*3+3);list.innerHTML=rows.map((f,i)=>`<button class="destination-row" data-surf="${i}"><span class="destination-icon">${categoryBadgeHTML(f.properties)}</span><span class="zone-copy"><strong>${esc(f.properties.name)}</strong><small>Surf spot</small></span><span class="chevron">›</span></button>`).join('')||'<p>No matching surf spots.</p>';list.querySelectorAll('button').forEach(b=>b.onclick=()=>onSelect(rows[+b.dataset.surf]));pager.innerHTML=`<button data-step="-1" ${page===0?'disabled':''}>← Back</button><span>${page+1} / ${pages}</span><button data-step="1" ${page+1===pages?'disabled':''}>Next →</button>`;pager.querySelectorAll('button').forEach(b=>b.onclick=()=>{page+=Number(b.dataset.step);show();});}
   show();input.oninput=()=>{page=0;show();};
   section.querySelector('.surf-coast').onclick=()=>document.dispatchEvent(new CustomEvent('surf-coast-view',{detail:features.map(f=>f.geometry.coordinates)}));
   const toggle=document.getElementById('surfOn');
   toggle.addEventListener('change',onChange);
   return collection;
  }catch(error){section.querySelector('.surf-directory-count').textContent=error.message;return {type:'FeatureCollection',features:[]};}
 }
 document.addEventListener('detail-closed',reset);document.addEventListener('place-context-change',reset);
 return {mount,initDirectory,quantity,direction,sample,components};
})();
if(typeof module!=='undefined')module.exports=SurfForecast;
