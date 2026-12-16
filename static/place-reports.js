/* Source-linked mini reports use compact click-through inspector views. */
const PlaceReports=(()=>{
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const url=s=>{try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch(_){return null;}};
 const link=(href,text,cls='')=>url(href)?`<a class="${cls}" href="${esc(url(href))}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`:esc(text);
 const plain=s=>String(s||'').replace(/^#{1,4}\s+/gm,'').replace(/\*\*/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1');
 const generic=/^(unnamed|mapped|selected|map location|google maps place|trailhead$|ski area$|ski lift$|climbing area$)/i;
 let active=null;const cache=new Map(),pending=new Map();
 const keyFor=s=>JSON.stringify([s.name.toLowerCase(),s.coord,s.kind,BCRegions.forCoordinate(s.coord).id]);
 function visitorContent(report,nativeFacts=[]){
  const brief=(value,max)=>{const words=plain(value).split(/\s+/);return words.length>max?words.slice(0,max).join(' ')+'…':plain(value);};
  const sections=report?.sections||[],overview=sections.find(s=>/^overview$/i.test(s.title))||sections[0];
  const useful=f=>!/(?:since|founded|established|opened)\s+(?:in\s+)?\d{4}|history|historical|\b[\d,]+\s+(?:marked\s+)?(?:trails|runs|lifts|acres)\b/i.test(f.text);
  const first=overview?.findings.find(useful);
  const compact=value=>{
   const text=plain(value),metres=text.match(/^Mapped section length(?:\s*\(met(?:re|er)s?\))?\s*[:·]?\s*([\d,.]+)\s*(?:metres|meters|m)?\.?$/i);
   if(metres){const distance=Number(metres[1].replace(/,/g,''));if(Number.isFinite(distance)&&distance>=0&&distance<1e7)return 'Mapped section · '+(distance/1609.344).toFixed(distance<160?2:1)+' mi';}
   return text.replace(/^Mapped surface\s*:/i,'Surface:').replace(/^Mapped manager\s*:/i,'Manager:');
  };
  let facts=sections.filter(s=>/key facts|before you go|getting there|things to do/i.test(s.title)).flatMap(s=>s.findings).filter(useful).map(f=>compact(f.text));
  let summary=first?plain(first.text):'';
  if(report&&(report.enrichment_pending||/^(?:visitors can explore\b.*\bmapped\b|a mapped\b|.+\bis a (?:mapped )?(?:trail|peak|ski area|surf spot|area|parking location|trailhead|ski run|lift|ski tour) in (?:Oregon|Colorado)\.?$)/i.test(summary))){
   facts=[...new Set([...nativeFacts,...facts].map(compact))];summary=facts.shift()||'Access details are not documented.';
  }
  return {summary:brief(summary,16),facts:facts.slice(0,2).map(f=>brief(f,16))};
 }
 function render(state){
  if(active!==state||!state.host.isConnected)return;
  const nativeHost=state.nativeHost;
  const report=state.report,loading=!report&&!state.error,content=visitorContent(report,state.nativeFacts),photos=state.media?.photos||[],photo=photos[state.photoIndex||0];
  state.view||='overview';state.refPage||=0;state.refMode||='findings';
  const image=(large=false)=>photo?`<figure class="mini-preview ${large?'mini-preview-large':''}"><a href="${esc(state.links?.find(l=>l.label==='Resort')?.url||state.media.mapsUrl||photo.source_url||photo.authors[0]?.uri)}" target="_blank" rel="noopener noreferrer"><img src="${esc(photo.url)}" alt="${esc(photo.title||state.media.name)}" referrerpolicy="no-referrer"></a><figcaption>${photo.authors.map(a=>link(a.uri,a.displayName||'Photographer')).join(' · ')} · ${photo.license?link(photo.license_url,photo.license):'Google Maps'}${photo.source_url?' · cropped':''}</figcaption></figure>`:'';
  const findings=(report?.sections||[]).flatMap(section=>section.findings.flatMap(f=>{const words=plain(f.text).split(/\s+/),out=[];for(let i=0;i<words.length;i+=16)out.push({title:section.title,text:words.slice(i,i+16).join(' '),source_ids:f.source_ids});return out;}));
  const refItems=state.refMode==='sources'?(report?.sources||[]):findings,refPages=Math.max(1,refItems.length);state.refPage=Math.min(state.refPage,refPages-1);const ref=refItems[state.refPage];
  let body='';
  if(state.view==='overview')body=(state.host.closest('.surf-about-target')?'':image())+`${loading?'<p role="status">Loading place details…</p>':state.error?`<p role="alert">${esc(state.error)}</p><button class="mini-retry" data-mini-action="retry">Retry</button>`:`<p class="mini-takeaway">${esc(content.summary)}</p>${content.facts.length&&!photo?'<p class="mini-one-fact">'+esc(content.facts[0].split(/\s+/).slice(0,10).join(' '))+'</p>':''}`}`;
  else if(state.view==='links')body=`<nav class="mini-quick-links" aria-label="Official place links">${state.links?.map(item=>link(item.url,(item.label==='Resort'&&!['destination','resort','area'].includes(state.kind)?'Website':item.label)+' ↗')).join('')||(report?.link_candidates?.length&&!state.linksChecked?'<p>Checking official links…</p>':'<p>No official website matched yet.</p>')}</nav>${content.facts.length?'<ul class="mini-facts">'+content.facts.map(f=>'<li>'+esc(f)+'</li>').join('')+'</ul>':''}`;
  else if(state.view==='photo')body=photo?image(true)+(photos.length>1?'<button data-mini-action="photo" class="mini-next-photo">Next photo →</button>':''):'<p>No matched place photo is available.</p>';
  else if(state.view==='more')body=`<nav class="mini-more-menu" aria-label="More place information">${[['photo','Photos'],['references','References'],...(nativeHost?[['map','Map details']]:[])].map(([id,label])=>`<button data-mini-view="${id}">${label}<span aria-hidden="true">→</span></button>`).join('')}</nav>`;
  else if(state.view==='map')body='<div class="mini-native-target"></div>';
  else body=`<div class="mini-ref-mode"><button data-ref-mode="findings" aria-pressed="${state.refMode==='findings'}">Findings</button><button data-ref-mode="sources" aria-pressed="${state.refMode==='sources'}">Sources</button></div>${!ref?'<p>References appear with the researched summary.</p>':state.refMode==='sources'?`<p>${link(ref.url,ref.title+' ↗')}</p>${ref.license?'<p>'+link(ref.license_url||ref.url,ref.license)+'</p>':''}<p class="mini-date">Checked ${esc(new Date(report.researched_at).toLocaleDateString())}</p>`:`<strong class="mini-ref-title">${esc(ref.title)}</strong><p>${esc(ref.text)} ${ref.source_ids.map(id=>{const source=report.sources.find(s=>s.id===id);return source?link(source.url,'['+id+']','mini-citation'):'';}).join(' ')}</p>`}<div class="mini-pager"><button data-ref-step="-1" ${state.refPage===0?'disabled':''}>← Back</button><span>${state.refPage+1} / ${refPages}</span><button data-ref-step="1" ${state.refPage+1===refPages?'disabled':''}>Next →</button></div>`;
  state.host.innerHTML=`<section class="place-mini" aria-label="Place mini report"><nav class="mini-tabs" aria-label="Place report views">${[['overview','Place'],['links','Links'],['more','More']].map(([id,label])=>`<button data-mini-view="${id}" aria-pressed="${state.view===id||(id==='more'&&['photo','references','map'].includes(state.view))}">${label}</button>`).join('')}</nav><div class="mini-page">${['photo','references','map'].includes(state.view)?'<button class="mini-back" data-mini-view="more">← More</button>':''}${body}</div><div class="mini-native-keep" hidden></div><div class="mini-search-suggestions" ${state.view!=='links'?'hidden':''}></div></section>`;
  if(nativeHost){
   const target=state.host.querySelector(state.view==='map'?'.mini-native-target':'.mini-native-keep');target.append(nativeHost);
   if(window.ClickPages){if(!state.nativePager)state.nativePager=new ClickPages(nativeHost,{label:'map details',footerParent:target});else target.append(state.nativePager.footer);state.nativePager.layout();}
  }
  state.host.querySelectorAll('[data-mini-view]').forEach(button=>button.onclick=()=>{state.view=button.dataset.miniView;render(state);});
  state.host.querySelectorAll('[data-ref-mode]').forEach(button=>button.onclick=()=>{state.refMode=button.dataset.refMode;state.refPage=0;render(state);});
  state.host.querySelectorAll('[data-ref-step]').forEach(button=>button.onclick=()=>{state.refPage+=Number(button.dataset.refStep);render(state);});
  state.host.querySelector('[data-mini-action="retry"]')?.addEventListener('click',()=>load(state));
  state.host.querySelector('[data-mini-action="photo"]')?.addEventListener('click',()=>{state.photoIndex=((state.photoIndex||0)+1)%photos.length;render(state);});
  state.host.querySelector('.mini-preview img')?.addEventListener('error',()=>{state.media.photos=state.media.photos.filter(p=>p!==photo);state.photoIndex=0;render(state);},{once:true});
  for(const snippet of report?.search_suggestions||[]){const frame=document.createElement('iframe');frame.title='Google Search suggestions';frame.className='mini-suggestions-frame';frame.setAttribute('sandbox','allow-popups allow-popups-to-escape-sandbox');frame.srcdoc='<meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src https: data:; script-src \'none\'; form-action \'none\'"><base target="_blank">'+snippet;state.host.querySelector('.mini-search-suggestions').append(frame);}
 }
 async function request(path,state){
  const key=path+state.key,old=cache.get(key);if(old&&Date.now()-old.time<(old.data.enrichment_pending?5000:3600000))return old.data;
  let job=pending.get(key);
  if(!job||job.controller.signal.aborted){
   const controller=new AbortController(),payload={name:state.name,coord:state.coord,kind:state.kind,region:BCRegions.forCoordinate(state.coord).id};
   job={controller};job.promise=(async()=>{const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:controller.signal});const data=await response.json();if(!response.ok)throw new Error(data.error||'Place research is unavailable.');if(cache.size>=64)cache.delete(cache.keys().next().value);cache.set(key,{data,time:Date.now()});return data;})().finally(()=>{if(pending.get(key)===job)pending.delete(key);});pending.set(key,job);
  }
  return job.promise;
 }
 async function load(state){
  state.error=null;render(state);
  try{const data=await request('/api/place-report',state);if(active!==state)return;state.report=data;state.links=data.quick_links||state.links||[];render(state);clearTimeout(state.refreshTimer);if(data.enrichment_pending)state.refreshTimer=setTimeout(()=>{if(active===state)load(state);},8000);
   if(data.link_candidates?.length){try{const result=await request('/api/place-links',state);if(active===state){state.links=result.quick_links||[];state.linksChecked=true;render(state);}}catch(_){}}
  }catch(error){if(error.name==='AbortError'||active!==state)return;state.error=error.message;render(state);}
 }
 function normalized(name){return name.toLowerCase().replace(/\bmt\.?\s/g,'mount ').replace(/[^a-z0-9]+/g,' ').trim();}
 function matches(name,candidate,coord,kind){
  if(!candidate?.location)return false;
  const words=normalized(name).split(' ').filter(w=>!['the','at','of','and'].includes(w));
  const found=normalized(candidate.displayName||'').split(' ');
  return words.length>0&&words.every(w=>found.includes(w))&&RouteEngine.meters(coord,[candidate.location.lng(),candidate.location.lat()])<(['destination','resort','area'].includes(kind)?3000:800);
 }
 async function loadPhotos(state){
  try{
   if(!window.google?.maps?.importLibrary)throw new Error('Place photos unavailable');
   const {Place}=await google.maps.importLibrary('places');let place;
   if(state.placeId){place=new Place({id:state.placeId});await place.fetchFields({fields:['displayName','location']});}
   else {const result=await Place.searchByText({textQuery:state.name+' '+BCRegions.forCoordinate(state.coord).name,fields:['id','displayName','location'],maxResultCount:3,locationBias:{center:{lng:state.coord[0],lat:state.coord[1]},radius:5000}});place=result.places?.find(p=>matches(state.name,p,state.coord,state.kind));}
   if(!place||!matches(state.name,place,state.coord,state.kind)||active!==state)return;
   await place.fetchFields({fields:['photos','googleMapsURI','websiteURI']});
   if(active!==state)return;
   state.media={provider:'Google Maps',name:place.displayName,website:url(place.websiteURI),mapsUrl:url(place.googleMapsURI),photos:(place.photos||[]).slice(0,4).map(p=>({url:url(p.getURI({maxWidth:700,maxHeight:450})),authors:p.authorAttributions||[]})).filter(p=>p.url)};
  }catch(_){}
  finally{
   if(active===state&&!state.media?.photos?.length){
    try{
     state.photoController=new AbortController();
     const response=await fetch('/api/place-photos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:state.name,coord:state.coord,kind:state.kind,region:BCRegions.forCoordinate(state.coord).id}),signal:state.photoController.signal});
     const media=await response.json();if(response.ok&&active===state&&media.photos?.length)state.media={...state.media,...media};
    }catch(_){}
   }
   if(active===state)render(state);
  }
 }
 function reset(){const old=active;clearTimeout(old?.refreshTimer);old?.nativePager?.destroy?.();active=null;queueMicrotask(()=>{if(old&&active?.key!==old.key){old.photoController?.abort();for(const [key,job] of pending)if(key.endsWith(old.key))job.controller.abort();}});}
 function mount({name,coord,kind='place',placeId=null,host=null}){
  reset();if(!name||generic.test(name)||!Array.isArray(coord))return;
  host=host||document.getElementById('placeReportMount');
  if(!host){host=document.createElement('div');host.id='placeReportMount';const body=document.getElementById('detailBody'),reference=body.querySelector('.feature-action,.detail-section,.agency-facts,.feature-source');body.insertBefore(host,reference);}
  const state=active={name,coord,kind,placeId,host,key:keyFor({name,coord,kind})};const saved=cache.get('/api/place-report'+state.key);if(saved&&Date.now()-saved.time<(saved.data.enrichment_pending?5000:3600000))state.report=saved.data;const links=cache.get('/api/place-links'+state.key);state.links=links?.data.quick_links||state.report?.quick_links||[];state.linksChecked=Boolean(links);
  // Reuse the inspector's fixed action area; detail pages never require scrolling.
  const actions=document.querySelector('#detailBody .feature-actions-secondary'),footer=document.getElementById('inspectorFooter');
  if(actions&&footer&&!host.closest('.trail-card')){footer.prepend(actions);MapUI.refresh();}
  const body=document.getElementById('detailBody');
  state.nativeFacts=[];
  const distance=body.querySelector('.feature-distance strong')?.textContent.trim();
  if(distance&&/^\d+(?:\.\d+)?\s*mi$/.test(distance))state.nativeFacts.push('Mapped section · '+distance);
  for(const row of body.querySelectorAll('.feature-facts>div,.agency-facts>div')){
   const label=row.querySelector('small,dt')?.textContent.trim(),value=row.querySelector('strong,dd')?.textContent.trim();
   if(label&&/^(surface|manager|access)$/i.test(label)&&value&&!/^(?:not documented|unverified|unknown|not available|—)$/i.test(value))state.nativeFacts.push((/^access$/i.test(label)?'Mapped access':label)+': '+value);
  }
  if(!body.dataset.kind&&!host.closest('.trail-card')){
   const native=document.createElement('div');native.className='mini-native-details';state.nativeHost=native;
   const append=node=>{
    if(node.matches?.('details')){const heading=document.createElement('strong');heading.textContent=node.querySelector('summary')?.textContent||'Map details';native.append(heading);for(const child of [...node.children])if(child.tagName!=='SUMMARY')append(child);node.remove();return;}
    if(node.matches?.('.feature-facts,.agency-facts')){for(const child of [...node.children])native.append(child);node.remove();return;}
    if(node.tagName==='DL'){const children=[...node.children];for(let i=0;i<children.length;i+=2){const row=document.createElement('div');row.append(...children.slice(i,i+2));native.append(row);}node.remove();return;}
    if(node.tagName==='P'&&!node.querySelector('a,button')&&node.textContent.split(/\s+/).length>28){const words=node.textContent.split(/\s+/);for(let i=0;i<words.length;i+=28){const p=document.createElement('p');p.textContent=words.slice(i,i+28).join(' ');native.append(p);}return;}
    native.append(node);
   };
   for(const node of [...body.children])if(node!==host&&node.tagName!=='H2'&&!node.matches('.pill-label'))append(node);
  }
  render(state);load(state);loadPhotos(state);
 }
 if(typeof window!=='undefined')window.bcSearchReports=async(query,signal)=>{const batches=await Promise.allSettled(BCRegions.all.map(async r=>{const response=await fetch('/api/reports?region='+r.id+'&q='+encodeURIComponent(query),{signal});return response.ok?response.json():{places:[]};})),data={places:batches.flatMap(r=>r.status==='fulfilled'?r.value.places||[]:[])};return (data.places||[]).map(p=>{const feature={type:'Feature',geometry:{type:'Point',coordinates:p.coord},properties:{id:p.source_id||'report-'+p.coord.join(','),name:p.name,category:p.kind,source:'Saved source record',source_url:p.source_url||'https://www.openstreetmap.org/'}};return{name:p.name,feature,subtitle:(p.enriched?'Report ready · ':'Mapped ')+p.kind,onSelect:()=>document.dispatchEvent(new CustomEvent('open-researched-place',{detail:feature}))};});};
 document.addEventListener('detail-closed',reset);document.addEventListener('place-context-change',reset);
 return {mount,matches,normalized,visitorContent};
})();
if(typeof module!=='undefined')module.exports=PlaceReports;
