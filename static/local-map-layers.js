/* Local indexed sources. Only the current view reaches the native renderer. */
const LocalMapData={
 districtColor(code){const colors=['#e0b664','#80c5af','#b49bdf','#d99691','#8fb9dd','#bad184','#d4a6ca','#83c5ca'];let hash=0;for(const c of String(code))hash=(hash*31+c.charCodeAt(0))>>>0;return colors[hash%colors.length];},
 contains(a,b){return a&&a[0]<=b[0]&&a[1]<=b[1]&&a[2]>=b[2]&&a[3]>=b[3];},
 bounds(scene){const b=scene.viewportBounds();return[b.w,b.s,b.e,b.n];},
 key(box){return box.map(v=>v.toFixed(5)).join(',');},
};
if(typeof module!=='undefined')module.exports=LocalMapData;
if(typeof window!=='undefined')window.bcSearchCpw=async(query,signal)=>{
 if(!query.trim())return[];
 const response=await fetch('/api/colorado-trails?'+new URLSearchParams({q:query}),{signal});if(!response.ok)return[];const data=await response.json();
 return(data.features||[]).map(feature=>({name:feature.properties.name,feature,subtitle:feature.properties.category==='trailhead'?'COTREX trailhead':'Colorado source trail',onSelect:()=>document.dispatchEvent(new CustomEvent('open-cpw-feature',{detail:feature}))}));
};
function initLocalMapLayers({scene,map,esc}){
 const $=id=>document.getElementById(id);$('cpwLayerControls').hidden=false;$('countyLayerControls').hidden=false;
 try{const opacity=Number(localStorage.getItem('bc-local-county-opacity'));if(opacity>=.08&&opacity<=.5)$('countyZoningOpacity').value=opacity;}catch(_){}
 const cache=new Map(),records=new Map();let serial=0,timer,request,key='',preparedView=null,pendingView=null,workerSerial=0;const jobs=new Map(),worker=new Worker('/public-layer-worker.js'),countyWorker=new OwnershipWorker(),countyState=new Map();scene.localMapLayers={records,countyState,sourceClick};
 worker.onmessage=({data})=>{const job=jobs.get(data.id);if(!job)return;if(data.phase){job.progress(data.done,data.total);return;}jobs.delete(data.id);data.error?job.reject(new Error('Trail display could not be prepared.')):job.resolve(data.plan);};worker.onerror=()=>{for(const j of jobs.values())j.reject(new Error('Trail display could not be prepared.'));jobs.clear();};
 const progress=(id,label,phase,extra={})=>LayerLoadProgress.set({id,label,phase,...extra}),finish=id=>LayerLoadProgress.finish(id);
 function plan(input,callback){return new Promise((resolve,reject)=>{const id=++workerSerial;jobs.set(id,{resolve,reject,progress:callback});worker.postMessage({id,input});});}
 function schedule(){clearTimeout(timer);timer=setTimeout(refresh,150);}
 function clearCpw(){serial++;request?.abort();for(const r of records.values())r.el.remove();records.clear();scene.clearOverlay('cpw-trailheads');finish('cpw');key='';preparedView=null;pendingView=null;}
 let selectionSerial=0,selectionRequest;const originals=new Map();
 async function sourceClick(feature,coord){
  cancelSelection();
  const id=feature.properties.source_id||feature.properties.id;
  const preview=feature.properties.display_only&&!originals.has(id)&&feature.geometry.type!=='Point'?scene.previewTrail?.(feature,coord):null;
  const selection=++selectionSerial;
  try{
   if(feature.properties.display_only){

    let original=originals.get(id);
    if(!original){progress('cpw-selection','Trail details','fetching');selectionRequest=new AbortController();const response=await fetch('/api/colorado-trails?'+new URLSearchParams({id}),{signal:selectionRequest.signal});if(!response.ok)throw Error('Trail details unavailable.');original=(await response.json()).feature;if(!original||original.properties?.display_only)throw Error('Trail record missing.');originals.set(id,original);while(originals.size>30)originals.delete(originals.keys().next().value);}
    feature=original;
   }
   if(selection===selectionSerial){finish('cpw-selection');scene.onRecreationFeature?.(feature,coord);}
  }catch(_){if(selection===selectionSerial){
    const message='Trail details unavailable. Select the trail to retry.';
    $('cpwLayerStatus').textContent=message;
    if(preview?.isConnected)preview.querySelector('.trail-pending').textContent=message;
  }}
  finally{if(selection===selectionSerial)finish('cpw-selection');}
 }
 document.addEventListener('trail-view-change',schedule);
 function cancelSelection(){selectionSerial++;selectionRequest?.abort();selectionRequest=null;finish('cpw-selection');}
 map.on('click',cancelSelection);
 for(const event of ['map-place-selected','place-context-change','detail-closed'])document.addEventListener(event,cancelSelection);
 async function cpw(box){
  if(!$('cpwOn').checked){clearCpw();$('cpwLayerStatus').textContent='';return;}
  box=box.map((v,i)=>i<2?Math.max(BCRegions.regions.colorado.bounds[i],v):Math.min(BCRegions.regions.colorado.bounds[i],v));
  if(box[0]>=box[2]||box[1]>=box[3]){clearCpw();return;}
  if(scene.viewZoom<6||box[2]-box[0]>8||box[3]-box[1]>6){clearCpw();$('cpwLayerStatus').textContent='Colorado trails cover the regional map.';return;}
  const view=$('layersView')?.dataset?.trailView||'',winter=$('cpwWinterOnly').checked,detail=box[2]-box[0]>.5||box[3]-box[1]>.4?'coarse':'fine',signature=LocalMapData.key(box)+'/'+detail+'/'+winter+'/'+view;if(signature===key)return;if(pendingView&&pendingView.view===view&&pendingView.winter===winter&&pendingView.detail===detail&&LocalMapData.contains(pendingView.bounds,box))return;if(!pendingView&&preparedView&&preparedView.view===view&&preparedView.winter===winter&&preparedView.detail===detail&&preparedView.lod===Math.floor(scene.viewZoom)&&LocalMapData.contains(preparedView.bounds,box))return;key=signature;const run=++serial;request?.abort();request=new AbortController();const signal=request.signal;const bounds=LayerViewCache.cover(box,[8,6]).map((v,i)=>i<2?Math.max(BCRegions.regions.colorado.bounds[i],v):Math.min(BCRegions.regions.colorado.bounds[i],v)),queryKey=bounds.join(',')+'/'+detail+'/'+winter;
  pendingView={bounds,winter,detail,view};
  try{
   let data=cache.get(queryKey)||[...cache.values()].find(d=>d.winter===winter&&d.detail===detail&&LocalMapData.contains(d.bounds,box));if(!data)data=await LayerViews.find('cpw-display-v4',box,String(winter)+'/'+detail);if(!data){progress('cpw','Colorado trails','fetching');const response=await fetch('/api/colorado-trails?'+new URLSearchParams({bbox:bounds.join(','),winter:winter?'1':'0',limit:'12000',display:'1',detail}),{signal});if(!response.ok)throw Error('Colorado trail source is unavailable.');data=await response.json();data.bounds=bounds;data.detail=detail;data.winter=winter;void LayerViews.put('cpw-display-v4',bounds,String(data.winter)+'/'+detail,data);}
   cache.set(queryKey,data);while(cache.size>20)cache.delete(cache.keys().next().value);
   if(run!==serial||signal.aborted)return;
   box=LayerViewCache.cover(LocalMapData.bounds(scene).map((v,i)=>i<2?Math.max(BCRegions.regions.colorado.bounds[i],v):Math.min(BCRegions.regions.colorado.bounds[i],v)),[8,6]).map((v,i)=>i<2?Math.max(data.bounds[i],v):Math.min(data.bounds[i],v));
   const width=scene.container.clientWidth,height=scene.container.clientHeight,lat=(box[1]+box[3])/2,mpp=Math.max((box[2]-box[0])*111320*Math.cos(lat*Math.PI/180)/width,(box[3]-box[1])*111320/height),budget=PublicLayerPlan.budget({width,height,enabled:['trails','roads','mvum','blm','contours'],source:'trails'});
   const lines=data.features.filter(f=>f.geometry.type!=='Point'&&(!view||TrailViews.includes(view,f.properties)));
   progress('cpw','Colorado trails','preparing',{done:0,total:data.features.length});const prepared=await plan({features:lines,bounds:box,source:'trails',budget,width,height,mpp},(done,total)=>{if(run===serial)progress('cpw','Colorado trails','preparing',{done,total});});if(run!==serial)return;
   const wanted=new Set(prepared.records.map(r=>r.key));for(const[k,r]of records)if(!wanted.has(k)){r.el.remove();records.delete(k);}let done=0,start=performance.now(),batch=0;
   for(const item of prepared.records){if(run!==serial)return;let r=records.get(item.key);if(!r||r.signature!==item.signature){if(r){r.el.path=item.points.map(([lng,lat])=>({lng,lat}));r.feature=lines[item.fi];r.points=item.points;r.anchor=PublicLayerPlan.midpoint(item.points);r.signature=item.signature;r.bounds=item.bounds;}else{const feature=lines[item.fi],el=new scene.lib.Polyline3DInteractiveElement({path:item.points.map(([lng,lat])=>({lng,lat})),altitudeMode:'CLAMP_TO_GROUND',strokeColor:MapMarkerRoles.cpw.color,strokeWidth:2.8,outerColor:'#14221e',outerWidth:.2,drawsOccludedSegments:false});el.dataset.localLayer='cpw';r={el,feature,points:item.points,anchor:PublicLayerPlan.midpoint(item.points),signature:item.signature,bounds:item.bounds};el.addEventListener('gmp-click',event=>{event.stopPropagation();if(!scene.consumeCoordinate(event,r.anchor,true))sourceClick(r.feature,event.position&&[event.position.lng,event.position.lat]);});scene.element.append(el);records.set(item.key,r);batch++;}}done++;if(batch>=10||performance.now()-start>=2.5||(typeof LayerRenderBudget!=='undefined'&&LayerRenderBudget.shouldYield())){progress('cpw','Colorado trails','drawing',{done,total:prepared.records.length});await (typeof LayerRenderBudget!=='undefined'?LayerRenderBudget.pause():new Promise(requestAnimationFrame));start=performance.now();batch=0;}}
   if(run!==serial)return;
   const heads=data.features.filter(f=>f.geometry.type==='Point').slice(0,width<700?50:100);await scene.setOverlay('cpw-trailheads',heads.map(f=>({point:f.geometry.coordinates,role:'trailhead',title:f.properties.name,feature:f})),{onClick:item=>sourceClick(item.feature,item.point),yieldEvery:12});if(run!==serial)return;
   preparedView={bounds:box,winter,detail,view,lod:Math.floor(scene.viewZoom)};
   $('cpwLayerStatus').textContent=prepared.records.length+' visible trail sections'+(data.truncated||prepared.stats.limited?' · zoom closer for more detail':'');window.bcCpwFeatures=data.features;document.dispatchEvent(new CustomEvent('cpw-features-loaded',{detail:data}));finish('cpw');
  }catch(error){if(signal.aborted||run!==serial)return;key='';$('cpwLayerStatus').textContent='Colorado trails unavailable. Toggle to retry.';progress('cpw','Colorado trails','error');}finally{if(run===serial)pendingView=null;}
 }
 function countyInspect(feature){const p=feature.properties,a=p.attributes||{},fields=p.category==='county_zoning'?[['District',p.district],['Urban flag',a.Urban],['Split flag',a.Split],['Edited',a.last_edited_date],['Notes',a.Notes]]:[['Tax lot',p.tax_lot],['County ID',a.CID]];
  $('detailBody').innerHTML='<span class="pill-label">Washington County · Oregon</span><h2>'+esc(p.name)+'</h2>'+fields.filter(([,v])=>v!==null&&v!==undefined&&v!=='').map(([k,v])=>'<p><span>'+esc(k)+'</span><br><strong>'+esc(v)+'</strong></p>').join('')+'<p class="small">Source: '+esc(p.source_file)+'</p>';MapUI.open('detail');
 }
 async function county(layer,box){
  const toggle=layer==='zoning'?'countyZoningOn':'countyTaxlotsOn',name='county-'+layer,label=layer==='zoning'?'Land-use districts':'Tax lots';let state=countyState.get(layer);if(!state){state={serial:0,cache:new Map()};countyState.set(layer,state);}
  if(!$(toggle).checked||!PublicLayerPlan.intersects(box,[-123.5,45.3,-122.7,45.9])){state.controller?.abort();state.serial++;scene.clearOverlay(name);finish(name);state.key='';state.preparedView=null;return;}
  if(scene.viewZoom<8||box[2]-box[0]>1.5||box[3]-box[1]>1.2){state.controller?.abort();state.serial++;scene.clearOverlay(name);state.key='';state.preparedView=null;$('countyLayerStatus').textContent='County overview is available within Washington County.';finish(name);return;}
  const detail=box[2]-box[0]>.12||box[3]-box[1]>.1?'coarse':'fine',signature=LocalMapData.key(box)+'/'+detail,opacity=+$('countyZoningOpacity').value,covered=state.preparedView?.detail===detail&&LocalMapData.contains(state.preparedView.bounds,box);if((state.key===signature||covered)&&state.opacity===opacity)return;
  const same=(state.key===signature||covered)&&state.items;state.key=signature;state.opacity=opacity;const run=++state.serial;state.controller?.abort();state.controller=new AbortController();const signal=state.controller.signal;
  try{
   if(!same){const cover=LayerViewCache.cover(box,[1.5,1.2]);let data=[...state.cache.values()].find(d=>d.detail===detail&&LocalMapData.contains(d.bounds,box));if(!data)data=await LayerViews.find('county-v3/'+layer,box,detail);if(!data){progress(name,label,'fetching');const response=await fetch('/api/county-layers?'+new URLSearchParams({layer,bbox:cover.join(','),limit:scene.container.clientWidth<700?'400':'800'}),{signal});if(!response.ok)throw Error('County layer unavailable.');data=await response.json();data.bounds=cover;data.detail=detail;void LayerViews.put('county-v3/'+layer,cover,detail,data);}state.cache.set(data.bounds.join(','),data);while(state.cache.size>16)state.cache.delete(state.cache.keys().next().value);state.data=data;if(run!==state.serial)return;progress(name,label,'preparing');const result=await countyWorker.prepare(state.data.features,state.data.bounds);if(run!==state.serial)return;state.features=result.features;state.preparedView={bounds:state.data.bounds,detail};state.items=[];
    for(const f of result.features){const color=layer==='zoning'?LocalMapData.districtColor(f.properties.district):'#e7c888';if(layer==='zoning')f.geometry.coordinates.forEach((rings,i)=>state.items.push({key:f.properties.id+'/'+i,rings,color,feature:f}));else(f.properties._boundaryPaths||[]).forEach((path,i)=>state.items.push({key:f.properties.id+'/'+i,path,color,feature:f}));}
   }
   progress(name,label,'drawing',{done:0,total:state.items.length});await scene.setOwnershipOverlay(name,state.items,{fill:layer==='zoning',opacity:layer==='zoning'?opacity:.9,onClick:item=>countyInspect(item.feature)});if(run!==state.serial)return;finish(name);$('countyLayerStatus').textContent=state.data.total?state.data.returned+' visible '+(layer==='zoning'?'district pieces':'tax lots')+(state.data.truncated?' · zoom closer for more detail':''):'Outside this dataset. Use View county data.';
  }catch(error){if(signal.aborted||run!==state.serial)return;state.key='';state.preparedView=null;$('countyLayerStatus').textContent='County layer unavailable. Toggle to retry.';progress(name,label,'error');}
 }
 function refresh(){const box=LocalMapData.bounds(scene);cpw(box);county('zoning',box);county('taxlots',box);}
 for(const id of ['cpwOn','cpwWinterOnly','countyZoningOn','countyTaxlotsOn']){$(id).addEventListener('change',()=>{if(id.startsWith('cpw'))key='';else countyState.get(id==='countyZoningOn'?'zoning':'taxlots')&&(countyState.get(id==='countyZoningOn'?'zoning':'taxlots').key='');refresh();});}
 $('countyZoningOpacity').addEventListener('input',()=>{try{localStorage.setItem('bc-local-county-opacity',$('countyZoningOpacity').value);}catch(_){}county('zoning',LocalMapData.bounds(scene));});$('showCountyLayers').onclick=()=>{$('countyZoningOn').checked=true;try{localStorage.setItem('bc-local-countyZoningOn','on');}catch(_){}scene.element.tilt=0;scene.element.heading=0;scene.lookAt(-122.7914,45.5469,1800);schedule();};map.on('moveend',schedule);schedule();return{schedule};
}
