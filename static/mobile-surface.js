/* Mobile navigation replaces the active card. It never piles widgets over widgets. */
class MobileSurfaceState{
 constructor(){this.active='none';}
 select(name){if(!['none','workspace','inspector','search','key'].includes(name))return this.active;this.active=name;return name;}
}
if(typeof module!=='undefined')module.exports={MobileSurfaceState};
if(typeof document!=='undefined')(()=>{
 const state=new MobileSurfaceState(),$=id=>document.getElementById(id),mobile=()=>matchMedia('(max-width:700px)').matches;let changing=false;
 function select(name){if(!mobile()){document.body.removeAttribute('data-mobile-surface');return;}if(changing)return;changing=true;
  state.select(name);document.body.dataset.mobileSurface=name;
  if(name!=='key'&&$('mapKeyWidget'))$('mapKeyWidget').hidden=true;
  if(name!=='search'){$('peakResults').style.display='none';if(document.activeElement===$('peakSearchInput'))$('peakSearchInput').blur();}
  if(name!=='inspector'&&typeof MapUI!=='undefined'&&MapUI?.state.active)MapUI.close({keepSelection:true});
  if(name!=='workspace')document.dispatchEvent(new CustomEvent('workspace-collapse',{detail:true}));
  changing=false;window.CompactViews?.refresh();
 }
 function init(){
  if(!$('workspace'))return;
  document.addEventListener('workspace-view-changed',()=>select('workspace'));
  $('appRail').addEventListener('click',event=>{const button=event.target.closest('button');if(mobile()&&state.active==='workspace'&&button?.matches('#layersTab,#destinationsTab,#planTab,#savedTab,#exploreTab')&&button.getAttribute('aria-pressed')==='true'){event.preventDefault();event.stopImmediatePropagation();select('none');}},true);
  document.addEventListener('inspector-view-changed',({detail})=>{if(detail)select('inspector');else if(state.active==='inspector')select('none');});
  $('peakSearchInput').addEventListener('focus',()=>select('search'));
  new MutationObserver(()=>{if(changing||!mobile())return;const visible=$('peakResults').style.display==='block';if(visible&&document.activeElement===$('peakSearchInput'))select('search');else if(!visible&&state.active==='search'&&document.activeElement!==$('peakSearchInput'))select('none');}).observe($('peakResults'),{attributes:true,attributeFilter:['style']});
  const key=$('mapKeyWidget');if(key)new MutationObserver(()=>{if(changing)return;if(!key.hidden)select('key');else if(state.active==='key')select('none');}).observe(key,{attributes:true,attributeFilter:['hidden']});
  $('sheetHandle').addEventListener('click',()=>select($('workspace').classList.contains('sheet-collapsed')?'none':'workspace'));
  $('workspaceToggle').addEventListener('click',()=>{if(state.active==='workspace')select('none');});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&state.active==='search')select('none');});
  document.addEventListener('pointerdown',event=>{if(state.active==='search'&&!$('appHeader').contains(event.target)&&!event.target.closest('.linear-menu'))select('none');},true);
  window.addEventListener('resize',()=>{if(mobile())select(MapUI?.state.active?'inspector':$('workspace').classList.contains('sheet-collapsed')?'none':'workspace');else{
   document.body.removeAttribute('data-mobile-surface');
   if($('workspace').classList.contains('sheet-collapsed'))document.dispatchEvent(new CustomEvent('workspace-collapse',{detail:false}));
  }});
  select(MapUI?.state.active?'inspector':$('workspace').classList.contains('sheet-collapsed')?'none':'workspace');
 }
 window.MobileSurface={select,state};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
