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
  function init({getScene,notify}){
    const toggle=document.getElementById('swellOn');
    let controller,timer,cache,expires=0,owner;
    function clear(){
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
          owner.swellArrows.push({el,coord:cell.coord,label,color});
        }
        document.dispatchEvent(new Event('swell-change'));
      }catch(err){
        if(job===controller&&!job.signal.aborted){
          clear();notify('Oregon swell unavailable. Retrying in one minute.');timer=setTimeout(refresh,60000);
        }
      }
    }
    toggle.addEventListener('change',refresh);
    document.addEventListener('visibilitychange',refresh);
    document.addEventListener('renderer-changed',refresh);
    document.addEventListener('show-swell',()=>{
      if(!toggle.checked)toggle.click();
      window.MobileSurface?.select('none');getScene()?.fitCoordinates([[-125.5,42],[-123.9,46.3]]);
    });
    if(toggle.checked)refresh();
  }
  return {vector,init};
})();
if(typeof module!=='undefined')module.exports=SwellMap;
