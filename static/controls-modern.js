/* Perspective presets use the existing camera and navigation controls. */
(()=>{
 const $=id=>document.getElementById(id);
 function setTilt(value){const slider=$('tiltRange');slider.value=String(value);slider.dispatchEvent(new Event('input',{bubbles:true}));sync();}
 function sync(){const flat=+$('tiltRange').value<10;$('viewFlat').setAttribute('aria-pressed',String(flat));$('viewTerrain').setAttribute('aria-pressed',String(!flat));}
 $('viewFlat').onclick=()=>setTilt(0);$('viewTerrain').onclick=()=>setTilt(55);$('controlNorth').onclick=()=>$('compass').click();
 $('tiltRange').addEventListener('input',sync);$('lookAround').addEventListener('click',sync);document.addEventListener('inspector-opened',sync);new MutationObserver(sync).observe($('tiltValue'),{childList:true,characterData:true,subtree:true});sync();
})();
