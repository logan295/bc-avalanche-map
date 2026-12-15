/* Real layer-job state. Network time is indeterminate; draw counts are measurable. */
class LayerProgressRegistry{
 constructor(){this.jobs=new Map();}
 set(job){if(!job||typeof job.id!=='string'||!job.id)return;const prior=this.jobs.get(job.id)||{};const done=Number.isFinite(job.done)?Math.max(0,job.done):null,total=Number.isFinite(job.total)&&job.total>0?job.total:null;this.jobs.set(job.id,{...prior,...job,done,total,percent:done!==null&&total!==null?Math.min(100,Math.round(done/total*100)):null});}
 finish(id){this.jobs.delete(id);}
 snapshot(){return[...this.jobs.values()].map(j=>({...j}));}
 clearErrors(){for(const[id,job]of this.jobs)if(job.phase==='error')this.jobs.delete(id);}
}
const LayerLoadProgress=(()=>{
 const state=new LayerProgressRegistry();let panel,scheduled=false,dismissed=false;
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function render(){scheduled=false;if(typeof document==='undefined')return;
  const jobs=state.snapshot(),active=jobs.filter(j=>j.phase!=='error'),errors=jobs.filter(j=>j.phase==='error');document.dispatchEvent(new CustomEvent('layer-progress-updated',{detail:{active,errors}}));
  if(!active.length){if(panel)panel.hidden=true;dismissed=false;return;}if(dismissed)return;
  if(!panel){panel=document.createElement('aside');panel.id='layerLoadStatus';panel.className='layer-load-status';panel.setAttribute('role','status');panel.setAttribute('aria-live','polite');panel.setAttribute('aria-atomic','true');document.body.append(panel);}
  panel.hidden=false;const title=(active.every(j=>j.phase==='drawing')?'Drawing':'Loading')+' '+active.length+' layer'+(active.length===1?'':'s'),j=active[0];
  panel.innerHTML='<div class="layer-load-heading"><span class="layer-load-spinner" aria-hidden="true"></span><strong>'+escape(title)+'</strong><button type="button" aria-label="Hide loading progress">×</button></div><div class="layer-load-job"><div><span>'+escape(j.label||'Map layer')+'</span><span>'+escape(j.percent!==null?j.done+' / '+j.total:({fetching:'Fetching',preparing:'Preparing',drawing:'Drawing'})[j.phase]||'Loading')+'</span></div><div class="layer-load-track'+(j.percent===null?' indeterminate':'')+'"><i style="width:'+(j.percent??35)+'%"></i></div></div>';
  panel.querySelector('button')?.addEventListener('click',()=>{dismissed=true;panel.hidden=true;});
 }
 function schedule(){if(scheduled)return;scheduled=true;if(typeof requestAnimationFrame==='function')requestAnimationFrame(render);else render();}
 return{set(job){state.set(job);schedule();},finish(id){state.finish(id);schedule();},cancel(id){state.finish(id);schedule();},snapshot:()=>state.snapshot(),clearErrors(){state.clearErrors();schedule();}};
})();
if(typeof module!=='undefined')module.exports={LayerProgressRegistry,LayerLoadProgress};
