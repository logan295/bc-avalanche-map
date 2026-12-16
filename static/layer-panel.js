/* One set of actual map switches, grouped by task. Presets only change line layers. */
const TrailViews={
  role:typeof module!=='undefined'?require('./map-markers.js').markerRole:markerRole,
  ids:['trailsOn','bikeTrailsOn','public-mvum','runsOn','toursOn','liftsOn','tracksOn','public-trails','public-roads','public-blm','cpwOn'],
  enabled(view,id){
    if(view==='all')return true;
    if(id==='cpwOn')return view==='hiking'||view==='bike';
    return id===({hiking:'trailsOn',bike:'bikeTrailsOn',mvum:'public-mvum'})[view];
  },
  includes(view,p){
    if(view!=='hiking'&&view!=='bike')return true;
    const tag=view==='bike'?p.bicycle:p.foot;
    if(p.dataset==='cpw')return p.category==='trail'&&tag==='yes';
    if(p.category!=='trail'||['no','private'].includes(p.access)||['no','private','dismount'].includes(tag))return false;
    if(view==='bike')return this.role(p)==='bike'||['yes','permissive'].includes(tag);
    return this.role(p)==='hiking'||['yes','designated','permissive'].includes(tag);
  }
};
if(typeof module!=='undefined')module.exports=TrailViews;

function initLayerPanel(root){
  const $=id=>document.getElementById(id),controls=$('controls'),list=document.createElement('div');
  list.id='layerList';
  const groups={};
  for(const name of ['focus','trails','places','settings']){
    const group=groups[name]=document.createElement('div');
    group.id='layer-'+name;list.append(group);
  }
  const heading=(group,text)=>{
    const h=document.createElement('h3');h.textContent=text;group.append(h);
  };
  const add=(group,text,ids)=>{
    heading(group,text);
    for(const id of ids){
      const input=$(id),row=input.closest('.layer-row,.control-toggle');
      if(row.matches('.layer-row'))row.addEventListener('click',e=>{
        if(!e.target.closest('label,input,button'))input.click();
      });
      group.append(row);
    }
  };
  const {trails,places,settings}=groups;
  root.querySelector('.page-title h2').textContent='Layers';
  add(trails,'Trail lines',['trailsOn','bikeTrailsOn','public-mvum','tracksOn','public-trails','public-roads','public-blm']);
  trails.append($('cpwLayerControls'),$('publicLayerStatus'));
  add(trails,'Ski areas',['runsOn','toursOn','liftsOn']);
  add(places,'Water',['waterfallsOn','swimOn','hotSpringsOn','surfOn','swellOn']);
  add(places,'Outdoors',['dispersedOn','campOn','climbOn','trailheadsOn','parkingOn','destinationsOn','peaksOn']);
  add(places,'History & records',['nuclearOn','flightHistoryOn','investigationOn']);
  add(places,'Display',['iconsOn']);
  // Keep the legacy master input available for existing command handlers.
  $('recreationOn').closest('.layer-row').hidden=true;
  controls.append($('recreationOn').closest('.layer-row'));
  const terrain=$('op').closest('.layer-section'),land=$('publicLandOn').closest('.layer-section'),display=$('googleStyle').closest('.layer-section');
  settings.append($('forecastOn').closest('.layer-master'),terrain,$('public-contours').closest('.layer-row'),land,display,$('localDataLayers'),$('navigationSettings'));
  for(const section of settings.querySelectorAll('.layer-section')){
    const h=document.createElement('h3');h.textContent=section.querySelector('summary').textContent;
    section.querySelector('summary').remove();
    section.replaceWith(h,...section.childNodes);
  }
  for(const section of root.querySelectorAll('.layer-section'))section.remove();
  controls.append(list);root.append(controls);
  const statusButton=document.createElement('button'),statusList=document.createElement('div');
  statusButton.className='layer-status-button';statusButton.type='button';statusButton.setAttribute('aria-label','Layer status');statusButton.title='Layer status';statusButton.innerHTML='<span aria-hidden="true"></span>';
  root.querySelector('.page-title h2').after(statusButton);
  heading(settings,'Layer status');settings.append(statusList);
  function show(name){
    $('waterResults')?.remove();
    for(const [id,group]of Object.entries(groups))group.hidden=name!==id;
    for(const b of root.querySelectorAll('[data-group]'))b.setAttribute('aria-pressed',String(b.dataset.group===name));
    $('trailPresets').hidden=name!=='trails';list.scrollTop=0;
  }
  for(const b of root.querySelectorAll('[data-group]')){
    b.setAttribute('aria-controls','layer-'+b.dataset.group);
    b.onclick=()=>show(b.dataset.group);
  }
  statusButton.onclick=()=>{show('settings');list.scrollTop=list.scrollHeight;};
  show('trails');
  const shortcuts=[...root.querySelectorAll('[data-preset]')];
  function mark(view){
    for(const b of shortcuts)b.setAttribute('aria-pressed',String(b.dataset.preset===view));
    try{localStorage.setItem('bc-trail-view',view);}catch(_){}
    root.dataset.trailView=view;
  }
  function preset(view,restoring=false){
    mark(view);
    const changed=[];
    for(const id of TrailViews.ids){
      const input=$(id),enabled=TrailViews.enabled(view,id);
      if(input.checked!==enabled){input.checked=enabled;changed.push(input);}
    }
    if($('cpwWinterOnly').checked&&!restoring){$('cpwWinterOnly').checked=false;changed.push($('cpwWinterOnly'));}
    for(const input of changed)if(input.id.startsWith('public-'))input.dispatchEvent(new Event('change',{bubbles:true}));
    for(const input of changed)if(input.id.startsWith('cpw'))input.dispatchEvent(new Event('change',{bubbles:true}));
    document.dispatchEvent(new Event('trail-view-change'));
  }
  for(const b of shortcuts){
    const view=b.dataset.preset;
    if(view!=='all')b.prepend(categoryBadge(view,20));
    b.title=view==='all'?'Show all trail lines':'Isolate '+b.textContent+' trails';
    b.onclick=()=>preset(view);
  }
  root.addEventListener('change',e=>{
    if((TrailViews.ids.includes(e.target.id)&&e.target.checked!==TrailViews.enabled(root.dataset.trailView,e.target.id))||e.target.id==='recreationOn'){
      if(root.dataset.trailView){mark('');document.dispatchEvent(new Event('trail-view-change'));}
    }
  });
  // Clear isolation before the reset handlers restore the actual input defaults.
  $('resetLayers').addEventListener('click',()=>{mark('');show('trails');},true);
  let saved='';
  try{saved=localStorage.getItem('bc-trail-view')||'';}catch(_){}
  if(shortcuts.some(b=>b.dataset.preset===saved))preset(saved,true);
  else mark('');
  MapModes.init({show,mark});
  return {statusButton,statusList};
}
