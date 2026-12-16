/* Shared inspector for local, federal and state lines. Only use mapped attributes. */
const TrailDetail=(()=>{
  const pretty=value=>String(value??'').trim().replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());
  function facts(p){
    const a=p.attributes||{},distance=Number(p.length_m),surface=p.surface||a.trail_surface||a.surface_type||a.surfacetype;
    const grade=p.difficulty||p.sac_scale||(p.mtb_scale===0||p.mtb_scale?'MTB '+p.mtb_scale:'');
    const stats=[['Section',distance>0?(distance<160?Math.round(distance*3.28084)+' ft':(distance/1609.344).toFixed(2)+' mi'):'Unknown']];
    if(grade||p.category==='piste')stats.push(['Difficulty',pretty(grade)||'Unrated']);
    if(surface)stats.push(['Surface',pretty(surface)]);
    if(p.piste_type)stats.push(['Type',pretty(p.piste_type)]);
    if(p.route_number)stats.push(['Route',p.route_number]);
    if(stats.length<3&&p.access)stats.push(['Access',pretty(p.access)]);
    if(stats.length<3&&p.highway)stats.push(['Type',pretty(p.highway)]);
    if(stats.length<3&&p.foot)stats.push(['Foot',pretty(p.foot)]);
    if(stats.length<2)stats.push(['Surface','Unknown']);
    return stats.slice(0,3);
  }
  function mount({feature,scene,coord,esc,loading=false}){
    const body=document.getElementById('detailBody'),p=feature.properties,role=markerRole(p);
    const title=p.name||MapMarkerRoles[role].label;
    const card=document.createElement('article');card.className='trail-card';
    card.style.setProperty('--trail-color',trailColor(p));
    const kind=p.category==='piste'?'Ski run':MapMarkerRoles[role].label;
    card.innerHTML=`<header><span class="trail-art">${categoryBadgeHTML(p,28)}</span><span>${esc(kind)}</span>
      <button class="trail-fit" type="button" aria-label="Fit section on map">Fit section</button></header>
      <h2 aria-live="polite">${esc(title)}</h2>
      <dl class="trail-stats">${facts(p).map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')}</dl>`;
    card.querySelector('.trail-fit').onclick=()=>scene.fitCoordinates(feature.geometry.type==='MultiLineString'?feature.geometry.coordinates.flat():feature.geometry.coordinates);
    if(loading){
      const note=document.createElement('p');note.className='trail-pending';note.role='status';note.textContent='Loading original trail record…';card.append(note);
    }else{
      const move=selector=>{const el=body.querySelector(selector);if(el)card.append(el);};
      move('.feature-action');move('.feature-actions-secondary');move('.forecast-link');
      const more=document.createElement('details');more.className='trail-more';
      more.innerHTML='<summary>Access &amp; source</summary>';
      const source=body.querySelector('.detail-section');
      if(source){
        if(source.querySelector('dl'))source.className='trail-attributes';
        else{source.querySelector('summary')?.remove();source.replaceWith(...source.childNodes);}
      }
      const fields=[['Surface',p.surface],['On foot',p.foot],['Bicycle',p.bicycle],['Motor vehicle',p.motor_vehicle||p.motorcar],['One way',p.oneway||p.piste_oneway],['Seasonal',p.seasonal],['Manager',p.manager],['Trail visibility',p.trail_visibility],['Winter uses',p.winter_uses?.join?.(', ')]];
      const mapped=fields.filter(([,value])=>value);
      if(mapped.length)more.insertAdjacentHTML('beforeend','<dl class="trail-tags">'+mapped.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(pretty(v))+'</dd></div>').join('')+'</dl>');
      for(const el of [...body.children])if(!el.matches('.pill-label,h2,.feature-distance'))more.append(el);
      if(p.dataset==='cpw'&&p.attributes){
        const attributes=document.createElement('details');
        attributes.innerHTML='<summary>All source attributes</summary><dl>'+Object.entries(p.attributes)
          .filter(([,v])=>v!=null&&String(v).trim()).map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>';
        more.append(attributes);
      }
      card.append(more);
      if(!/^(unnamed|mapped|selected|map location|google maps place|trailhead$|ski area$|ski lift$|climbing area$)/i.test(title)){
        const report=document.createElement('details');report.className='trail-more';
        report.innerHTML='<summary>Photos &amp; place report</summary><div></div>';
        report.ontoggle=()=>{
          if(!report.open||!report.isConnected||report.lastElementChild.id)return;
          const host=report.lastElementChild;host.id='placeReportMount';
          PlaceReports.mount({name:title,coord,kind,host});
        };
        card.append(report);
      }
    }
    body.replaceChildren(card);
    MapUI.selectLocation(coord,()=>scene?.onLocation?.(coord,title,true));
    scene?.setSelectedFeature(feature);
    MapUI.open('detail');
    return card;
  }
  return {facts,mount};
})();
if(typeof module!=='undefined')module.exports=TrailDetail;
