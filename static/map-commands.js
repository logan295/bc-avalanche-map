/* Command interpretation contains no generated map geometry. */
const MapCommands=(()=>{
  const layers={'swell direction':'swellOn','oregon swell':'swellOn','surf spots':'surfOn','dispersed camping':'dispersedOn','slope angle':'slopeAngleOn',waterfalls:'waterfallsOn','swimming holes':'swimOn','hot springs':'hotSpringsOn',mtb:'bikeTrailsOn',ohv:'public-mvum','avalanche colors':'forecastOn','danger colors':'forecastOn',contours:'public-contours',topography:'public-contours',trails:'trailsOn','hiking trails':'trailsOn','bike trails':'bikeTrailsOn','roads and tracks':'tracksOn',camping:'campOn',climbing:'climbOn',parking:'parkingOn','ski runs':'runsOn','ski lifts':'liftsOn',peaks:'peaksOn','blm shading':'blmShadeOn'};
  const blank=()=>({mode:'search',area_query:null,start_query:null,end_query:null,waypoint_queries:[],overnight_queries:[],activity:'all',category:'all',route_action:'new',days:null,distance_miles:null,layer_actions:[],camera_action:'none',clarification:''});
  function parse(text){
    const q=text.trim(),s=q.toLowerCase(),out=blank();let m;
    const cameras={'zoom in':'zoom_in','zoom out':'zoom_out','face north':'north','north up':'north','show 3d':'terrain','show 2d':'flat','fit route':'fit_route','hide widgets':'hide_widgets'};
    if(/^(?:reverse|reverse (?:the |my )?route)[.!]?$/.test(s))return {...out,mode:'route',route_action:'reverse'};
    if(/^(?:make (?:it |this |this route )?(?:an? )?)?out[ -](?:and|&)[ -]back[.!]?$/.test(s))return {...out,mode:'route',route_action:'out_and_back'};
    if(cameras[s])return {...out,mode:'camera',camera_action:cameras[s]};
    if((m=s.match(/^(?:turn|switch)\s+(on|off)\s+(.+)$/))&&layers[m[2]])return {...out,mode:'layers',layer_actions:(m[2]==='trails'?['trailsOn','bikeTrailsOn','tracksOn']:[layers[m[2]]]).map(id=>({id,enabled:m[1]==='on'}))};
    if((m=q.match(/^(?:find|show|search for|locate)\s+(?:me\s+)?(?:all\s+)?(?:the\s+)?(ski resorts?|ski areas?|resorts?|parking|trailheads?|dispersed camping|campsites?|peaks?)\s+(?:near|around|in)\s+(.+?)[.!]?$/i))){const word=m[1].toLowerCase();return {...out,mode:'search',area_query:m[2],category:/resort|ski area/.test(word)?'resort':/dispersed/.test(word)?'dispersed':/camp/.test(word)?'camp':/trailhead/.test(word)?'trailhead':/parking/.test(word)?'parking':'peak',activity:/ski|resort/.test(word)?'ski':'all'};}
    if((m=q.match(/^(?:go to|fly to|navigate to|show me)\s+(.+?)[.!]?$/i)))return {...out,mode:'navigate',area_query:m[1]};
    if((m=q.match(/^(?:weather|forecast)(?:\s+(?:at|in|near|for))?\s+(.+?)[.!]?$/i)))return {...out,mode:'weather',area_query:m[1]};
    if((m=q.match(/^(?:(backpack|hike|bike|ski)\s+)?from\s+(.+?)\s+to\s+(.+?)[.!]?$/i))){const first=m[2].split(/\s+via\s+/i),last=m[3].split(/\s+via\s+/i),vias=[...first.slice(1),...last.slice(1)].flatMap(x=>x.split(/\s*,\s*/)).filter(Boolean);if(vias.length>64)throw new Error('Use up to 64 intermediate stops.');return {...out,mode:'route',activity:(m[1]||'all').toLowerCase(),start_query:first[0],end_query:last[0],waypoint_queries:vias};}
    if((m=q.match(/^(?:find|suggest) (?:me )?(?:an? )?(hike|bike ride|backpacking route) (?:under|up to|less than|no more than) (\d+(?:\.\d+)?) miles? (?:near|around|in) (.+?)[.!]?$/i)))
      return {...out,mode:'discover',activity:/bike/i.test(m[1])?'bike':/backpack/i.test(m[1])?'backpack':'hike',distance_miles:+m[2],area_query:m[3],maximum:true};
    if((m=q.match(/^(?:find|suggest)\s+(?:me\s+)?(?:a\s+)?(?:(\d+(?:\.\d+)?)[ -]mile\s+)?(hike|bike ride|backpacking route)\s+(?:near|around|in)\s+(.+?)[.!]?$/i)))return {...out,mode:'discover',activity:/bike/i.test(m[2])?'bike':/backpack/i.test(m[2])?'backpack':'hike',area_query:m[3],distance_miles:m[1]?+m[1]:null};
    if(/^(?:return|go back) to (?:the )?start[.!]?$/i.test(q))return {...out,mode:'route',route_action:'return_to_start',activity:'all'};
    if((m=q.match(/^add\s+(.+?)\s+(?:as (?:a )?stop|to (?:my |the )?route)[.!]?$/i)))return {...out,mode:'route',route_action:'add_stop',end_query:m[1],activity:'all'};
    return null;
  }
  function rank(features,coord,category,meters){const seen=new Set();return features.filter(f=>{const p=f.properties||{},g=f.geometry;if(g?.type!=='Point'||!p.name||seen.has(p.name.toLowerCase()))return false;let ok=category==='all'||category==='resort'&&['destination','resort'].includes(p.category)&&/resort|ski|winter/i.test(p.kind||p.name+' '+p.category)||p.category===category||category==='camp'&&/camp|hut/.test(p.category);if(ok)seen.add(p.name.toLowerCase());return ok;}).map(feature=>({feature,distance_m:meters(coord,feature.geometry.coordinates)})).filter(x=>x.distance_m<160000).sort((a,b)=>a.distance_m-b.distance_m).slice(0,20);}
  function tiles(coords,max=24){const boxes=new Map();for(let i=1;i<coords.length;i++){const a=coords[i-1],b=coords[i],w=Math.min(a[0],b[0])-.018,e=Math.max(a[0],b[0])+.018,s=Math.min(a[1],b[1])-.018,n=Math.max(a[1],b[1])+.018;for(let x=w;x<e;x+=.22)for(let y=s;y<n;y+=.16){const box=[x,y,Math.min(x+.24,e),Math.min(y+.18,n)].map(v=>+v.toFixed(4)),key=box.join(',');boxes.set(key,box);if(boxes.size>max)throw new Error('This trip spans more than 24 detailed trail areas. Split it into smaller trips to retain complete source geometry.');}}return [...boxes.values()];}
  return {parse,rank,tiles,blank};
})();
if(typeof module!=='undefined')module.exports=MapCommands;
