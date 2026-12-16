/* One map inspector. Selection and network results never open extra floating panels. */
class MapInspectorState {
  constructor(){this.active=null;this.hasDetail=false;this.locationKey=null;this.version=0;}
  selectLocation(coord){const key=coord.map(v=>v.toFixed(5)).join(',');if(key!==this.locationKey){this.locationKey=key;this.hasDetail=false;this.version++;if(this.active==='detail')this.active=null;}return key;}
  open(view){if(view==='detail'){this.hasDetail=true;this.version++;}if(view==='weather'&&!this.locationKey)return false;this.active=view;return true;}
  switchTo(view){if(view==='detail'&&!this.hasDetail||view==='weather'&&!this.locationKey)return false;this.active=view;return true;}
  close({keepContext=false}={}){this.active=null;if(!keepContext){this.hasDetail=false;this.version++;}}
}
if(typeof module!=='undefined')module.exports=MapInspectorState;
let MapUI;
function initMapInspector(){
  let opener=null,deferredWeather=null;const $=id=>document.getElementById(id),host=$('contextInspector'),state=new MapInspectorState(),body=$('inspectorBody');
  for(const id of ['detail','weatherWidget','lookPanel']){const el=$(id);el.removeAttribute('data-widget');el.setAttribute('role','tabpanel');body.append(el);}
  $('legend').removeAttribute('data-widget');$('lookPanel').append($('legend'));$('closeInspector').before($('weatherTheme'));const options=document.createElement('details');options.id='widgetOptions';const summary=document.createElement('summary');summary.textContent='Widgets';$('widgetMenu').hidden=false;options.append(summary,$('widgetMenu'));$('lookPanel').append(options);
  function render(){
    host.hidden=!state.active;host.dataset.view=state.active||'';document.body.dataset.inspectorOpen=String(!!state.active);
    $('detail').style.display=state.active==='detail'?'block':'none';$('weatherWidget').hidden=state.active!=='weather';$('lookPanel').hidden=state.active!=='tools';
    for(const [view,id]of [['detail','inspectorDetails'],['weather','inspectorWeather'],['tools','inspectorTools']]){const button=$(id);button.hidden=view==='detail'&&!state.hasDetail||view==='weather'&&!state.locationKey;button.setAttribute('aria-selected',String(state.active===view));button.tabIndex=state.active===view?0:-1;}
    $('lookAround').setAttribute('aria-expanded',String(state.active==='tools'));$('lookAround').classList.toggle('on',state.active==='tools');
    $('inspectorFooter').hidden=!(state.active==='detail'&&state.hasDetail&&$('inspectorFooter').childElementCount);
    $('weatherTheme').hidden=state.active!=='weather'||document.body.dataset.theme==='dark';host.classList.toggle('weather-dark',state.active==='weather'&&$('weatherWidget').classList.contains('weather-dark'));
    document.dispatchEvent(new CustomEvent('inspector-view-changed',{detail:state.active}));
  }
  function close({restoreFocus=false,keepSelection=false}={}){if($('detailBody').querySelector('.trail-card'))keepSelection=false;state.close({keepContext:keepSelection});render();if(!keepSelection)document.dispatchEvent(new Event('detail-closed'));if(restoreFocus){const target=opener?.isConnected&&opener.getClientRects().length?opener:$('lookAround');target.focus({preventScroll:true});}}
  function open(view){if(view==='detail'){document.dispatchEvent(new Event('place-context-change'));const links=$('detailBody').querySelector('.trail-card')?null:$('detailBody').querySelector('.detail-links');$('inspectorFooter').replaceChildren(...(links?[links]:[]));}if(!host.contains(document.activeElement))opener=document.activeElement;window.bcCloseActionMenu?.();document.dispatchEvent(new Event('ui-transients-close'));if(state.open(view)){render();body.scrollTop=0;if(matchMedia('(max-width:700px)').matches)document.dispatchEvent(new CustomEvent('workspace-collapse',{detail:true}));}return state.version;}
  function switchTo(view){if(view==='weather'&&deferredWeather){const start=deferredWeather;deferredWeather=null;start();return;}if(state.switchTo(view)){render();body.scrollTop=0;}}
  $('closeInspector').onclick=()=>close({restoreFocus:true,keepSelection:true});
  for(const [view,id]of [['detail','inspectorDetails'],['weather','inspectorWeather'],['tools','inspectorTools']])$(id).onclick=()=>switchTo(view);
  $('inspectorTabs').onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const tabs=[...$('inspectorTabs').querySelectorAll('button')].filter(b=>!b.hidden),i=tabs.indexOf(document.activeElement);e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;tabs[next].click();tabs[next].focus();};
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||document.querySelector('dialog[open]')||document.body.classList.contains('focus-mode'))return;
    const dismiss=()=>{e.preventDefault();e.stopImmediatePropagation();};
    if(document.querySelector('.linear-menu,.select-menu'))return;
    const search=$('peakResults'),suggestions=[...document.querySelectorAll('.endpoint-suggestions:not([hidden])')];
    if(search.style.display==='block'||suggestions.length){search.style.display='none';suggestions.forEach(el=>el.hidden=true);document.activeElement?.blur();dismiss();return;}
    if(!$('mapSelection').hidden){$('cancelSelection').click();dismiss();return;}
    if(state.active){close({restoreFocus:true});dismiss();return;}
    if(matchMedia('(max-width:700px)').matches){document.dispatchEvent(new CustomEvent('workspace-collapse',{detail:true}));dismiss();}
  },true);
  document.addEventListener('map-background-click',close);
  // Legacy close controls remain reachable to existing action handlers.
  $('closeDetail').addEventListener('click',close);$('closeWeather').addEventListener('click',close);
  addEventListener('resize',()=>{if(state.active&&matchMedia('(max-width:700px)').matches)document.dispatchEvent(new CustomEvent('workspace-collapse',{detail:true}));});
  new ResizeObserver(()=>{if(!state.active||matchMedia('(max-width:700px)').matches||!host.style.left&&!host.style.top)return;const r=host.getBoundingClientRect();host.style.left=Math.max(16,Math.min(innerWidth-r.width-16,r.left))+'px';host.style.top=Math.max(16,Math.min(innerHeight-r.height-16,r.top))+'px';}).observe(host);
  MapUI={state,open,switchTo,close,selectLocation:(coord,onWeather)=>{deferredWeather=onWeather;state.selectLocation(coord);if(!onWeather)render();},refresh:render,toggleTools:()=>{if(state.active==='tools')close({keepSelection:true});else open('tools');}};
  render();return MapUI;
}
