/* A viewport key built from rendered source records. No layer fetching or modal. */
const ViewportMapKey=(()=>{
 const boxes=new WeakMap();
 function intersects(feature,bounds){
  const g=feature?.geometry;if(!g)return false;
  let box=boxes.get(g);if(!box){let w=180,s=90,e=-180,n=-90;function scan(c){if(typeof c[0]==='number'){w=Math.min(w,c[0]);e=Math.max(e,c[0]);s=Math.min(s,c[1]);n=Math.max(n,c[1]);}else for(const p of c)scan(p);}scan(g.coordinates);box=[w,s,e,n];boxes.set(g,box);}
  return box[0]<=bounds.e&&box[2]>=bounds.w&&box[1]<=bounds.n&&box[3]>=bounds.s;
 }
 const {MapMarkerRoles:styles,SkiRunColors:runColors,markerRole:classify,trailColor:lineColor}=typeof module!=='undefined'
  ?require('./map-markers.js'):{MapMarkerRoles,SkiRunColors,markerRole,trailColor};
 const dangerColors={1:'#50B848',2:'#FFF200',3:'#F7941E',4:'#ED1C24',5:'#231F20'};
 const dangerNames={1:'Low',2:'Moderate',3:'Considerable',4:'High',5:'Extreme'};
 const roleNames={ski:'Ski area / run',hiking:'Hiking trail',bike:'Bike trail',backcountry:'Backcountry',backpacking:'Camping',parking:'Parking',trailhead:'Trailhead',peak:'Peak',place:'Area',lift:'Ski lift',climb:'Climbing',surf:'Surf spot'};
 function entries(scene,bounds,{checked=()=>true,value=()=>'',data=()=>null,role=classify}={}){
  if(!scene)return[];const out=new Map(),put=(key,label,symbol,detail='')=>out.set(key,{key,label,...symbol,detail});
  const mounted=el=>Boolean(el?.parentElement)&&!el.inert&&el.dataset?.obscured===undefined,overlay=name=>(scene.overlays?.get(name)||[]).some(mounted);
  for(const {el,coord:[x,y],label,color} of scene.swellArrows||[]){
   if(mounted(el)&&x>=bounds.w&&x<=bounds.e&&y>=bounds.s&&y<=bounds.n)
    put('swell-'+color,'Swell · '+label,{color,line:true},'Arrows show travel. Tap for Open-Meteo height, period and source bearing.');
  }
  for(const {marker}of scene.iconClusters?.values()||[])if(mounted(marker))put('clusters','Grouped places',{cluster:marker.dataset.dominantRole,count:Number(marker.dataset.iconCluster)},'The icon shows the most common category. The number counts all nearby places and trail badges. Tap to zoom in.');
  for(const record of scene.recreationRecords?.values()||[]){
   const f=record.feature,p=f.properties||{},g=f.geometry;if(!intersects(f,bounds))continue;
   if(mounted(record.marker)&&!(['trail','road','tour','lift'].includes(p.category)&&record.lines?.some(mounted))){const id=role(p);put('symbol-'+id,roleNames[id]||styles[id]?.label||'Place',{icon:id});}
   if(!(record.lines||[]).some(mounted))continue;
   if(p.category==='piste'){const difficulty=Object.hasOwn(runColors,p.difficulty)?p.difficulty:'unrated';put('run-'+difficulty,(difficulty[0].toUpperCase()+difficulty.slice(1))+' ski run',{color:runColors[difficulty],line:true},'Difficulty comes from the mapped source.');}
   else if(['trail','road','tour','lift'].includes(p.category)){
    const id=classify(p),key=id==='hiking'?'trail':id;
    put(key,roleNames[id]||styles[id].label,{color:styles[id].color,line:true,icon:id});
   }
  }
  for(const source of ['trails','roads','mvum','blm','contours']){
   const {label,color}=source==='contours'?{label:'Elevation contours',color:'#e9d2a6'}:styles[source];
   const state=scene.publicLayerManager?.states?.get(source);
   const nativeVisible=state?.records&&[...state.records.values()].some(r=>mounted(r.el)&&r.bounds?.[0]<=bounds.e&&r.bounds[2]>=bounds.w&&r.bounds[1]<=bounds.n&&r.bounds[3]>=bounds.s);
   if(checked('public-'+source)&&(nativeVisible||state?.shown&&state.elements?.some(r=>r.elements.some(mounted)&&intersects(r.feature,bounds))))put('agency-'+source,label,{color,line:true,icon:source==='contours'?null:source});
  }
  if(checked('cpwOn')&&[...(scene.localMapLayers?.records?.values()||[])].some(r=>mounted(r.el)&&r.bounds[0]<=bounds.e&&r.bounds[2]>=bounds.w&&r.bounds[1]<=bounds.n&&r.bounds[3]>=bounds.s))put('cpw','COTREX / CPW trail',{color:styles.cpw.color,line:true,icon:'cpw'});
  if(overlay('cpw-trailheads'))put('cpw-heads','COTREX trailhead',{icon:'trailhead'});
  for(const name of ['county-zoning','county-taxlots'])for(const el of scene.overlays?.get(name)||[]){const item=el.ownershipItem;if(!mounted(el)||!item?.feature||!intersects(item.feature,bounds))continue;if(name==='county-zoning')put('district-'+item.feature.properties.district,'District '+item.feature.properties.district,{color:item.color},'Washington County land-use district code from the supplied file.');else put('taxlots','Washington County tax lot',{color:item.color,line:true},'Tax-lot boundaries from the supplied file.');}
  for(const [id,label,color]of [['publicLand','Public boundary','#17723e'],['privateLand','Private / unknown','#c7334b'],['blmShade','BLM land',value('blmShadeColor')||'#e6ae42']])if(checked(id+'On')&&overlay(id))put(id,label,{color,line:id!=='blmShade'},'Mapped ownership does not establish a right of access.');
  if(checked('forecastOn')&&scene.forecastVisible!==false&&(scene.polygons||[]).some(r=>mounted(r.el))){
   for(const f of data('danger')?.features||[]){if(!intersects(f,bounds))continue;const level=+f.properties.danger_level;put('danger-'+level,dangerNames[level]?level+' · '+dangerNames[level]:'No current rating',{color:dangerColors[level]||'#9aa5b1'},'Regional avalanche forecast, not a slope safety rating.');}
  }
  const angles=[['#ffffff','0° to 9°'],['#90ee90','10° to 24°'],['#fff59d','25° to 29°'],['#cc5500','30° to 34°'],['#ff0000','35° to 39°'],['#800080','40° to 44°'],['#4169e1','45° and steeper']];
  if(checked('slopeAngleOn')){const shown=new Set();for(const [id,elements]of scene.overlays||[])if(id.startsWith('terrain-angle/'))for(const el of elements)if(mounted(el))shown.add(String(el.fillColor).slice(0,7).toLowerCase());for(const [color,label]of angles)if(shown.has(color))put('angle-'+color,label+' slope',{color},'Slope angle from elevation data; independent of avalanche ratings.');}
  if(checked('peaksOn')&&overlay('peaks'))put('peak','Peak',{icon:'peak'});
  if(checked('wxOn')&&overlay('wx')&&(data('wx')?.features||[]).some(f=>intersects(f,bounds)))put('weather-station','Weather station',{icon:'weather'});
  if(mounted(scene.weatherMarker)&&scene.weatherMarker.position){const p=scene.weatherMarker.position;if(p.lng>=bounds.w&&p.lng<=bounds.e&&p.lat>=bounds.s&&p.lat<=bounds.n)put('weather-location','Selected weather',{icon:'weather'});}
  if(checked('snotelOn')&&overlay('snotel'))for(const f of data('snotel')?.features||[]){if(!intersects(f,bounds))continue;const d=+f.properties.depth_in,index=d>=60?6:d>=48?5:d>=36?4:d>=24?3:d>=12?2:d>=1?1:0;const bands=[['#354b56','0″ snow'],['#886128','1″ to 11″ snow'],['#536618','12″ to 23″ snow'],['#00779c','24″ to 35″ snow'],['#1e88e5','36″ to 47″ snow'],['#1a3c8c','48″ to 59″ snow'],['#7b1fa2','60″+ snow']];put('snow-'+index,bands[index][1],{color:bands[index][0]},'Snow depth at a reporting station.');}
  if(scene.selectedFeature&&scene.selectionElements?.some(mounted)&&intersects(scene.selectedFeature,bounds))put('selected','Selected section',{color:lineColor(scene.selectedFeature.properties||{}),line:true},'A white border marks your selected section.');
  if(scene.routeElements?.some(mounted)&&scene.routeData?.features?.some(f=>intersects(f,bounds)))put('route','Planned route',{color:typeof MapModes==='undefined'?'#1769ef':MapModes.active.color,line:true},'Rated sections use the regional danger colors when enabled.');
  if(scene.waypointElements?.some(el=>{const p=el.position;return mounted(el)&&p&&p.lng>=bounds.w&&p.lng<=bounds.e&&p.lat>=bounds.s&&p.lat<=bounds.n;}))put('waypoints','Start · waypoint · finish',{text:'A'},'A is the start, numbers are intermediate points, B is the finish.');
  return [...out.values()];
 }
 return{entries,intersects};
})();
function initMapKey({map,getScene}){
 const $=id=>document.getElementById(id),escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const card=document.createElement('aside');card.id='mapKeyWidget';card.className='glass map-key-widget';card.dataset.widget='map-key';card.setAttribute('aria-label','Map key');card.hidden=true;
 card.innerHTML='<div class="key-widget-header"><span class="widget-handle" data-drag-handle><h2>Legend</h2><span id="keyViewCount"></span></span><button id="closeMapKey" aria-label="Close map key">×</button></div><nav class="key-view-tabs" aria-label="Map key view"><button type="button" aria-pressed="true" data-key-view="all">All icons</button><button type="button" aria-pressed="false" data-key-view="symbols">On map</button><button type="button" aria-pressed="false" data-key-view="about">About</button></nav><div id="mapKeyContent" class="key-widget-content"><div id="keyAll"></div><div id="keySymbols" hidden></div><div id="keyAbout" hidden></div></div>';document.body.append(card);
 card.querySelectorAll('[data-key-view]').forEach(button=>button.onclick=()=>{const tab=button.dataset.keyView;
   $('keyAll').hidden=tab!=='all';$('keySymbols').hidden=tab!=='symbols';$('keyAbout').hidden=tab!=='about';$('mapKeyContent').scrollTop=0;
   if(tab!=='all'){observe();render();}
   $('keyViewCount').textContent=tab==='all'?Object.keys(MapMarkerRoles).length+' icons':'In this view';card.querySelectorAll('[data-key-view]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));window.CompactViews?.refresh();});
 const networks=['hiking','bike','mvum','tracks','trails','roads','blm','cpw','ski','backcountry','lift'];
 const group=(title,ids)=>'<h3>'+title+'</h3><div class="key-grid">'+ids.map(id=>{
   const role=MapMarkerRoles[id],label=({mvum:'OHV designation',cpw:'COTREX / CPW',tracks:'Roads & tracks'})[id]||role.label;
   return '<div class="key-tile"><span class="key-art" style="--key-line:'+(networks.includes(id)&&id!=='ski'?role.color:'transparent')+'">'+categoryBadgeForKey(id)+'</span>'+escape(label)+'</div>';
 }).join('')+'</div>';
 function categoryBadgeForKey(id){return '<img src="/icons/categories/native24/'+id+'.svg" alt="">';}
 function renderCatalog(){
   const mode=MapModes.active,priority=[...new Set(Object.values(mode.groups).flat().map(id=>MapModes.roles[id]).filter(Boolean))];
   const rest=Object.keys(MapMarkerRoles).filter(id=>!priority.includes(id));
   $('keyAll').innerHTML='<div class="mode-key"><strong>'+mode.name+'</strong>'+['A',1,'B'].map(x=>MapModes.waypoint(x)).join('')+'</div>'+
      '<p class="key-empty">Start · numbered stops · finish</p>'+group(mode.name+' icons',priority)+
      group('Other trail networks',rest.filter(id=>networks.includes(id)))+group('Other places',rest.filter(id=>!networks.includes(id)))+
   '<h3>Ski run difficulty</h3>'+Object.entries(SkiRunColors).map(([id,color])=>'<div class="key-row"><i class="key-swatch key-line" style="--key-color:'+color+'"></i>'+id[0].toUpperCase()+id.slice(1)+'</div>').join('')+
   '<h3>Grouped markers</h3><div class="key-row">'+IconClusters.symbol('hiking',12,NativeMapSymbols)+'Tap a group to zoom in</div><p class="key-empty">The number counts nearby markers. A white outline on a trail marks your selection.</p>';
 }
 renderCatalog();
 document.addEventListener('map-mode-changed',()=>{renderCatalog();signature='';schedule();});
 let signature='',timer,observer,observedScene;
 function observe(){const scene=getScene();if(scene?.element&&scene!==observedScene){observer?.disconnect();observer=new MutationObserver(schedule);observer.observe(scene.element,{childList:true});observedScene=scene;}}
 function render(){if(card.hidden)return;observe();const scene=getScene(),b=scene?.viewportBounds()||map.getBounds(),rows=ViewportMapKey.entries(scene,b,{checked:id=>Boolean($(id)?.checked),value:id=>$(id)?.value,data:id=>map.getSource(id)?.data,role:markerRole});const next=JSON.stringify(rows);if(next===signature)return;signature=next;$('keyViewCount').textContent=$('keyAll').hidden?'In this view':Object.keys(MapMarkerRoles).length+' icons';
  const details=[...new Set(rows.map(r=>r.detail).filter(Boolean))];$('keySymbols').innerHTML=rows.length?rows.map(r=>`<div class="key-row">${r.cluster?IconClusters.symbol(r.cluster,r.count,NativeMapSymbols):r.icon?'<span class="key-art" style="--key-line:'+(r.color||'transparent')+'"><img width="24" height="24" src="/icons/categories/native24/'+r.icon+'.svg" alt=""></span>':r.text?MapModes.waypoint(r.text):'<i class="key-swatch'+(r.line?' key-line':'')+'" style="--key-color:'+r.color+'" aria-hidden="true"></i>'}<span>${escape(r.label)}</span></div>`).join(''):'<p class="key-empty">No overlays in this view.</p>';$('keyAbout').innerHTML=details.length?details.map(t=>'<p class="key-empty">'+escape(t)+'</p>').join(''):'<p class="key-empty">This key follows the overlays currently drawn in your map view.</p>';
 }
 function schedule(){if(card.hidden||!$('keyAll').hidden)return;clearTimeout(timer);timer=setTimeout(render,180);}
 function open(){card.hidden=false;signature='';if(matchMedia('(max-width:700px)').matches){MapUI.close();document.dispatchEvent(new CustomEvent('workspace-collapse',{detail:true}));}if($('keyAll').hidden){observe();render();}else $('keyViewCount').textContent=Object.keys(MapMarkerRoles).length+' icons';$('closeMapKey').focus({preventScroll:true});}
 $('closeMapKey').onclick=()=>{card.hidden=true;observer?.disconnect();observedScene=null;};
 document.addEventListener('inspector-view-changed',({detail})=>{if(detail&&!card.hidden)$('closeMapKey').click();});
 const button=document.createElement('button');button.id='openMapKey';button.type='button';button.className='text-button';button.textContent='Legend';button.setAttribute('aria-controls','mapKeyWidget');button.onclick=open;$('resetLayers').before(button);
 const control=document.createElement('button');control.type='button';control.className='map-key-control';control.textContent='Legend';control.setAttribute('aria-controls','mapKeyWidget');control.onclick=open;document.querySelector('.map-tool-actions')?.append(control);
 document.addEventListener('swell-change',schedule);map.on('moveend',schedule);map.on('sourcechange',schedule);document.addEventListener('change',schedule);document.addEventListener('input',schedule);document.addEventListener('forecast-updated',schedule);document.addEventListener('renderer-changed',schedule);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!card.hidden){card.hidden=true;observer?.disconnect();observedScene=null;}if(e.key==='?'&&!e.metaKey&&!e.ctrlKey&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)&&!document.querySelector('dialog[open]')){e.preventDefault();open();}});
}
if(typeof module!=='undefined')module.exports=ViewportMapKey;
