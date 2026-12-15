/* Activity roles use the downloaded Lucide artwork and the supplied ski icon. */
const MapMarkerRoles={
 weather:{label:'Weather',color:'#d4e7f3',icon:'cloud-sun'},snow:{label:'Snow depth',color:'#b7e9ef',icon:'snowflake'},ownership:{label:'Land ownership',color:'#a8d4b2',icon:'map'},
 surf:{label:'Surf spot',color:'#6bcfc3',icon:'waves'},
 hiking:{label:'Hiking',color:'#1769ef',icon:'footprints'},bike:{label:'Mountain biking',color:'#cf6518',icon:'bike'},ski:{label:'Skiing',color:'#52bcf3',icon:'ski'},backcountry:{label:'Backcountry',color:'#8052d5',icon:'mountain-snow'},backpacking:{label:'Backpacking / camping',color:'#a66716',icon:'backpack'},parking:{label:'Parking',color:'#244d78',icon:'square-parking'},trailhead:{label:'Trailhead',color:'#167c9d',icon:'signpost'},peak:{label:'Peak',color:'#345780',icon:'mountain-snow'},place:{label:'Place',color:'#1769ef',icon:'map-pin'},lift:{label:'Ski lift',color:'#efb7cb',icon:'cable-car'},climb:{label:'Climbing',color:'#f1d987',icon:'mountain'}
};
function markerRole(p){if(['weather','snow','ownership'].includes(p.category))return p.category;if(p.category==='surf')return'surf';if(p.category==='lift'||p.category==='climb')return p.category;if(p.category==='resort')return'ski';if(p.category==='parking'||p.category==='trailhead')return p.category;if(p.category==='camp'||p.activity==='backpacking')return'backpacking';if(p.category==='piste'||p.kind==='Resort area')return'ski';if(p.category==='tour'||p.kind==='Backcountry area')return'backcountry';if(p.category==='trail')return p.mtb_scale||p.highway==='cycleway'||p.bicycle==='designated'?'bike':'hiking';if(p.category==='peak')return'peak';return'place';}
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
if(typeof module!=='undefined')module.exports={MapMarkerRoles,markerRole};
