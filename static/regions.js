/* One continuous map. Region is context for planning, never a data visibility switch. */
const BCRegions=(()=>{
  const regions={
    colorado:{id:'colorado',name:'Colorado',state:'CO',bounds:[-109.2,36.8,-101.8,41.2],center:[-106.2,39.2],zoom:7,range:450000,directory:'/data/destinations.geojson',starter:'/data/breckenridge.geojson',starterName:'Breckenridge',peaks:'/peaks.json',featured:['Breckenridge','Copper Mountain','Vail Pass','Berthoud Pass'],example:'Find a 4-mile hike near Minturn'},
    oregon:{id:'oregon',name:'Oregon',state:'OR',bounds:[-124.7,41.9,-116.4,46.3],center:[-121.4,44.1],zoom:7,range:500000,directory:'/data/oregon/destinations.geojson',starter:'/data/oregon/recreation.geojson',starterName:'Oregon',peaks:'/data/oregon/peaks.geojson',featured:['Mt. Bachelor','Mt. Hood Meadows','Timberline','Hoodoo'],example:'Find a 4-mile hike near Bend'}
  };
  let selected='colorado';
  try{
    const override=new URLSearchParams(location.search).get('region'),id=override||localStorage.getItem('bc-region');
    if(regions[id])selected=id;
    if(!override){
      const c=JSON.parse(localStorage.getItem('bc-google-camera'))?.center;
      for(const r of Object.values(regions))if(c&&c.lng>=r.bounds[0]&&c.lng<=r.bounds[2]&&c.lat>=r.bounds[1]&&c.lat<=r.bounds[3])selected=r.id;
    }
  }catch(_){}
  const all=Object.values(regions),requests=new Map(),forecasts=new Map();
  const contains=(r,lng,lat)=>lng>=r.bounds[0]&&lng<=r.bounds[2]&&lat>=r.bounds[1]&&lat<=r.bounds[3];
  const at=(lng,lat)=>all.find(r=>contains(r,lng,lat));
  let pendingConfig;
  return{regions,all,
    // Share simultaneous boot requests. Manual retries and later AI checks stay fresh.
    config(){
      return pendingConfig??=fetch('/api/config',{priority:'high'}).then(response=>{
        if(!response.ok)throw Error('Server configuration unavailable.');
        return response.json();
      }).finally(()=>{pendingConfig=null;});
    },get current(){return regions[selected];},at,
    forCoordinate(coord){return at(...coord)||regions[selected];},
    contains(lng,lat){return all.some(r=>contains(r,lng,lat));},
    // Unsupported gaps don't silently change planning context.
    use(lng,lat){const r=at(lng,lat);if(r)selected=r.id;return regions[selected];},
    select(id){if(regions[id])selected=id;},
    clip(box,id){const r=regions[id]||at((box[0]+box[2])/2,(box[1]+box[3])/2)||all.find(r=>box[0]<r.bounds[2]&&box[2]>r.bounds[0]&&box[1]<r.bounds[3]&&box[3]>r.bounds[1])||regions[selected];return box.map((v,i)=>i<2?Math.max(r.bounds[i],v):Math.min(r.bounds[i],v));},
    async read(url,priority='auto'){if(!requests.has(url))requests.set(url,fetch(url,{priority}).then(r=>{if(!r.ok)throw Error('Source unavailable');return r.json();}).catch(error=>{requests.delete(url);throw error;}));return requests.get(url);},
    async forecast(day,onData){
      const states=new Map(all.flatMap(r=>{const fc=forecasts.get(r.id+'/'+(day||'live'));return fc?[[r.id,fc]]:[];})),publish=()=>{
        const feeds=[...states.values()],features=feeds.flatMap(fc=>fc.features||[]),warnings=feeds.flatMap(fc=>fc.warnings||[]);
        const fc={type:'FeatureCollection',features,day:day||feeds.map(f=>f.day).filter(Boolean).sort().at(-1)||new Date().toISOString().slice(0,10),
          fetched_at:null,
          stale:feeds.some(f=>f.stale),demo:feeds.some(f=>f.demo),warnings,
          regions:Object.fromEntries(states)};
        // Compact version metadata, never a second serialized copy of the source geometry.
        fc.fetched_at=all.map(r=>{const f=states.get(r.id);return [r.id,f?.day,f?.fetched_at,f?.stale,f?.demo,f?.warnings?.join(' ')].join('/');}).join('|');
        onData(fc);
      };
      await Promise.all(all.map(async r=>{
        try{const response=await fetch('/api/forecast?'+new URLSearchParams({region:r.id,...(day?{date:day}:{})}));if(!response.ok)throw Error('Forecast unavailable');const data=await response.json();if(data.error)throw Error(data.error);
          const fc={...data,features:(data.features||[]).map(f=>({...f,properties:{...f.properties,region:r.id,forecast_day:data.day,forecast_stale:!!data.stale,forecast_demo:!!data.demo}}))};
          forecasts.set(r.id+'/'+(day||'live'),fc);states.set(r.id,fc);
        }catch(_){const old=forecasts.get(r.id+'/'+(day||'live'));states.set(r.id,{...(old||{}),features:(old?.features||[]).map(f=>({...f,properties:{...f.properties,forecast_stale:true}})),stale:true,warnings:[r.name+' forecast unavailable.'+(old?' Showing its previous dated forecast.':' Coverage remains unknown.')]});}
        publish();
      }));
    },
    async collection(field,onData=()=>{}){
      let latest;const loaded=new Map(),publish=()=>{const features=new Map();for(const r of all)for(const f of loaded.get(r.id)?.features||[])features.set(f.properties?.id||JSON.stringify(f.geometry),{...f,properties:{...f.properties,region:r.id}});const fc={type:'FeatureCollection',features:[...features.values()]};latest=fc;onData(fc);return fc;};
      const home=selected;
      const stagger=field==='starter'&&globalThis.matchMedia?.('(max-width:700px)').matches;
      // Keep both catalogs searchable. A stalled local download must not block the other state.
      const first=stagger?this.read(regions[home][field],'high'):null;
      const results=await Promise.allSettled(all.map(async r=>{
        if(first&&r.id!==home){
          let timer;
          await Promise.race([first.catch(()=>{}),new Promise(resolve=>{timer=setTimeout(resolve,1800);})]);
          clearTimeout(timer);
        }
        const data=first&&r.id===home?await first:await this.read(r[field],r.id===home?'auto':'low');
        loaded.set(r.id,data);publish();
      }));
      if(!loaded.size)throw Error('Map source unavailable');const fc=latest;fc.warnings=results.flatMap((r,i)=>r.status==='rejected'?[all[i].name+' source unavailable.']:[]);return fc;
    }
  };
})();
