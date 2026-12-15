/* Small task views and measured click-through lists. Source DOM and handlers stay intact. */
function compactPagePlan(heights,budget){
 const pages=[];let page=[],used=0;
 for(let i=0;i<heights.length;i++){const h=Math.max(0,heights[i]);if(page.length&&used+h>budget){pages.push(page);page=[];used=0;}page.push(i);used+=h;}
 if(page.length)pages.push(page);return pages.length?pages:[[]];
}
if(typeof module!=='undefined')module.exports={compactPagePlan};
if(typeof document!=='undefined')(()=>{
 const $=id=>document.getElementById(id),pagers=new Set();let pending=false;
 function schedule(){if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;for(const p of pagers)p.layout();});}
 function visible(el){return el.isConnected&&el.getClientRects().length&&!el.closest('[hidden]');}
 function edge(el){const card=el.closest('dialog,#contextInspector,#workspace,#mapKeyWidget');if(!card)return innerHeight-30;const top=card.getBoundingClientRect().top,phone=innerWidth<=700,maximum=card.id==='workspace'?Math.min(560,innerHeight-(phone?104:112)):card.id==='contextInspector'?Math.min(550,innerHeight-(phone?104:100)):card.id==='mapKeyWidget'?Math.min(350,innerHeight-174):Math.min(550,innerHeight-120);const footer=card.querySelector('#inspectorFooter:not([hidden])');return Math.min(top+maximum-(footer?.getBoundingClientRect().height||0)-14,innerHeight-24);}
 class ClickPages{
  constructor(el,{label='results',items=()=>[...el.children],footerParent=el.parentNode,enabled=()=>true}={}){
   this.el=el;this.label=label;this.items=items;this.enabled=enabled;this.index=0;this.signature='';this.pages=[[]];
   this.footer=document.createElement('nav');this.footer.className='click-pagination';this.footer.setAttribute('aria-label',label+' pages');
   this.back=document.createElement('button');this.back.textContent='Previous';this.next=document.createElement('button');this.next.textContent='Next';this.info=document.createElement('span');this.info.className='click-page-label';this.info.setAttribute('aria-live','polite');this.footer.append(this.back,this.info,this.next);footerParent.append(this.footer);
   this.back.onclick=()=>this.go(this.index-1);this.next.onclick=()=>this.go(this.index+1);
   this.observer=new MutationObserver(schedule);this.observer.observe(el,{childList:true,characterData:true,subtree:true});pagers.add(this);schedule();
  }
  layout(){if(!visible(this.el)||!this.enabled()){this.footer.classList.add('compact-page-off');if(!this.enabled())this.el.querySelectorAll('.compact-page-off').forEach(n=>n.classList.remove('compact-page-off'));return;}
   this.nodes=this.items().filter(n=>n!==this.footer&&!n.hidden&&(getComputedStyle(n).display!=='none'||n.classList.contains('compact-page-off')));
   this.nodes.forEach(n=>n.classList.remove('compact-page-off'));this.footer.classList.remove('compact-page-off');
   let following=0;for(let n=this.el.nextElementSibling;n;n=n.nextElementSibling){if(n===this.footer||n.classList.contains('click-pagination')||!visible(n))continue;const css=getComputedStyle(n);following+=n.getBoundingClientRect().height+(parseFloat(css.marginTop)||0)+(parseFloat(css.marginBottom)||0);}
   const top=this.el.getBoundingClientRect().top,budget=Math.max(64,edge(this.el)-top-48-following);
   const heights=this.nodes.map(n=>{const c=getComputedStyle(n);return n.getBoundingClientRect().height+(parseFloat(c.marginTop)||0)+(parseFloat(c.marginBottom)||0);});
   const sig=Math.round(budget)+'/'+this.nodes.map(n=>n.textContent).join('|');if(sig!==this.signature){this.signature=sig;this.index=0;}
   this.pages=compactPagePlan(heights,budget);this.index=Math.min(this.index,this.pages.length-1);this.paint();
  }
  paint(){const on=new Set(this.pages[this.index]);this.nodes.forEach((n,i)=>n.classList.toggle('compact-page-off',!on.has(i)));this.footer.classList.toggle('compact-page-off',this.pages.length<=1);this.back.disabled=this.index===0;this.next.disabled=this.index===this.pages.length-1;this.info.textContent=(this.index+1)+' / '+this.pages.length;}
  go(index){this.index=Math.max(0,Math.min(this.pages.length-1,index));this.paint();this.el.dispatchEvent(new CustomEvent('compact-page-changed',{bubbles:true}));}
  reveal(node){this.layout();const index=this.nodes.findIndex(n=>n===node||n.contains(node));const page=this.pages.findIndex(p=>p.includes(index));if(page>=0)this.go(page);}
  destroy(){pagers.delete(this);this.observer.disconnect();this.nodes?.forEach(n=>n.classList.remove('compact-page-off'));this.footer.remove();}
 }
 function flow(el,label){return new ClickPages(el,{label});}
 function shortParagraphs(root){for(const p of root.querySelectorAll('p:not([data-compact-text])')){const words=p.textContent.trim().split(/\s+/);p.dataset.compactText='true';if(words.length<=45||p.querySelector('a,button,input'))continue;const chunks=[];for(let i=0;i<words.length;i+=45){const part=p.cloneNode(false);part.textContent=words.slice(i,i+45).join(' ');part.dataset.compactText='true';chunks.push(part);}p.replaceWith(...chunks);}}
 function panel(label,nodes){const el=document.createElement('div');el.className='compact-view';el.dataset.viewLabel=label;el.append(...nodes.filter(Boolean));return el;}
 function deck(root,views,{before=null,label='View'}={}){
  const nav=document.createElement('nav');nav.className='compact-view-nav';nav.setAttribute('aria-label',label);const select=document.createElement('select');select.setAttribute('aria-label',label);views.forEach((v,i)=>{const o=document.createElement('option');o.value=i;o.textContent=v.dataset.viewLabel;select.append(o);});nav.append(select);
  const buttons=[];if(views.length<=3){nav.classList.add('compact-segments');views.forEach((v,i)=>{const b=document.createElement('button');b.textContent=v.dataset.viewLabel;b.onclick=()=>show(i);nav.append(b);buttons.push(b);});}
  root.insertBefore(nav,before);views.forEach(v=>root.append(v));
  function show(i){views.forEach((v,j)=>v.hidden=j!==i);buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));select.value=i;for(const p of pagers)p.layout();schedule();}
  select.onchange=()=>show(+select.value);show(0);return{show,views,nav};
 }
 function atomicFields(parent){const nodes=[...parent.children],out=[];for(let i=0;i<nodes.length;i++){const n=nodes[i];if(n.tagName==='LABEL'&&nodes[i+1]?.matches('input,select,.linear-select')){const pair=document.createElement('div');pair.className='compact-field';parent.insertBefore(pair,n);pair.append(n,nodes[++i]);out.push(pair);}else out.push(n);}return out;}
 function unwrapDetails(d){d.open=true;d.classList.add('compact-open-section');return d.querySelector(':scope > .layer-body,:scope > .preference-body')||d;}
 function layers(){const root=$('layersView'),details=[...root.querySelectorAll('.layer-section')],views=[];
  for(const d of details){const name=d.querySelector('summary')?.textContent.trim()||'Settings',body=unwrapDetails(d);d.dataset.compactLabel=name;const p=panel(name,[d]);views.push(p);atomicFields(body);flow(body,name);}
  const master=$('forecastOn').closest('.layer-master');const terrain=views.find(v=>v.dataset.viewLabel.includes('Terrain'));if(terrain)terrain.prepend(master);
  const statusList=document.createElement('div'),statusPanel=panel('Layer status',[statusList]);views.push(statusPanel);
  const controls=$('controls'); // Keep checkbox descendants inside #controls for existing state/count hooks.
  const nav=deck(root,views,{label:'Layer category'});controls.append(...views.filter(v=>v.querySelector('#op,#publicLandOn,#googleStyle')));root.append(controls);
  const statusButton=document.createElement('button');statusButton.className='layer-status-button';statusButton.type='button';statusButton.setAttribute('aria-label','Layer status');statusButton.title='Layer status';statusButton.innerHTML='<span aria-hidden="true"></span>';root.querySelector('.page-title h2').after(statusButton);statusButton.onclick=()=>nav.show(views.indexOf(statusPanel));
  function updateStatus({detail}){const jobs=[...detail.active,...detail.errors];statusButton.dataset.state=detail.active.length?'loading':detail.errors.length?'issues':'ready';statusList.replaceChildren();if(!jobs.length){const p=document.createElement('p');p.className='saved-library-empty';p.textContent='Your enabled layers are up to date.';statusList.append(p);}for(const job of jobs){const row=document.createElement('div');row.className='layer-status-row';const title=document.createElement('strong');title.textContent=job.label||'Map layer';const description=document.createElement('p');description.textContent=job.phase==='error'?'Temporarily unavailable. Toggle this layer to retry.':job.phase==='fetching'?'Fetching source data…':job.phase==='preparing'?'Preparing this map view…':job.total?job.done+' of '+job.total+' drawn':'Drawing map features…';row.append(title,description);statusList.append(row);}schedule();}
  document.addEventListener('layer-progress-updated',updateStatus);updateStatus({detail:{active:LayerLoadProgress.snapshot().filter(x=>x.phase!=='error'),errors:LayerLoadProgress.snapshot().filter(x=>x.phase==='error')}});flow(statusList,'layer status');
  root.classList.add('compact-task');return nav;
 }
 function discover(){const root=$('destinationsView'),title=root.querySelector('.page-title'),filter=root.querySelector('.filter-row'),areaList=$('destinationList'),near=$('nearbyList'),agency=root.querySelector('.agency-directory');
  areaList.hidden=true;$('toggleAreas').hidden=true;const areas=panel('Areas',[$('areaSearch'),filter,areaList,$('allAreasList'),$('toggleAreas')]);const nearbyHeading=[...root.querySelectorAll(':scope > .section-title')].find(el=>el!==title);
  const nearby=panel('Nearby',[nearbyHeading,$('recreationStatus'),root.querySelector('.trail-key'),$('featureType').closest('.linear-select')||$('featureType'),near]);
  const publicView=panel('Public routes',[$('publicRouteSearch'),$('publicRouteCount'),$('publicRouteList')]);agency?.remove();
  const recentList=document.createElement('div');recentList.className='recent-place-list';const recent=panel('Recent',[recentList]);
  function renderRecent(){recentList.replaceChildren();const rows=window.RecentPlaces?.list()||[];if(!rows.length){const p=document.createElement('p');p.className='saved-library-empty';p.textContent='Places you open will be here. Pick an area, or search above.';recentList.append(p);}for(const row of rows){const button=document.createElement('button');button.className='destination-row';button.innerHTML=categoryBadgeHTML(row.feature.properties);const copy=document.createElement('span');copy.className='zone-copy';const name=document.createElement('strong');name.textContent=row.feature.properties.name;const subtitle=document.createElement('small');subtitle.textContent='Open place';copy.append(name,subtitle);button.append(copy);button.onclick=()=>document.dispatchEvent(new CustomEvent('open-recent-place',{detail:row.feature}));recentList.append(button);}}
  document.addEventListener('recent-places-updated',renderRecent);renderRecent();
  const filterNodes=[...$('filterDialog').children].filter(n=>!n.matches('h2,#closeFilters,p.small')),filters=panel('Filters',filterNodes);$('closeFilters').textContent='Back to areas';$('closeFilters').className='text-button';$('closeFilters').removeAttribute('aria-label');filters.prepend($('closeFilters'));
  const views=[areas,recent,nearby,publicView,filters];const surf=$('surfDirectory');if(surf)views.splice(2,0,panel('Surf',[surf]));
  const controller=deck(root,views,{label:'Discover view'});flow(recentList,'recent places');flow(near,'nearby features');flow($('publicRouteList'),'public routes');flow(filters,'map filters');
  const applyFilters=$('applyFilters').onclick;$('openFilters').onclick=()=>controller.show(views.indexOf(filters));$('closeFilters').onclick=()=>controller.show(0);$('applyFilters').onclick=()=>{applyFilters?.();controller.show(0);};
  root.querySelector(':scope>.map-attribution')?.remove();root.classList.add('compact-task');
  new MutationObserver(()=>{const s=$('surfDirectory');if(!s||s.closest('.compact-view'))return;const p=panel('Surf',[s]);controller.views.push(p);const option=document.createElement('option');option.value=controller.views.length-1;option.textContent='Surf';controller.nav.querySelector('select').append(option);root.append(p);p.hidden=true;schedule();}).observe(root,{childList:true});
 }
 function controls(){const root=$('lookPanel'),camera=panel('Camera',[root.querySelector('.camera-console'),root.querySelector('.tilt-control')]),actions=panel('Map',[root.querySelector('.map-tool-actions'),$('inspectorHazards')]),preferences=panel('Preferences',[$('controlPreferences'),$('widgetOptions'),$('legend')]);const views=deck(root,[camera,actions,preferences],{label:'Map control view'});flow(camera,'camera controls');flow(actions,'map actions');for(const d of preferences.querySelectorAll('details')){d.open=true;d.classList.add('compact-open-section');}const prefs=flow(preferences,'preferences');root.classList.add('compact-task');
  $('navigationHelp').onclick=()=>{MapUI.open('tools');views.show(2);prefs.reveal($('controlPreferences'));};$('widgetSettings').onclick=()=>{MapUI.open('tools');views.show(2);prefs.reveal($('widgetOptions'));};$('resetWidgetLayout').addEventListener('click',()=>{$('widgetOptions').open=true;schedule();});
 }
 function weather(){const root=$('weatherBody'),now=panel('Now',[$('weatherCurrent'),$('weatherTotals'),$('weatherHistoryStatus')]),hourly=panel('Hourly',[$('weatherHourly')]),days=panel('Days',[$('weatherDaily')]),alerts=panel('Alerts',[$('weatherAlerts')]),about=panel('About',[$('weatherCoordinates'),$('weatherSource')]);
  root.querySelectorAll(':scope > details,:scope > h3').forEach(el=>el.remove());deck(root,[now,hourly,days,alerts,about],{label:'Weather view'});root.classList.add('compact-task');
  new ClickPages(now,{label:'current weather',items:()=>{const main=$('weatherCurrent').querySelector('.weather-current-main'),metrics=$('weatherCurrent').querySelector('.weather-metric-grid')||now.querySelector(':scope>.weather-metric-grid');if(main){now.querySelectorAll(':scope>.weather-metric-grid').forEach(old=>{if(old!==metrics)old.remove();});if(metrics&&$('weatherTotals').nextElementSibling!==metrics)$('weatherTotals').after(metrics);return[main,$('weatherTotals'),metrics,$('weatherHistoryStatus')].filter(Boolean);}return[...$('weatherCurrent').children,$('weatherTotals'),$('weatherHistoryStatus')];}});
  new ClickPages($('weatherHourly'),{label:'hourly forecast',items:()=>[...$('weatherHourly').querySelectorAll('.weather-hour')].length?[...$('weatherHourly').querySelectorAll('.weather-hour')]:[...$('weatherHourly').children]});
  new ClickPages($('weatherDaily'),{label:'daily forecast',items:()=>{const extra=$('weatherDaily').querySelector('.weather-more-days');if(extra){extra.open=true;extra.classList.add('compact-open-section');}return[...$('weatherDaily').querySelectorAll('.weather-day')].length?[...$('weatherDaily').querySelectorAll('.weather-day')]:[...$('weatherDaily').children];}});
  flow($('weatherSource'),'weather details');new ClickPages($('weatherAlerts'),{label:'weather alerts',items:()=>{shortParagraphs($('weatherAlerts'));return[...$('weatherAlerts').children].flatMap(alert=>{if(alert.tagName!=='DETAILS')return[alert];alert.open=true;alert.classList.add('compact-open-alert');return[...alert.children];});}});
 }
 function init(){
  if(!$('workspace')||!$('contextInspector'))return;
  layers();discover();controls();weather();flow($('zoneList'),'forecast regions');flow($('savedPlaces'),'saved places');flow($('savedRoutes'),'saved routes');flow($('allAreasList'),'areas');
  $('areasDialog').classList.add('compact-directory');if($('keySymbols')){flow($('keySymbols'),'map symbols');flow($('keyAbout'),'map symbol details');}
  new ClickPages($('detailBody'),{label:'feature details',enabled:()=>!$('detailBody').querySelector('#placeReportMount,.surf-forecast'),items:()=>{shortParagraphs($('detailBody'));return[...$('detailBody').children];}});
  function labelFooter(){for(const button of $('inspectorFooter').querySelectorAll('.feature-actions-secondary button')){const text=button.textContent.trim();button.title=text==='Saved'?'Remove from saved':text==='Save'?'Save place':text==='More'?'More place actions':text==='Route'?'Use as route start':text;}}
  new MutationObserver(labelFooter).observe($('inspectorFooter'),{childList:true,subtree:true,characterData:true});labelFooter();
  new ResizeObserver(schedule).observe(document.documentElement);new ResizeObserver(schedule).observe($('workspace'));new MutationObserver(schedule).observe($('workspace'),{subtree:true,attributes:true,attributeFilter:['hidden']});new MutationObserver(schedule).observe($('contextInspector'),{subtree:true,attributes:true,attributeFilter:['hidden','data-view']});
  document.addEventListener('inspector-opened',schedule);document.addEventListener('forecast-updated',schedule);document.addEventListener('click',event=>{if(event.target.closest('#workspace,#contextInspector,#mapKeyWidget'))schedule();});document.addEventListener('toggle',schedule,true);window.addEventListener('resize',schedule);schedule();
 }
 window.ClickPages=ClickPages;window.CompactViews={deck,panel,flow,refresh:schedule};
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
