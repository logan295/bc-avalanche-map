/* Google Weather: historical snowfall and forecasts remain separate sourced periods. */
const WeatherData={
 number:value=>Number.isFinite(value)?value:null,
 cardinal(value){const label=String(value||'').replaceAll('NORTH','N').replaceAll('SOUTH','S').replaceAll('EAST','E').replaceAll('WEST','W').replaceAll('_','');return /^[NSEW]{1,3}$/.test(label)?label:'';},
 total(hours,field){let value=0,count=0,unit=null;for(const h of hours){const p=h.precipitation?.[field];if(Number.isFinite(p?.quantity)){value+=p.quantity;count++;unit=p.unit||unit;}}return{value:count?value:null,count,total:hours.length,unit};},
 daysAmount(day,field){const parts=[day.daytimeForecast,day.nighttimeForecast],values=parts.map(p=>p?.precipitation?.[field]?.quantity);return{value:values.every(Number.isFinite)?values.reduce((a,b)=>a+b,0):null,unit:parts.find(p=>p?.precipitation?.[field]?.unit)?.precipitation[field].unit};},
 convertAmount(value,from,to){const scale={INCHES:25.4,MILLIMETERS:1,CENTIMETERS:10};return Number.isFinite(value)&&value>=0&&scale[from]&&scale[to]?value*scale[from]/scale[to]:null;},
 period(hours,field,{unit='INCHES',past=false,now=Date.now()}={}){
  const H=3600000,anchor=Math.floor(now/H)*H,start=past?anchor-24*H:anchor,end=past?anchor:anchor+24*H,seen=new Map();
  for(const h of hours){const a=Date.parse(h.interval?.startTime),b=Date.parse(h.interval?.endTime);if(!Number.isFinite(a)||b-a!==H||a<start||b>end||a%H!==0)continue;const p=h.precipitation?.[field],value=this.convertAmount(p?.quantity,p?.unit,unit);if(value!=null&&!seen.has(a))seen.set(a,value);}
  const complete=seen.size===24,reported=seen.size?[...seen.values()].reduce((a,b)=>a+b,0):null;
  return{value:complete?reported:null,reported,count:seen.size,total:24,unit,complete,start,end};
 },
 dayTotal(day,field,unit){const values=[day.daytimeForecast,day.nighttimeForecast].map(p=>this.convertAmount(p?.precipitation?.[field]?.quantity,p?.precipitation?.[field]?.unit,unit));return{value:values.every(v=>v!=null)?values[0]+values[1]:null,unit};},
 icon(condition){const uri=condition?.iconBaseUri||'';return /^https:\/\/maps\.gstatic\.com\/weather\//.test(uri)?uri+'.svg':null;}
};
if(typeof module!=='undefined')module.exports=WeatherData;
function initGoogleWeather({getScene,esc}){
 const $=id=>document.getElementById(id),widget=$('weatherWidget'),cache=new Map();
 let coord=null,name='Map location',units='IMPERIAL',serial=0,controller=null,data={},keyPromise=null,pending=null,pendingKey=null;
 const unit=()=>units==='IMPERIAL'?'INCHES':'MILLIMETERS',fmt=(v,d=0)=>Number.isFinite(v)?v.toFixed(d):'—';
 const amount=(value,sourceUnit)=>{const v=WeatherData.convertAmount(value,sourceUnit,unit());return v==null?'—':fmt(v,2)+' '+(units==='IMPERIAL'?'in':'mm');};
 const icon=condition=>{const url=WeatherData.icon(condition);return url?`<img src="${esc(url)}" alt="${esc(condition.description?.text||'Weather')}" loading="lazy">`:uiIcon('weather');};
 const failure=(result,section)=>result?.pending?'<p class="weather-wait">Loading '+esc(section.toLowerCase())+'…</p>':result?.ok?'':`<p class="weather-error">${esc(section)}: ${esc(result?.error||'Unavailable at this location.')}</p>`;
 function time(value,options={}){try{const zone=data.current?.value?.timeZone?.id||data.history?.value?.timeZone?.id||data.hourly?.value?.timeZone?.id;return new Date(value).toLocaleString(undefined,{hour:'numeric',minute:'2-digit',...(zone?{timeZone:zone}:{}),...options});}catch(_){return'Time unavailable';}}
 async function api(path,extra,signal,position){
  if(!keyPromise)keyPromise=fetch('/api/config').then(r=>r.json()).then(c=>{if(!c.google_maps_api_key)throw new Error('Google Maps key is not configured.');return c.google_maps_api_key;});
  const key=await keyPromise;if(signal.aborted)throw Object.assign(new Error('Cancelled'),{name:'AbortError'});
  const params=new URLSearchParams({key,'location.latitude':position[1],'location.longitude':position[0],...extra});
  const response=await fetch('https://weather.googleapis.com/v1/'+path+':lookup?'+params,{signal});
  if(!response.ok){let reason='';try{const body=await response.json();reason=body.error?.details?.find(d=>d.reason)?.reason||body.error?.status||'';}catch(_){}
   if(reason)console.warn('Google Weather '+path+': '+response.status+' '+reason);
   if(response.status===403){const messages={API_KEY_SERVICE_BLOCKED:'Allow Weather API in this key’s API restrictions.',SERVICE_DISABLED:'Enable Weather API in the key’s Google Cloud project.',API_KEY_HTTP_REFERRER_BLOCKED:'Allow this localhost website in the key’s website restrictions.',BILLING_DISABLED:'Enable Weather API billing in this Google Cloud project.'};throw new Error(messages[reason]||'Google Weather access was denied. Check API access and key restrictions.');}
   if(response.status===429)throw new Error('Weather quota reached. Retry after the project limit resets.');if(response.status===404)throw new Error('No weather coverage at this location.');throw new Error('Google Weather could not load this section ('+response.status+').');
  }return response.json();
 }
 async function history(extra,signal,position){let result=await api('history/hours',extra,signal,position),hours=[...(result.historyHours||[])],token=result.nextPageToken;const seen=new Set();for(let i=0;token&&i<3&&!seen.has(token);i++){seen.add(token);const page=await api('history/hours',{...extra,pageToken:token},signal,position);hours.push(...(page.historyHours||[]));token=page.nextPageToken;}return{...result,historyHours:hours,nextPageToken:token};}
 function snowTile(label,result,period){return`<div class="weather-snow-tile"><span>${label}</span><strong>${result?.pending?'…':amount(period.value,period.unit)}</strong><span>${result?.pending?'Loading…':period.complete?'24 / 24 hours':period.count?'Partial · '+period.count+' / 24h':'Unavailable'}</span></div>`;}
 function render(){
  const c=data.current?.value,hourly=data.hourly?.value?.forecastHours||[],past=data.history?.value?.historyHours||[],daily=data.daily?.value?.forecastDays||[],alerts=data.alerts?.value?.weatherAlerts||data.alerts?.value?.publicAlerts||[],target=unit();
  $('weatherLocation').textContent=name;$('weatherCoordinates').textContent=coord?coord[1].toFixed(4)+', '+coord[0].toFixed(4):'';
  $('weatherUnits').querySelectorAll('button').forEach(b=>{const active=b.dataset.units===units;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
  $('weatherCurrent').innerHTML=c?`<div class="weather-current-main"><div><div class="weather-temperature">${fmt(c.temperature?.degrees)}°${units==='IMPERIAL'?'F':'C'}</div><p>${esc(c.weatherCondition?.description?.text||'Condition not reported')}</p><span>Feels like ${fmt(c.feelsLikeTemperature?.degrees)}° · ${c.currentTime?time(c.currentTime):'Time unavailable'}</span></div>${icon(c.weatherCondition)}</div><div class="weather-metric-grid"><div><span>Cloud</span><strong>${fmt(c.cloudCover)}%</strong></div><div><span>Wind ${esc(WeatherData.cardinal(c.wind?.direction?.cardinal))}</span><strong>${fmt(c.wind?.speed?.value)} ${units==='IMPERIAL'?'mph':'km/h'}</strong></div><div><span>Humidity</span><strong>${fmt(c.relativeHumidity)}%</strong></div></div>`:failure(data.current,'Current weather');
  const previous=WeatherData.period(past,'snowQpf',{unit:target,past:true}),next=WeatherData.period(hourly,'snowQpf',{unit:target}),liquid=WeatherData.period(hourly,'qpf',{unit:target});
  $('weatherTotals').innerHTML=snowTile('Past 24h snow',data.history,previous)+snowTile('Next 24h snow',data.hourly,next);
  $('weatherHistoryStatus').innerHTML=data.history?.ok||data.history?.pending?'':failure(data.history,'Past snowfall');
  $('weatherHourly').innerHTML=data.hourly?.ok?`<div class="weather-hour-list">${hourly.slice(0,24).map(h=>{const p=h.precipitation||{},hour=h.displayDateTime?.hours;return`<div class="weather-hour"><span>${hour==null?'—':String(hour).padStart(2,'0')+':00'}</span>${icon(h.weatherCondition)}<span>${fmt(h.temperature?.degrees)}°</span><span>${fmt(p.probability?.percent)}% ${esc(p.probability?.type?.toLowerCase().replaceAll('_',' ')||'')}</span><span>Snow ${amount(p.snowQpf?.quantity,p.snowQpf?.unit)}</span><span>Liquid ${amount(p.qpf?.quantity,p.qpf?.unit)} · Ice ${amount(h.iceThickness?.thickness,h.iceThickness?.unit)}</span></div>`;}).join('')}</div>`:failure(data.hourly,'Hourly forecast');
  const cards=daily.slice(0,10).map(d=>{const date=d.displayDate,dt=date?new Date(Date.UTC(date.year,date.month-1,date.day)):null,day=d.daytimeForecast||{},snow=WeatherData.dayTotal(d,'snowQpf',target),rain=WeatherData.dayTotal(d,'qpf',target);return`<div class="weather-day"><div class="weather-day-top"><strong>${dt?dt.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}):'Date unknown'}</strong>${icon(day.weatherCondition)}<span>${fmt(d.maxTemperature?.degrees)}° / ${fmt(d.minTemperature?.degrees)}°</span></div><div class="weather-day-bottom"><span>${esc(day.weatherCondition?.description?.text||'Not reported')}</span><span>Snow ${amount(snow.value,snow.unit)} · ${fmt(day.precipitation?.probability?.percent)}%</span></div><details><summary>Day & night detail</summary><p>Liquid ${amount(rain.value,rain.unit)}</p>${[['Day',d.daytimeForecast],['Night',d.nighttimeForecast]].map(([label,p])=>`<p>${label}: ${fmt(p?.precipitation?.probability?.percent)}% ${esc(p?.precipitation?.probability?.type?.toLowerCase().replaceAll('_',' ')||'unreported')} · Ice ${amount(p?.iceThickness?.thickness,p?.iceThickness?.unit)}</p>`).join('')}</details></div>`;});
  $('weatherDaily').innerHTML=data.daily?.ok?(cards.length?cards.slice(0,3).join('')+(cards.length>3?'<details class="weather-more-days"><summary>Next '+(cards.length-3)+' days</summary>'+cards.slice(3).join('')+'</details>':''):'<p class="weather-wait">No daily periods returned.</p>'):failure(data.daily,'Daily forecast');
  $('weatherAlerts').innerHTML=data.alerts?.ok?(alerts.length?alerts.map(a=>`<details class="weather-alert"><summary>${uiIcon('shield')}<span>${esc(a.alertTitle?.text||a.eventType||'Weather alert')}</span></summary><p>${esc(typeof a.description==='string'?a.description:a.description?.text||'Details not supplied.')}</p>${(Array.isArray(a.instruction)?a.instruction:[a.instruction]).filter(Boolean).map(t=>`<p>${esc(t)}</p>`).join('')}<span>${esc(a.dataSource?.name||'Google Public Alerts')}</span></details>`).join(''):''):(data.alerts?.pending?'':failure(data.alerts,'Weather alerts'));
  const partial=p=>p.reported==null?'Unavailable':amount(p.reported,p.unit)+' reported across '+p.count+' / 24 hours';
  $('weatherSource').innerHTML=`<p>Google Weather history: ${esc(partial(previous))}. The requested history ends ${esc(time(previous.end,{month:'short',day:'numeric'}))}.</p><p>Next 24h liquid: ${esc(liquid.complete?amount(liquid.value,liquid.unit):partial(liquid))}. Forecast periods begin at the current hour.</p><p>Historical snow is Google’s location estimate for completed hours, not a snow-stake measurement. Missing, duplicate or stale hours do not count toward a complete total.</p><p>${data.alerts?.ok&&!alerts.length?'No active alerts returned. ':''}<a href="https://developers.google.com/maps/documentation/weather/hourly-history" target="_blank" rel="noopener">About Google weather history ↗</a></p>`;
 }
 async function lookup(position,label,{show=true,force=false}={}){
  if(!position?.every(Number.isFinite)||Math.abs(position[1])>90||Math.abs(position[0])>180)return;
  coord=[...position];name=label||'Map location';MapUI.selectLocation(position);if(show)MapUI.open('weather');$('weatherLocation').textContent=name;getScene()?.setWeatherPoint?.(position);
  const cacheKey=units+':'+position.map(v=>v.toFixed(4)).join(','),hit=cache.get(cacheKey);if(!force&&pending&&pendingKey===cacheKey)return pending;
  const run=++serial;controller?.abort();pending=null;pendingKey=null;
  if(!force&&hit&&Date.now()<hit.expires){data=hit.data;$('weatherLoading').hidden=true;$('weatherBody').hidden=false;render();return;}
  if(force)keyPromise=null;controller=new AbortController();const requestController=controller,requestPosition=[...position],requestUnits=units,timer=setTimeout(()=>requestController.abort(),18000);
  const sections=[['current','currentConditions',{unitsSystem:requestUnits}],['history','history/hours',{unitsSystem:requestUnits,hours:24,pageSize:24}],['hourly','forecast/hours',{unitsSystem:requestUnits,hours:24,pageSize:24}],['daily','forecast/days',{unitsSystem:requestUnits,days:10,pageSize:10}],['alerts','publicAlerts',{pageSize:100}]];
  data=Object.fromEntries(sections.map(([id])=>[id,{pending:true}]));$('weatherLoading').hidden=false;$('weatherBody').hidden=false;pendingKey=cacheKey;render();
  pending=(async()=>{await Promise.allSettled(sections.map(async([id,path,extra])=>{try{const value=id==='history'?await history(extra,requestController.signal,requestPosition):await api(path,extra,requestController.signal,requestPosition);if(run===serial)data[id]={ok:true,value};}catch(e){if(run===serial)data[id]={ok:false,error:e.name==='AbortError'?'Request timed out or was cancelled.':e.message};}if(run===serial)render();}));
   clearTimeout(timer);if(run!==serial)return;pending=null;pendingKey=null;
   if(Object.values(data).some(r=>r.ok)){cache.delete(cacheKey);cache.set(cacheKey,{expires:Date.now()+(Object.values(data).every(r=>r.ok)?300000:30000),data});while(cache.size>24)cache.delete(cache.keys().next().value);}
   $('weatherLoading').hidden=true;$('weatherBody').hidden=false;render();
  })();return pending;
 }
 $('closeWeather').onclick=()=>{widget.hidden=true;};$('weatherUnits').querySelectorAll('button').forEach(b=>b.onclick=()=>{if(units===b.dataset.units)return;units=b.dataset.units;if(coord)lookup(coord,name);});
 $('weatherTheme').onclick=()=>{widget.classList.toggle('weather-dark');MapUI.refresh();};$('refreshWeather').onclick=()=>{if(coord)lookup(coord,name,{force:true});};
 const atCenter=()=>{const p=getScene()?.center;if(p)lookup([p.lng,p.lat],'Map center');};$('weatherMapCenter').onclick=atCenter;$('weatherAtCenter').onclick=()=>coord?lookup(coord,name):atCenter();
 document.addEventListener('weather-lookup',e=>lookup(e.detail.coord,e.detail.name,{show:e.detail.show!==false}));
 return{lookup,show:()=>{if(coord)MapUI.open('weather');}};
}
