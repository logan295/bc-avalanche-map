/* Local, movable presentation widgets. Geographic data and camera state are independent. */
function initPortableWidgets(){
 const $=id=>document.getElementById(id),mobile=()=>matchMedia('(max-width:700px)').matches;
 function focusMode(on){document.body.classList.toggle('focus-mode',on);$('focusMode').setAttribute('aria-pressed',String(on));}
 $('focusMode').onclick=()=>focusMode(true);$('restoreUI').onclick=()=>focusMode(false);
 document.addEventListener('keydown',e=>{if(/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)||e.metaKey||e.ctrlKey)return;if(e.key.toLowerCase()==='f'){e.preventDefault();focusMode(!document.body.classList.contains('focus-mode'));}if(e.key==='Escape')focusMode(false);});
 $('widgetSettings').onclick=()=>{MapUI.open('tools');$('widgetOptions').open=true;requestAnimationFrame(()=>$('widgetOptions').scrollIntoView({block:'nearest'}));};
 for(const [control,widget]of [['showSearchWidget','appHeader'],['showPanelWidget','workspace'],['showControlsWidget','mapTools']])$(control).onchange=()=>{$(widget).hidden=!$(control).checked;};
 $('hideProfile').onclick=()=>$('routeDock').hidden=true;
 for(const widget of document.querySelectorAll('[data-widget]')){
  const key='bc-widget-v2-'+widget.dataset.widget;widget.addEventListener('pointerdown',()=>{for(const other of document.querySelectorAll('[data-widget]'))if(other!==widget)other.style.removeProperty('z-index');widget.style.zIndex='70';});
  try{const pos=JSON.parse(localStorage.getItem(key));if(pos&&!mobile()&&pos.width===innerWidth){widget.style.left=Math.max(0,Math.min(innerWidth-widget.offsetWidth,pos.x))+'px';widget.style.top=Math.max(16,Math.min(innerHeight-Math.min(widget.offsetHeight||70,innerHeight-32)-16,pos.y))+'px';widget.style.right='auto';widget.style.bottom='auto';}}catch(_){}
  for(const handle of widget.querySelectorAll('[data-drag-handle]'))handle.addEventListener('pointerdown',e=>{
    if(mobile()||e.button!==0||e.target.closest('button,a,input,textarea,select,label,summary,[role=button],[contenteditable=true]'))return;e.preventDefault();const rect=widget.getBoundingClientRect(),startX=e.clientX,startY=e.clientY;handle.setPointerCapture(e.pointerId);widget.classList.add('widget-dragging');
    const move=event=>{widget.style.left=Math.max(16,Math.min(innerWidth-rect.width-16,rect.left+event.clientX-startX))+'px';widget.style.top=Math.max(16,Math.min(innerHeight-Math.min(rect.height,innerHeight-32)-16,rect.top+event.clientY-startY))+'px';widget.style.right='auto';widget.style.bottom='auto';if(widget.id==='workspace')widget.style.height=rect.height+'px';};
    const stop=()=>{widget.classList.remove('widget-dragging');handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',stop);handle.removeEventListener('pointercancel',stop);const before=widget.getBoundingClientRect(),snap=v=>Math.round(v/8)*8;widget.style.left=Math.max(16,Math.min(innerWidth-before.width-16,snap(before.left)))+'px';widget.style.top=Math.max(16,Math.min(innerHeight-before.height-16,snap(before.top)))+'px';const r=widget.getBoundingClientRect();try{localStorage.setItem(key,JSON.stringify({x:r.left,y:r.top,width:innerWidth}));}catch(_){}};
    handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',stop,{once:true});handle.addEventListener('pointercancel',stop,{once:true});
  });
 }
 let layoutWidth=innerWidth;addEventListener('resize',()=>{if(innerWidth===layoutWidth)return;layoutWidth=innerWidth;for(const widget of document.querySelectorAll('[data-widget]'))for(const property of ['left','top','right','bottom','height'])widget.style.removeProperty(property);});
 $('resetWidgetLayout').onclick=()=>{for(const widget of document.querySelectorAll('[data-widget]')){widget.style.removeProperty('left');widget.style.removeProperty('top');widget.style.removeProperty('right');widget.style.removeProperty('bottom');widget.style.removeProperty('height');try{localStorage.removeItem('bc-widget-v2-'+widget.dataset.widget);}catch(_){}}$('widgetOptions').open=false;};

 for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('click',e=>{const r=dialog.getBoundingClientRect();if(e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialog.close();});
 hydrateIcons();
}
function initEarthNavigation(getScene){
 const $=id=>document.getElementById(id),container=$('googleMap'),preferences=initNavigationPreferences();let drag=null;
 container.addEventListener('pointerdown',e=>{if(!(e.shiftKey&&e.button===0||e.button===1))return;const scene=getScene();if(!scene)return;e.preventDefault();e.stopImmediatePropagation();drag={x:e.clientX,y:e.clientY,heading:scene.element.heading,tilt:scene.element.tilt,id:e.pointerId};container.setPointerCapture(e.pointerId);},true);
 container.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;e.preventDefault();e.stopImmediatePropagation();const scene=getScene();const [heading,tilt]=preferences.orbitDelta(e.clientX-drag.x,e.clientY-drag.y);scene.element.heading=drag.heading+heading;scene.element.tilt=Math.max(0,Math.min(85,drag.tilt+tilt));},true);
 const stop=e=>{if(drag&&drag.id===e.pointerId){e.preventDefault();e.stopImmediatePropagation();drag=null;}};container.addEventListener('pointerup',stop,true);container.addEventListener('pointercancel',stop,true);
 container.addEventListener('wheel',e=>{const scene=getScene(),v=preferences.value;if(!scene||!e.shiftKey&&v.scrollSpeed===1&&!v.invertZoom)return;e.preventDefault();e.stopImmediatePropagation();if(e.shiftKey)scene.orbit(0,e.deltaY*.06*v.scrollSpeed*(v.invertVertical?-1:1));else scene.zoom(preferences.wheelFactor(e.deltaY,e.deltaMode,e.ctrlKey,innerHeight));},{passive:false,capture:true});
 container.addEventListener('keydown',e=>{const scene=getScene();if(!scene)return;const keys={ArrowLeft:[8,0],ArrowRight:[-8,0],ArrowUp:[0,-5],ArrowDown:[0,5]};if(e.shiftKey&&keys[e.key]){e.preventDefault();e.stopImmediatePropagation();scene.orbit(...keys[e.key]);}if(e.key.toLowerCase()==='n')scene.resetNorth();if(e.key.toLowerCase()==='u')scene.element.tilt=0;if(e.key.toLowerCase()==='r'){scene.resetNorth();scene.element.tilt=0;}},true);
 const open=()=>MapUI.toggleTools();$('lookAround').onclick=open;$('navigationHelp').onclick=()=>{MapUI.open('tools');$('controlPreferences').open=true;requestAnimationFrame(()=>$('controlPreferences').scrollIntoView({block:'nearest'}));};$('closeLook').onclick=()=>MapUI.close();$('toolsZoomIn').onclick=()=>$('zoomIn').click();$('toolsZoomOut').onclick=()=>$('zoomOut').click();
 for(const [id,h,t]of [['orbitLeft',-15,0],['orbitRight',15,0],['tiltUp',0,10],['tiltDown',0,-10]])$(id).onclick=()=>getScene()?.orbit(h,t);
 $('tiltRange').oninput=()=>{const scene=getScene();if(scene)scene.element.tilt=+$('tiltRange').value;};
}
