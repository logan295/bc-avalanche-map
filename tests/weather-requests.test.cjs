const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({deferKey=false}={}){
 const elements=new Map(),unitButtons=['IMPERIAL','METRIC'].map(units=>({dataset:{units},classList:{toggle(){}},setAttribute(){}}));
 const el=id=>{if(!elements.has(id))elements.set(id,{hidden:false,textContent:'',innerHTML:'',querySelectorAll:()=>id==='weatherUnits'?unitButtons:[],classList:{toggle(){},contains(){return false;}}});return elements.get(id);};
 let opened=0,calls=[],releaseKey,configCalls=0,clock=Date.now();class Clock extends Date{static now(){return clock;}}
 const context={module:{exports:{}},document:{getElementById:el,addEventListener(){}},MapUI:{selectLocation(){},open(){opened++;},refresh(){}},uiIcon:()=>'',URLSearchParams,AbortController,setTimeout,clearTimeout,console,Date:Clock,
 fetch:async(url,{signal}={})=>{if(url==='/api/config'){configCalls++;if(deferKey)await new Promise(r=>releaseKey=r);return{json:async()=>({google_maps_api_key:'test-key'})};}return new Promise(resolve=>calls.push({url,signal,resolve:(payload,status=200)=>resolve({ok:status===200,status,json:async()=>payload||(url.includes('currentConditions')?{temperature:{degrees:21}}:{})})}));}};
 vm.createContext(context);vm.runInContext(fs.readFileSync('static/weather.js','utf8'),context);const weather=context.initGoogleWeather({getScene:()=>null,esc:String});
 return{weather,el,unitButtons,calls,get opened(){return opened;},get configCalls(){return configCalls;},releaseKey:()=>releaseKey(),advance:n=>clock+=n};
}
(async()=>{
 const f=fixture(),a=f.weather.lookup([-106,39],'First',{show:false}),duplicate=f.weather.lookup([-106,39],'First',{show:false});await tick();assert.equal(f.calls.length,5,'One parallel five-endpoint batch is deduplicated');assert.equal(f.opened,0);
 assert.ok(f.calls.some(c=>c.url.includes('/history/hours:lookup')&&c.url.includes('hours=24')&&c.url.includes('pageSize=24')));
 f.calls.find(c=>c.url.includes('currentConditions')).resolve();await tick();assert.ok(f.el('weatherCurrent').innerHTML.includes('21'),'Current weather renders before slower history/forecast endpoints');f.calls.filter(c=>!c.url.includes('currentConditions')).forEach(c=>c.resolve());await Promise.all([a,duplicate]);assert.equal(f.el('weatherLoading').hidden,true);
 await f.weather.lookup([-106,39],'First',{show:false});assert.equal(f.calls.length,5,'Fresh cache avoids all endpoints');
 const b=f.weather.lookup([-107,40],'Second',{show:false});await tick();assert.equal(f.calls.length,10);await f.weather.lookup([-106,39],'First',{show:false});assert.ok(f.calls.slice(5).every(c=>c.signal.aborted));const retained=f.el('weatherCurrent').innerHTML;f.calls.slice(5).forEach(c=>c.resolve());await b;assert.equal(f.el('weatherCurrent').innerHTML,retained,'Stale results cannot replace cached current selection');
 await f.weather.lookup([-106,39],'First');assert.equal(f.opened,1);assert.equal(f.calls.length,10);
 // Unit toggles isolate cache and cancel an older manual refresh.
 f.el('refreshWeather').onclick();await tick();assert.equal(f.calls.length,15);f.unitButtons[1].onclick();await tick();assert.equal(f.calls.length,20);assert.ok(f.calls.slice(10,15).every(c=>c.signal.aborted));assert.ok(f.calls.slice(15).filter(c=>!c.url.includes('publicAlerts')).every(c=>c.url.includes('unitsSystem=METRIC')));f.calls.slice(10).forEach(c=>c.resolve());await tick();
 // A delayed config response must not change coordinates or send cancelled requests.
 const delayed=fixture({deferKey:true}),old=delayed.weather.lookup([-106,39],'Old',{show:false}),fresh=delayed.weather.lookup([-120,44],'New',{show:false});await tick();delayed.releaseKey();await tick();assert.equal(delayed.calls.length,5);assert.ok(delayed.calls.every(c=>c.url.includes('location.latitude=44')&&c.url.includes('location.longitude=-120')));delayed.calls.forEach(c=>c.resolve());await Promise.all([old,fresh]);
 // Partial failures remain visible and get a short cache instead of refetching successes.
 const partial=fixture(),p=partial.weather.lookup([-106,39],'Partial',{show:false});await tick();partial.calls.forEach(c=>c.resolve(c.url.includes('history/hours')?{error:{status:'RESOURCE_EXHAUSTED'}}:{},c.url.includes('history/hours')?429:200));await p;assert.ok(partial.el('weatherHistoryStatus').innerHTML.includes('quota'));assert.ok(partial.el('weatherTotals').innerHTML.includes('Unavailable'));await partial.weather.lookup([-106,39],'Partial',{show:false});assert.equal(partial.calls.length,5);partial.advance(31000);const retried=partial.weather.lookup([-106,39],'Partial',{show:false});await tick();assert.equal(partial.calls.length,10);partial.calls.slice(5).forEach(c=>c.resolve());await retried;
 // History pagination cannot loop forever on a repeated server token.
 const pages=fixture(),paginated=pages.weather.lookup([-106,39],'Pages',{show:false});await tick();pages.calls.forEach(c=>c.resolve(c.url.includes('history/hours')?{historyHours:[],nextPageToken:'next'}:{}));await tick();assert.equal(pages.calls.length,6);assert.ok(pages.calls[5].url.includes('pageToken=next'));pages.calls[5].resolve({historyHours:[],nextPageToken:'next'});await paginated;assert.equal(pages.calls.length,6);
 console.log('Weather history parallelism, progressive display, cache, unit switches, cancellation, delayed-config coordinates, partial errors and pagination passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
