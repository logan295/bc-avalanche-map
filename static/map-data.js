/* Data and camera state for the Google renderer. No second map or WebGL context. */
class MapBounds {
  constructor(points=[]){this.w=180;this.e=-180;this.s=90;this.n=-90;for(const p of points)this.extend(p);}
  extend(p){const lng=p.lng??p[0],lat=p.lat??p[1];this.w=Math.min(this.w,lng);this.e=Math.max(this.e,lng);this.s=Math.min(this.s,lat);this.n=Math.max(this.n,lat);return this;}
  getWest(){return this.w;}getEast(){return this.e;}getSouth(){return this.s;}getNorth(){return this.n;}
  getCenter(){return {lng:(this.w+this.e)/2,lat:(this.s+this.n)/2};}
  toArray(){return [[this.w,this.s],[this.e,this.n]];}
}
class MapDataStore {
  constructor({center,zoom,sources,layers}){
    this.center={lng:center[0],lat:center[1]};this.zoom=zoom;this.pitch=0;this.bearing=0;
    this.sources=new Map();this.layers=new Map();this.events=new Map();
    for(const [id,source]of Object.entries(sources))this.addSource(id,source);
    for(const layer of layers)this.addLayer(layer);
    queueMicrotask(()=>{this.loaded=true;this.emit('style.load');this.emit('load');});
  }
  on(type,layerOrFn,fn){if(typeof layerOrFn==='function'){if(!this.events.has(type))this.events.set(type,[]);this.events.get(type).push(layerOrFn);}return this;}
  once(type,fn){const wrapped=e=>{this.events.set(type,this.events.get(type).filter(x=>x!==wrapped));fn(e);};return this.on(type,wrapped);}
  emit(type,event={}){for(const fn of [...(this.events.get(type)||[])])fn(event);}
  addSource(id,source){const stored={...source};stored.setData=data=>{stored.data=data;this.emit('sourcechange',{id,data});};this.sources.set(id,stored);return this;}
  getSource(id){return this.sources.get(id);}removeSource(id){this.sources.delete(id);}
  addLayer(layer){this.layers.set(layer.id,structuredClone(layer));return this;}
  getLayer(id){return this.layers.get(id);}removeLayer(id){this.layers.delete(id);}
  setLayoutProperty(id,key,value){const layer=this.getLayer(id);if(layer){(layer.layout||={})[key]=value;this.emit('layerchange',{id,key,value});}}
  getLayoutProperty(id,key){return this.getLayer(id)?.layout?.[key];}
  setPaintProperty(id,key,value){const layer=this.getLayer(id);if(layer){(layer.paint||={})[key]=value;this.emit('layerchange',{id,key,value});}}
  getCenter(){return {...this.center,toArray:()=>[this.center.lng,this.center.lat]};}
  getZoom(){return this.zoom;}getBearing(){return this.bearing;}getPitch(){return this.pitch;}
  getBounds(){return this.scene?.viewportBounds()||new MapBounds([[BCRegions.current.bounds[0],BCRegions.current.bounds[1]],[BCRegions.current.bounds[2],BCRegions.current.bounds[3]]]);}
  getCanvas(){return document.getElementById('googleMap');}
  attachScene(scene){this.scene=scene;}
  takePendingCamera(){const pending=this.pendingCamera;this.pendingCamera=null;return pending;}
  syncCamera(){if(!this.scene?.center)return;this.center={lng:this.scene.center.lng,lat:this.scene.center.lat};this.zoom=this.scene.viewZoom;this.bearing=this.scene.element.heading;this.pitch=this.scene.element.tilt;this.emit('moveend');this.emit('rotate');}
  jumpTo(options){if(options.center)this.center={lng:options.center.lng??options.center[0],lat:options.center.lat??options.center[1]};if(Number.isFinite(options.zoom))this.zoom=options.zoom;if(Number.isFinite(options.bearing))this.bearing=options.bearing;if(Number.isFinite(options.pitch))this.pitch=options.pitch;if(this.scene){this.scene.lookAt(this.center.lng,this.center.lat,this.scene.rangeForZoom(this.zoom));if(Number.isFinite(options.bearing))this.scene.element.heading=options.bearing;if(Number.isFinite(options.pitch))this.scene.element.tilt=options.pitch;}else this.pendingCamera={center:{...this.center},zoom:this.zoom,bearing:options.bearing,pitch:options.pitch};return this;}
  flyTo(options){return this.jumpTo(options);}easeTo(options){return this.jumpTo(options);}
  fitBounds(bounds){const points=bounds instanceof MapBounds?bounds.toArray():bounds;if(this.scene)this.scene.fitCoordinates(points);else{const b=new MapBounds(points);this.center=b.getCenter();this.pendingCamera={bounds:b.toArray()};}return this;}
  resize(){}addImage(){}
}
