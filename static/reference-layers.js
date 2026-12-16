/* Area and archive positions have their own inspector. They are not route stops. */
function referenceLayers({getScene,syncScene,esc,notify}){
  const $=id=>document.getElementById(id),labels={nuclear:'Nuclear test archive',flightHistory:'Missile test history',investigation:'Public investigation',dispersed:'Dispersed camping'};
  const ids=Object.keys(labels).map(k=>k+'On');
  let archive=[],camp=[],loading;
  const enabled=f=>$(f.properties.category+'On').checked;
  const camps=BCRegions.read('/data/dispersed.geojson','low').then(fc=>{camp=fc.features;if($('dispersedOn').checked)syncScene();return camp;}).catch(()=>{notify('Camping references unavailable.');return [];});
  function load(){
    return loading??=BCRegions.read('/data/history.geojson','low').then(fc=>{
      archive=fc.features.sort((a,b)=>b.properties.date.localeCompare(a.properties.date));syncScene();
    }).catch(()=>{loading=null;notify('Historical archive unavailable.');});
  }
  function visible(){
    const active=ids.slice(0,-1).some(id=>$(id).checked);
    if(active&&!archive.length)load();
    return [...(active?archive.filter(enabled):[]),...($('dispersedOn').checked?camp:[])];
  }
  function inspect(f,fly){
    const p=f.properties,c=f.geometry.coordinates,isCamp=p.category==='dispersed';
    if(fly)getScene()?.lookAt(...c,isCamp?20000:p.category==='nuclear'?40000:145000);
    getScene()?.setSelectedFeature(null);
    const body=$('detailBody');
    const description=isCamp?'The Forest Service lists dispersed camping in this area. This pin represents an area record. Confirm permitted sites, seasonal closures and vehicle rules with the forest before traveling.':p.description;
    const link=(url,title)=>/^https:\/\//.test(url)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(title)+' ↗</a>':'';
    body.innerHTML='<article class="trail-card reference-card"><div>'+categoryBadgeHTML(p,28)+esc(labels[p.category])+'</div><h2>'+esc(p.name)+'</h2><strong>'+esc(p.date||p.forest||'')+'</strong><p>'+esc(description)+'</p>'+link(p.source_url,p.source)+(isCamp?link(p.area_url,'Forest Service area')+'<button>Save area</button>':'<button>Browse archive</button>')+'</article>';
    body.querySelector('button').onclick=isCamp?()=>document.dispatchEvent(new CustomEvent('search-action',{detail:{action:'save',feature:f}})):browse;
    MapUI.open('detail');
    if(isCamp)document.dispatchEvent(new CustomEvent('map-place-selected',{detail:f}));
  }
  async function browse(){
    await load();
    const dialog=document.createElement('dialog');dialog.className='bc-dialog';
    dialog.innerHTML='<header><h2>Historical records</h2><button aria-label="Close">×</button></header><input type="search" placeholder="Name, topic or year" aria-label="Find a record"><select aria-label="Collection"><option value="">All collections</option>'+Object.entries(labels).slice(0,-1).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select><p role="status"></p><section></section><footer><button>Previous</button><button>Next</button></footer>';
    document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.querySelector('button').onclick=()=>dialog.close();
    const q=dialog.querySelector('input'),type=dialog.querySelector('select'),list=dialog.querySelector('section'),[prev,next]=dialog.querySelectorAll('footer button');
    let page=0;
    function render(){
      const matches=archive.filter(({properties:p})=>(!type.value||type.value===p.category)&&[p.name,p.date,p.description,labels[p.category]].join(' ').toLowerCase().includes(q.value.trim().toLowerCase()));
      list.replaceChildren();prev.disabled=!page;next.disabled=(page+1)*8>=matches.length;
      dialog.querySelector('p').textContent=matches.length+' records · Approximate locations';
      for(const f of matches.slice(page*8,page*8+8)){
        const b=document.createElement('button'),p=f.properties;
        b.append(categoryBadge(p.category,24),p.date+' · '+p.name);
        b.onclick=()=>{dialog.close();if(!enabled(f))$(p.category+'On').click();inspect(f,true);};list.append(b);
      }
    }
    prev.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};q.oninput=type.onchange=()=>{page=0;render();};
    render();dialog.showModal();q.focus();
  }
  document.addEventListener('browse-archive',browse);
  return {ids,camps,visible,inspect,has:p=>Object.hasOwn(labels,p.category),get camp(){return camp;}};
}
