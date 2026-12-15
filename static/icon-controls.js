/* One touch hides badges while keeping all geographic line/fill layers. */
(()=>{const input=document.getElementById('iconsOn'),button=document.getElementById('toggleMapIcons');if(!input||!button)return;
 try{input.checked=localStorage.getItem('bc-icons-on')!=='off';}catch(_){}
 function sync(){button.setAttribute('aria-pressed',String(input.checked));button.setAttribute('aria-label',input.checked?'Hide map icons':'Show map icons');button.title=input.checked?'Hide map icons · trail lines stay visible':'Show map icons';try{localStorage.setItem('bc-icons-on',input.checked?'on':'off');}catch(_){}}
 button.onclick=()=>{input.checked=!input.checked;input.dispatchEvent(new Event('change',{bubbles:true}));};input.addEventListener('change',sync);sync();if(typeof hydrateIcons==='function')hydrateIcons(button.parentNode);
})();
