/* Each vector is centered on an offshore forecast cell, in geographic coordinates.
   Compass bearings describe the source. Arrowheads point in the travel direction. */
const SwellMap=(()=>{
  function vector({coord:[lng,lat],bearing,height}){
    const a=bearing*Math.PI/180;
    const point=(along,across)=>[
      lng+(along*Math.sin(a)+across*Math.cos(a))/(111.32*Math.cos(lat*Math.PI/180)),
      lat+(along*Math.cos(a)-across*Math.sin(a))/111.32
    ];
    const band=height<1?0:height<2?1:2;
    return {path:[point(10,0),point(-10,0),point(-3,5),point(-10,0),point(-3,-5)],
      color:['#64ffe0','#44caff','#df94ff'][band],label:['Under 1 m','1 to <2 m','2 m and up'][band]};
  }
  // The pulse travels from the upwave end to the arrowhead. Its speed is illustrative.
  function pulse(path,phase){
    const [a,b]=path;
    return [phase*.74,phase*.74+.26].map(t=>({lng:a[0]+(b[0]-a[0])*t,lat:a[1]+(b[1]-a[1])*t}));
  }
  const views={
    washington:[[-125.85,46.2],[-124,48.55]],oregon:[[-125.55,42],[-123.9,46.3]],
    california:[[-125.35,32.5],[-117.15,42]],coast:[[-125.85,32.5],[-117.15,48.55]]
  };
  function init({getScene,notify}){
    const toggle=document.getElementById('swellOn');
    let controller,timer,cache,expires=0,owner;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    let animation;
    function animate(){
      clearTimeout(animation);
      if(!owner?.swellArrows?.length||document.hidden||!toggle.checked)return;
      if(reduced.matches){
        for(const item of owner.swellArrows){item.pulse?.remove();item.pulse=null;}
        return;
      }
      if(performance.now()-owner.lastCameraEvent<180){
        animation=setTimeout(animate,220);return;
      }
      const {w,e,s,n}=owner.viewportBounds(),time=performance.now()/1800;
      let count=0;
      const visible=owner.swellArrows.filter(({coord:[x,y]})=>x>=w&&x<=e&&y>=s&&y<=n);
      // Thin the overlay evenly across the view instead of starving southern cells.
      const step=Math.max(1,Math.ceil(visible.length/24));
      const moving=new Set(visible.filter((_,i)=>i%step===0));
      for(const item of owner.swellArrows){
        if(!moving.has(item)){
          item.pulse?.remove();item.pulse=null;continue;
        }
        count++;
        const path=pulse(item.path,(time+Math.abs(item.coord[1]))%1);
        if(item.pulse)item.pulse.path=path;
        else{
          item.pulse=new owner.lib.Polyline3DElement({path,altitudeMode:'CLAMP_TO_GROUND',
            strokeColor:'#ffffff',strokeWidth:3,zIndex:13});
          item.pulse.dataset.swellPulse='true';
          owner.element.append(item.pulse);
        }
      }
      animation=setTimeout(()=>requestAnimationFrame(animate),count?90:550);
    }
    reduced.addEventListener('change',animate);
    function clear(){
      clearTimeout(animation);
      for(const item of owner?.swellArrows||[])item.pulse?.remove();
      for(const item of owner?.swellArrows||[])item.el.remove();
      if(owner)owner.swellArrows=[];
      document.dispatchEvent(new Event('swell-change'));
    }
    async function refresh(){
      clearTimeout(timer);controller?.abort();clear();
      if(!toggle.checked||document.hidden)return;
      const job=controller=new AbortController();
      try{
        if(Date.now()>=expires){
          const response=await fetch('/api/swell',{signal:job.signal});
          if(!response.ok)throw new Error();
          const data=await response.json();
          if(job!==controller||job.signal.aborted)return;
          cache=data.cells;expires=Date.now()+900000;
        }
        if(job!==controller||!toggle.checked)return;
        timer=setTimeout(refresh,Math.max(1000,expires-Date.now()));
        owner=getScene();
        if(!owner?.lib)return;
        owner.swellArrows=[];
        for(const cell of cache){
          const {path,color,label}=vector(cell);
          const el=new owner.lib.Polyline3DInteractiveElement({
            path:path.map(([lng,lat])=>({lng,lat})),altitudeMode:'CLAMP_TO_GROUND',
            strokeColor:color,outerColor:'#04182c',outerWidth:.35,strokeWidth:6,zIndex:12});
          el.dataset.swell='true';
          el.addEventListener('gmp-click',e=>{
            e.stopPropagation();e.preventDefault();
            const stamp=new Date(cell.time*1000).toLocaleString(undefined,{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'});
            notify('Swell from '+SurfForecast.direction(cell.bearing)+' · '+SurfForecast.quantity(cell.height,'height')+' at '+SurfForecast.quantity(cell.period,'period')+' · '+stamp+' PT · Open-Meteo');
          });
          owner.element.append(el);
          owner.swellArrows.push({el,path,coord:cell.coord,label,color});
        }
        animate();document.dispatchEvent(new Event('swell-change'));
      }catch(err){
        if(job===controller&&!job.signal.aborted){
          clear();notify('West Coast swell unavailable. Retrying in one minute.');timer=setTimeout(refresh,60000);
        }
      }
    }
    toggle.addEventListener('change',refresh);
    document.addEventListener('visibilitychange',refresh);
    document.addEventListener('renderer-changed',refresh);
    document.addEventListener('show-swell',event=>{
      if(!toggle.checked)toggle.click();
      window.MobileSurface?.select('none');
      const coord=event.detail?.coord;
      const bounds=coord?[[coord[0]-1.45,coord[1]-.85],[coord[0]+.2,coord[1]+.85]]:views[event.detail]||views.coast;
      requestAnimationFrame(()=>getScene()?.fitCoordinates(bounds));
    });
    if(toggle.checked)refresh();
  }
  return {vector,pulse,init};
})();
if(typeof module!=='undefined')module.exports=SwellMap;
