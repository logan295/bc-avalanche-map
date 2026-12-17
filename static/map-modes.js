/* Each activity has its own saved switches. The catalog and the quick switches
   both drive the same inputs, so they share one renderer and one data cache. */
const MapModes=(()=>{
  const access=['trailheadsOn','parkingOn','destinationsOn'];
  const modes={
    explore:{name:'Explore',color:'#75bcff',activity:'hike',caption:'All activities',icon:'<circle cx="12" cy="12" r="9"/><path d="M16.7 6.5 14 14l-6.7 3.5L10 10z"/>',
      groups:{'Popular layers':['trailsOn','bikeTrailsOn','toursOn','public-mvum','surfOn'],'Places':['dispersedOn',...access],'Terrain':['forecastOn','public-contours','peaksOn']}},
    backcountry:{name:'Backcountry',color:'#cd9bff',activity:'ski',caption:'Ski tours & snow',icon:'<path d="m2 19 7-14 4 8 3-5 6 11zM6 11l3 2 2-3m1 9 4-6m0 0h-3m3 0v3"/>',
      on:['forecastOn','toursOn','runsOn','liftsOn','snotelOn','peaksOn',...access],
      groups:{'Snow & terrain':['forecastOn','toursOn','slopeAngleOn','snotelOn','public-contours','peaksOn'],'Ski areas':['runsOn','liftsOn'],'Approach':['trailsOn','dispersedOn',...access]}},
    ohv:{name:'OHV',color:'#ff785a',activity:'offroad',caption:'4×4 & forest roads',icon:'<path d="m4 11 2-6h12l2 6M2 11h20v7H2zM5 18v2m14-2v2M6 14h1m10 0h1m-8 0v1m4-1v1"/>',
      on:['public-mvum','public-roads','tracksOn','dispersedOn','campOn','parkingOn'],
      groups:{'Motorized routes':['public-mvum','public-roads','tracksOn','public-blm'],'Land & access':['publicLandOn','privateLandOn','blmShadeOn','parkingOn','dispersedOn','campOn'],'Terrain':['public-contours','forecastOn']}},
    hike:{name:'Hike & Camp',color:'#53efb2',activity:'hike',caption:'Foot trails & camps',icon:'<path d="M2 20 13 4m9 16L11 4M4 18h16M9 18l3-5 3 5M4 6h3m-1.5-1.5v3"/>',
      on:['trailsOn','dispersedOn','campOn','cpwOn','peaksOn',...access],
      groups:{'On foot':['trailsOn','cpwOn','public-trails','dispersedOn','campOn','climbOn'],'Trail access':access,'Terrain':['peaksOn','public-contours','forecastOn']}},
    bike:{name:'Mountain Bike',color:'#ffb449',activity:'bike',caption:'Singletrack & access',icon:'<circle cx="5.5" cy="15.5" r="4"/><circle cx="18.5" cy="15.5" r="4"/><path d="M5.5 15.5 10 8h6l-4 7.5H5.5m6.5 0L9 6H7m11.5 9.5L15 4h3"/>',
      on:['bikeTrailsOn','tracksOn',...access],
      groups:{'Riding':['bikeTrailsOn','tracksOn','cpwOn','public-trails','public-roads'],'Trail access':[...access,'dispersedOn','campOn'],'Terrain':['public-contours','slopeAngleOn','forecastOn']}},
    climb:{name:'Climb',color:'#fc99bb',activity:'hike',caption:'Crags & approaches',icon:'<circle cx="13" cy="5" r="2"/><path d="M5 22 3 16l4-7 2-7m1 9 5-2 3-6m-3 6 1 5 5 3m-5-3-5 1-1 6"/>',
      on:['climbOn','trailsOn','peaksOn',...access],groups:{'Climbing':['climbOn','peaksOn','slopeAngleOn'],'Approach':['trailsOn',...access,'dispersedOn'],'Terrain':['public-contours','forecastOn']}},
    history:{name:'History',color:'#ffcf85',activity:'hike',caption:'Archives & records',icon:'<path d="M3 4h18v4H3zM5 8v12h14V8m-9 5h4"/>',
      on:['nuclearOn','flightHistoryOn','investigationOn'],groups:{'Historical records':['nuclearOn','flightHistoryOn','investigationOn'],'Orientation':['public-contours','peaksOn']}},
    water:{name:'Water',color:'#55e5ff',activity:'hike',caption:'Surf & swimming',icon:'<path d="M2 15c6 0 6-11 14-10 3 0 5 2 6 5-7-5-11 5-4 5M2 19q3-3 6 0t6 0 6 0"/>',
      on:['waterfallsOn','swimOn','hotSpringsOn','surfOn','parkingOn'],
      groups:{'On the water':['surfOn','swimOn','waterfallsOn','hotSpringsOn'],'Shore access':['parkingOn','trailsOn','trailheadsOn','dispersedOn','campOn'],'Conditions':['swellOn','wxOn','forecastOn']}}
  };
  const roles={trailsOn:'hiking',bikeTrailsOn:'bike',tracksOn:'tracks',runsOn:'ski',toursOn:'backcountry',liftsOn:'lift',dispersedOn:'dispersed',nuclearOn:'nuclear',flightHistoryOn:'flightHistory',investigationOn:'investigation',campOn:'backpacking',climbOn:'climb',surfOn:'surf',swellOn:'surf',waterfallsOn:'waterfall',hotSpringsOn:'hotSpring',swimOn:'swimming',trailheadsOn:'trailhead',parkingOn:'parking',destinationsOn:'place',peaksOn:'peak',snotelOn:'snow',wxOn:'weather',cpwOn:'cpw','public-mvum':'mvum','public-roads':'roads','public-trails':'trails','public-blm':'blm'};
  const ids=[...Object.keys(roles),'cpwWinterOnly','public-contours','forecastOn','slopeAngleOn','slopeOn','publicLandOn','privateLandOn','blmShadeOn','countyZoningOn','countyTaxlotsOn'];
  const hints={swellOn:'Arrows show travel · Tap for height & period',dispersedOn:'USFS area references · CO & OR',nuclearOn:'DOE archive · 1945–1992',flightHistoryOn:'White Sands & Cape Canaveral',investigationOn:'Agency statements · county level','public-mvum':'Forest Service vehicle designations',forecastOn:'Regional danger ratings',campOn:'Mapped sites and huts'};
  const labels={peaksOn:'Peaks',cpwOn:'Colorado trails',forecastOn:'Avalanche forecast',slopeAngleOn:'Slope angle','public-contours':'Topo contours',snotelOn:'Snow depth',wxOn:'Weather stations',publicLandOn:'Public boundaries',privateLandOn:'Private or unknown land',blmShadeOn:'BLM land'};
  const key='bc-map-modes-v1';
  let current='explore';
  function badge(m){
    return `<svg width="38" height="42" viewBox="0 0 38 42" aria-hidden="true"><path fill="#080e1d" stroke="${m.color}" stroke-width="2" d="M19 2 36 10V28L19 40 2 28V10Z"/><path d="M6 26V12L19 6 32 12V26L19 35Z" fill="${m.color}"/><g transform="translate(7 8)" fill="none" stroke="#071322" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${m.icon}</g></svg>`;
  }
  // Paths instead of text keep labels crisp in both HTML and GPU markers.
  const glyphs={A:'M0 10 3 0 6 10M1 7H5',B:'M0 0V10H4Q8 8 4 5Q8 1 4 0ZM0 5H4',0:'M0 1 1 0H5L6 1V9L5 10H1L0 9Z',1:'M1 2 3 0V10M1 10H5',2:'M0 1 1 0H5L6 1V4L0 9V10H6',3:'M0 0H5L6 1V4L5 5H2M5 5L6 6V9L5 10H0',4:'M5 10V0L0 7H6',5:'M6 0H0V5H5L6 6V9L5 10H0',6:'M6 0H2L0 2V9L1 10H5L6 9V6L5 5H0',7:'M0 0H6L2 10',8:'M1 0H5L6 1V4L5 5H1L0 4V1ZM1 5 0 6V9L1 10H5L6 9V6L5 5',9:'M0 10H4L6 8V1L5 0H1L0 1V4L1 5H6'};
  function selection(mode=current){
    return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="38" viewBox="0 0 32 38">
      <path fill="#10192b" stroke="white" stroke-width="2" stroke-linejoin="round" d="M9 2H23L30 9V23L22 29H20L16 36L12 29H10L2 23V9Z"/>
      <circle cx="16" cy="16" r="12" fill="${modes[mode].color}"/>
      <g stroke="#071322" stroke-width="2.2" stroke-linecap="round" fill="none">
        <circle cx="16" cy="16" r="6"/><path d="M16 7v4m0 10v4M7 16h4m10 0h4"/>
      </g><circle cx="16" cy="16" r="2" fill="#071322"/>
    </svg>`;
  }
  function waypoint(label,mode=current){
    const color=modes[mode].color,chars=String(label).split('').filter(c=>Object.hasOwn(glyphs,c)).slice(0,2);
    const shape=label==='A'?'M3 16a13 13 0 1 1 26 0 13 13 0 1 1-26 0':label==='B'?'M3 3H29V29H3Z':'M10 3H22L29 10V22L22 29H10L3 22V10Z';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="40" viewBox="0 0 32 38" aria-hidden="true"><path fill="#081323" stroke="white" stroke-width="1.6" d="M8 25H24L16 37Z"/><path d="${shape}" fill="${color}" stroke="white" stroke-width="4"/><path d="${shape}" fill="${label==='B'?'#081323':color}" stroke="#081323" stroke-width="2"/><g stroke="${label==='B'?color:'#081323'}" stroke-width="1.9" fill="none" stroke-linejoin="round" stroke-linecap="round" transform="translate(${chars.length===2?8.5:12.1} ${chars.length===2?11:9.5}) scale(${chars.length===2?1:1.3})">${chars.map((c,i)=>'<path transform="translate('+i*9+' 0)" d="'+glyphs[c]+'"/>').join('')}</g></svg>`;
  }
  function settings(id,saved,defaults){
    return Object.fromEntries(ids.map(k=>[k,typeof saved?.[k]==='boolean'?saved[k]:id==='explore'?!!defaults[k]:modes[id].on.includes(k)]));
  }
  function init({show,mark}){
    const $=id=>document.getElementById(id),focus=$('layer-focus'),launch=$('modeSwitch'),dialog=$('modePicker');
    const read=()=>Object.fromEntries(ids.map(id=>[id,$(id).checked]));
    const defaults=Object.fromEntries(ids.map(id=>[id,$(id).defaultChecked]));
    let saved={},switching=false;
    try{const data=JSON.parse(localStorage.getItem(key));if(data?.profiles&&Object.hasOwn(modes,data.current)){saved={...data.profiles};current=data.current;}}catch(_){}
    function persist(){
      if(switching)return;
      saved[current]={...read(),isolate:$('layersView').dataset.trailView};
      try{localStorage.setItem(key,JSON.stringify({current,profiles:saved}));}catch(_){}
      for(const b of focus.querySelectorAll('[data-toggle]'))b.setAttribute('aria-checked',String($(b.dataset.toggle).checked));
    }
    function render(){
      const m=modes[current];
      document.body.dataset.mapMode=current;document.body.style.setProperty('--mode-color',m.color);
      launch.innerHTML=badge(m)+'<span><small>BC MAPPING</small><strong>'+m.name+'</strong></span>'+uiIcon('chevronDown');
      launch.setAttribute('aria-label','Switch map mode, '+m.name);
      for(const b of dialog.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===current));
      focus.replaceChildren();
      for(const [title,items] of Object.entries(m.groups)){
        const h=document.createElement('h3');h.textContent=title;focus.append(h);
        for(const id of items){
          const b=document.createElement('button'),role=roles[id];
          b.type='button';b.role='switch';b.dataset.toggle=id;
          if(role)b.append(categoryBadge(role,25));
          else b.innerHTML=uiIcon(id==='forecastOn'?'shield':id.includes('Land')||id==='blmShadeOn'?'land':'terrain');
          const copy=document.createElement('span');copy.textContent=labels[id]||$(id).labels[0].firstChild.textContent;
          if(hints[id]){const hint=document.createElement('small');hint.textContent=hints[id];copy.append(hint);}
          b.append(copy,document.createElement('i'));
          b.onclick=()=>$(id).click();focus.append(b);
        }
      }
      if(current==='water'){
        const coast=document.createElement('button');coast.textContent='West Coast swell →';
        coast.onclick=()=>document.dispatchEvent(new Event('show-swell'));focus.append(coast);
        const states=document.createElement('div');states.className='coast-views';
        for(const [id,label] of [['washington','WA'],['oregon','OR'],['california','CA']]){
          const b=document.createElement('button');b.textContent=label;b.setAttribute('aria-label','Show '+id+' swell');
          b.onclick=()=>document.dispatchEvent(new CustomEvent('show-swell',{detail:id}));states.append(b);
        }
        focus.append(states);
      }
      if(current==='history'){
        const browse=document.createElement('button');browse.textContent='Browse historical records →';
        browse.onclick=()=>document.dispatchEvent(new Event('browse-archive'));focus.append(browse);
      }
      if(current==='ohv'){
        const note=document.createElement('p');note.textContent='Designations are reference layers. Verify seasonal restrictions and vehicle access.';focus.append(note);
      }
      document.dispatchEvent(new CustomEvent('map-mode-changed',{detail:{id:current,...m}}));
    }
    function select(id,reset=false){
      if(!Object.hasOwn(modes,id))return;
      switching=true;current=id;
      const profile=reset?null:saved[id],next=settings(id,profile,defaults),changed=[];
      mark(['hiking','bike','mvum','all'].includes(profile?.isolate)?profile.isolate:'');
      for(const k of ids)if($(k).checked!==next[k]){$(k).checked=next[k];changed.push($(k));}
      // Set the entire state before any listener runs. One filter pass handles
      // all local recreation switches, including the Discover activity filter.
      for(const input of changed)if(!input.dataset.localRecreation)input.dispatchEvent(new Event('change',{bubbles:true}));
      $('activity').value='all';$('activity').dispatchEvent(new Event('change',{bubbles:true}));
      switching=false;render();persist();show('focus');
    }
    for(const [id,m] of Object.entries(modes)){
      const b=document.createElement('button');b.type='button';b.dataset.mode=id;b.style.setProperty('--mode-color',m.color);
      b.innerHTML=badge(m)+'<strong>'+m.name+'</strong><small>'+m.caption+'</small>';
      b.onclick=()=>{dialog.close();if(id!==current){persist();select(id);}else show('focus');};$('modeGrid').append(b);
    }
    dialog.onclick=e=>{if(e.target!==dialog)return;
      const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();};
    launch.onclick=()=>{const r=launch.getBoundingClientRect();
      dialog.style.setProperty('--menu-left',Math.max(10,Math.min(innerWidth-352,r.left))+'px');
      dialog.style.setProperty('--menu-top',Math.max(12,Math.min(innerHeight-570,r.bottom+6))+'px');
      dialog.showModal();dialog.querySelector('[aria-pressed=true]').focus();};
    $('modeClose').onclick=()=>dialog.close();
    $('resetLayers').addEventListener('click',e=>{if(current!=='explore'){e.stopImmediatePropagation();select(current,true);}else queueMicrotask(persist);},true);
    document.addEventListener('change',e=>{if(ids.includes(e.target.id))persist();});
    for(const name of ['trail-view-change','public-layers-nearby'])document.addEventListener(name,()=>queueMicrotask(persist));
    $('toggleHazards').addEventListener('click',persist);
    if(saved[current])select(current);
    else{render();persist();show('focus');}
  }
  return {init,modes,settings,roles,badge,selection,waypoint,get current(){return current;},get active(){return modes[current];}};
})();
if(typeof module!=='undefined')module.exports=MapModes;
