/* Local input preferences. Native Google gestures remain the default. */
class MapNavigationSettings {
 static defaults={scrollSpeed:1,orbitSpeed:1,invertZoom:false,invertHorizontal:false,invertVertical:false};
 constructor(storage){this.storage=storage;let saved={};try{saved=JSON.parse(storage?.getItem('bc-navigation-v1')||'{}');}catch(_){}this.value=this.clean(saved);}
 clean(value={}){const d=MapNavigationSettings.defaults,out={...d};for(const [key,min,max]of [['scrollSpeed',.25,3],['orbitSpeed',.25,3]])if(Number.isFinite(value?.[key]))out[key]=Math.max(min,Math.min(max,value[key]));for(const key of ['invertZoom','invertHorizontal','invertVertical'])if(typeof value?.[key]==='boolean')out[key]=value[key];return out;}
 update(patch){this.value=this.clean({...this.value,...patch});try{this.storage?.setItem('bc-navigation-v1',JSON.stringify(this.value));}catch(_){}return this.value;}
 reset(){return this.update(MapNavigationSettings.defaults);}
 orbitDelta(dx,dy){const v=this.value;return[-dx*.25*v.orbitSpeed*(v.invertHorizontal?-1:1),dy*.18*v.orbitSpeed*(v.invertVertical?-1:1)];}
 wheelFactor(delta,mode=0,pinch=false,height=800){const pixels=delta*(mode===1?16:mode===2?height:1),v=this.value;return Math.exp(Math.max(-1,Math.min(1,pixels*(pinch?.012:.0015)*v.scrollSpeed*(v.invertZoom?-1:1))));}
}
if(typeof module!=='undefined')module.exports=MapNavigationSettings;
function initNavigationPreferences(){
 const settings=new MapNavigationSettings(localStorage),$=id=>document.getElementById(id);
 function render(){for(const key of ['scrollSpeed','orbitSpeed']){$(key).value=settings.value[key];$(key+'Value').textContent=settings.value[key].toFixed(2).replace(/0$/,'')+'×';}for(const key of ['invertZoom','invertHorizontal','invertVertical'])$(key).checked=settings.value[key];}
 for(const key of ['scrollSpeed','orbitSpeed'])$(key).oninput=()=>{settings.update({[key]:+$(key).value});render();};
 for(const key of ['invertZoom','invertHorizontal','invertVertical'])$(key).onchange=()=>{settings.update({[key]:$(key).checked});render();};
 $('resetNavigation').onclick=()=>{settings.reset();render();};render();return settings;
}
