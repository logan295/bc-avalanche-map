/* The glyphs and layer colors are generated together from build_native_map_symbols.py. */
const MapMarkerRoles=typeof module!=='undefined'?require('./icons/categories/manifest.json'):MapSymbolStyles;
const SkiRunColors=Object.freeze({
  novice:'#3c9b53',easy:'#3c9b53',intermediate:'#1676d2',advanced:'#242a35',
  expert:'#8c3f95',freeride:'#9a4db3',extreme:'#542866',unrated:'#5a6a80'
});
function markerRole(p){
  const c=p.category;
  if(['shared','nuclear','flightHistory','investigation','dispersed','waterfall','swimming','hotSpring','weather','snow','ownership','surf','lift','climb','parking','trailhead','peak'].includes(c))return c;
  if(['trails','roads','mvum','blm','cpw'].includes(p.dataset))return p.dataset;
  if(c==='camp'||p.activity==='backpacking')return 'backpacking';
  if(c==='resort'||c==='piste'||p.kind==='Resort area')return 'ski';
  if(c==='tour'||p.kind==='Backcountry area')return 'backcountry';
  if(c==='road')return 'tracks';
  if(c==='trail'){
    if(p.displayRole==='hiking'||p.displayRole==='bike')return p.displayRole;
    if(p.mtb_scale||p.mtb_scale===0||p.highway==='cycleway'||p.bicycle==='designated')return 'bike';
    if(['track','unclassified','service','road'].includes(p.highway)&&['yes','designated','permissive'].includes(p.motorcar||p.motor_vehicle))return 'tracks';
    return 'hiking';
  }
  return 'place';
}
function trailColor(p){
  if(p.category==='piste')return Object.hasOwn(SkiRunColors,p.difficulty)?SkiRunColors[p.difficulty]:SkiRunColors.unrated;
  return MapMarkerRoles[markerRole(p)].color;
}
function categoryBadge(role,size=32){
  const image=document.createElement('img');image.src='/icons/categories/native24/'+(MapMarkerRoles[role]?role:'place')+'.svg';image.width=size;image.height=size;image.alt='';image.className='map-category-badge';image.setAttribute('aria-hidden','true');return image;
}
function nativeMapSymbol(role,size=24){
  role=MapMarkerRoles[role]?role:'place';
  if(typeof NativeMapSymbols!=='undefined'&&NativeMapSymbols[role]){
    const template=document.createElement('template');template.innerHTML=NativeMapSymbols[role];
    const svg=template.content.firstElementChild;svg.setAttribute('width',String(size));svg.setAttribute('height',String(size));svg.setAttribute('aria-hidden','true');svg.style.display='block';return svg;
  }
  const image=categoryBadge(role,size);image.src='/icons/categories/native24/'+role+'.svg';
  image.style.width=size+'px';image.style.height=size+'px';image.style.display='block';image.style.filter='none';return image;
}
function mapPin(PinElement,role,scale=1){
  // The GPU slot uses intrinsic image dimensions, so use an explicitly sized SVG.
  const template=document.createElement('template');template.content.append(nativeMapSymbol(role,Math.round(24*scale)));return template;
}
function categoryBadgeHTML(properties,size=32){const role=markerRole(properties);return '<img class="map-category-badge" src="/icons/categories/native24/'+role+'.svg" width="'+size+'" height="'+size+'" alt="">';}
if(typeof module!=='undefined')module.exports={MapMarkerRoles,markerRole,trailColor,SkiRunColors};
