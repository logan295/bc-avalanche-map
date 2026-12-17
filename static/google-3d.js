/* Google Satellite 3D is the sole map renderer. */
function sceneLayerProgress(method,...args){if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress[method](...args);}
class GoogleTerrainScene {
  constructor(container,{onFeature,onError,onReady,onCameraChange}){Object.assign(this,{container,onFeature,onError,onReady,onCameraChange,opacity:.15,polygons:[],navigation:0});}
  async start(key,center,zoom,initial={}){
    window.gm_authFailure=()=>this.onError('Google rejected this key. Enable Maps JavaScript API in its Cloud project and check billing and website/API restrictions. Refresh this page after changing Cloud settings.');
    if(!this.lib){
      await GoogleTerrainScene.load(key);
      [this.lib,this.markerLib]=await Promise.all([google.maps.importLibrary('maps3d'),google.maps.importLibrary('marker')]);
      this.element=new this.lib.Map3DElement({center:{lat:center.lat,lng:center.lng,altitude:2500},range:this.rangeForZoom(zoom),tilt:45,heading:0,mode:'HYBRID',...initial,defaultUIHidden:true,gestureHandling:'GREEDY'});
      this.element.addEventListener('gmp-error',()=>this.onError('Google 3D could not load. Check the browser key, website restrictions, API enablement and billing in Google Cloud.'));
      this.element.addEventListener('gmp-steadychange',e=>{if(e.isSteady){this.alignBadgePixels();clearTimeout(this.readyTimer);this.onReady();this.scheduleCameraChange();}});
      for(const event of ['gmp-centerchange','gmp-rangechange','gmp-headingchange','gmp-tiltchange'])this.element.addEventListener(event,()=>{this.lastCameraEvent=performance.now();this.scheduleCameraChange();});
      this.element.addEventListener('gmp-pointermove',event=>{const p=event.position;if(p&&performance.now()-(this.lastPointer||0)>100){this.lastPointer=performance.now();this.onPointerMove?.([p.lng,p.lat]);}});
      this.element.addEventListener('gmp-click',event=>{event.preventDefault();const p=event.position;if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lng))return;const coord=[p.lng,p.lat];if(this.onHistoryCoordinate?.(coord))return;const picked=this.onMapClick?.(coord);if(!picked&&!event.placeId&&this.pickNearbyLine(coord))return;if(!picked)document.dispatchEvent(new Event('map-background-click'));this.onLocation?.(coord,'Map location',false);if(!picked)this.onInspectLocation?.(coord,event);});
      document.addEventListener('map-mode-changed',()=>{
        if(this.weatherMarker){const {lng,lat}=this.weatherMarker.position;this.setWeatherPoint([lng,lat]);}
      });
      this.container.append(this.element);this.container.addEventListener('pointerdown',()=>{this.navigation++;Promise.resolve(this.element.stopCameraAnimation()).catch(()=>{});},{capture:true});this.element.addEventListener('gmp-headingchange',()=>this.onHeadingChange?.(this.element.heading));this.element.addEventListener('gmp-tiltchange',()=>this.onTiltChange?.(this.element.tilt));
      // Recheck screen-space collisions after a panel opens, moves or collapses.
      this.badgePanels=[...document.querySelectorAll('#appHeader,#appRail,#workspace,#mapTools,#routeDock,#contextInspector,#mapKeyWidget')];
      const realign=()=>this.alignBadgePixels();
      const resize=new ResizeObserver(realign);
      for(const panel of this.badgePanels)resize.observe(panel);
      for(const event of ['inspector-view-changed','workspace-view-changed','workspace-collapse'])document.addEventListener(event,realign);
      document.addEventListener('pointerup',e=>{if(e.target.closest?.('[data-drag-handle]'))realign();});
      document.addEventListener('transitionend',e=>{if(this.badgePanels.includes(e.target))realign();});
      new MutationObserver(realign).observe(document.body,{attributes:true,attributeFilter:['class','data-mobile-surface']});
      this.readyTimer=setTimeout(()=>this.onReady(),20000);
    }
  }
  rangeForZoom(z){return Math.max(30,Math.min(40000000,300000*2**(7-z)));}
  get center(){return this.element?.center;}
  get viewZoom(){return 7+Math.log2(300000/(this.element?.range||300000));}
  async lookAt(lng,lat,range=15000,name){
    if(!this.element)return;
    const navigation=++this.navigation;let altitude=Number.isFinite(this.element.center?.altitude)?this.element.center.altitude:0;try{const estimate=await Promise.race([this.getElevation?.([lng,lat]),new Promise(resolve=>setTimeout(resolve,80))]);if(Number.isFinite(estimate))altitude=estimate;}catch(_){}if(navigation!==this.navigation)return;try{await this.element.stopCameraAnimation();}catch(_){}if(navigation!==this.navigation)return;const center={lat,lng,altitude};
    if(matchMedia('(prefers-reduced-motion:reduce)').matches){this.element.center=center;this.element.range=range;}
    else this.element.flyCameraTo({endCamera:{center,range,tilt:this.element.tilt??45,heading:this.element.heading||0},durationMillis:650});
    if(name){this.marker?.remove();this.marker=null;}
  }
  fitCoordinates(coords){
    if(!coords.length)return;
    let w=180,e=-180,s=90,n=-90;for(const c of coords){w=Math.min(w,c[0]);e=Math.max(e,c[0]);s=Math.min(s,c[1]);n=Math.max(n,c[1]);}
    let lat=(s+n)/2,lng=(w+e)/2;const width=Math.max(200,(e-w)*111320*Math.cos(lat*Math.PI/180)),height=Math.max(200,(n-s)*111320),W=this.container.clientWidth,H=this.container.clientHeight;
    // Fit the visible map between open widgets rather than underneath them.
    const visible=id=>{const el=document.getElementById(id);if(!el||el.hidden||getComputedStyle(el).display==='none'||getComputedStyle(el).visibility==='hidden')return null;return el.getBoundingClientRect();};
    let left=16,right=W-16,top=16,bottom=H-16;const workspace=visible('workspace'),dock=visible('routeDock'),tools=visible('mapTools');
    if(innerWidth>700){if(workspace)left=Math.min(W-200,workspace.right+16);if(tools)right=tools.left-16;for(const id of ['contextInspector']){const r=visible(id);if(r)right=Math.min(right,r.left-16);}if(dock)bottom=dock.top-16;}
    else{top=74;const inspector=visible('contextInspector');if(inspector&&inspector.top>H*.3)bottom=Math.min(bottom,inspector.top-12);if(workspace){if(workspace.height<120)top=Math.max(top,workspace.bottom+12);else if(workspace.top>H*.35)bottom=workspace.top-12;else if(workspace.width<W*.6)left=workspace.right+12;}if(tools)right=tools.left-12;left=Math.max(64,left);if(dock&&dock.top>100)bottom=Math.min(bottom,dock.top-12);}
    const heading=(this.element.heading||0)*Math.PI/180,cos=Math.cos(heading),sin=Math.sin(heading),tilt=Math.max(.3,Math.cos((this.element.tilt||0)*Math.PI/180));
    const projectedW=width*Math.abs(cos)+height*Math.abs(sin),projectedH=(height*Math.abs(cos)+width*Math.abs(sin))*tilt;
    const mpp=Math.max(projectedW/Math.max(180,right-left),projectedH/Math.max(180,bottom-top))*1.4,range=Math.max(1500,mpp*H/(2*Math.tan(35*Math.PI/360))),scale=2*range*Math.tan(35*Math.PI/360)/H;
    const dx=(W/2-(left+right)/2)*scale,dy=(H/2-(top+bottom)/2)*scale/tilt;
    lng+=(dx*cos-dy*sin)/(111320*Math.cos(lat*Math.PI/180));lat+=(-dy*cos-dx*sin)/111320;
    return this.lookAt(lng,lat,range);
  }
  setWaypoints(points){
    if(!this.lib)return;
    const previous=this.waypointCache||new Map(),next=new Map(),start=points.find(p=>p.role==='start');
    for(const p of points){
      if(!p||p.role==='end'&&start&&RouteEngine.meters(start.coord,p.coord)<2)continue;
      const key=JSON.stringify([MapModes.current,p.label,p.coord,p.name]);
      let el=previous.get(key);
      if(!el){
        const options={position:{lng:p.coord[0],lat:p.coord[1]},altitudeMode:'CLAMP_TO_GROUND',title:(p.role==='via'?'Stop '+p.label:p.role==='end'?'Finish':'Start')+' · '+p.name,collisionBehavior:'REQUIRED',collisionPriority:1000};
        const vector=this.lib.MarkerInteractiveElement;
        el=vector?new vector(options):new this.lib.Marker3DInteractiveElement({...options,drawsWhenOccluded:true,sizePreserved:true});
        const template=document.createElement('template');template.innerHTML=MapModes.waypoint(p.label);
        el.append(vector?template.content.firstElementChild:template);
        el.dataset.waypoint=p.label;
        el.addEventListener('gmp-click',e=>{e.stopPropagation();this.onWaypoint?.(p);});
        if(this.iconsVisible!==false)this.element.append(el);
      }
      next.set(key,el);
    }
    for(const [key,el] of previous)if(!next.has(key))el.remove();
    this.waypointCache=next;this.waypointElements=[...next.values()];
  }
  setCursor(coord){
    if(!coord){this.cursor?.remove();this.cursor=null;return;}
    if(!this.cursor){this.cursor=new this.lib.Marker3DElement({position:{lng:coord[0],lat:coord[1]},altitudeMode:'CLAMP_TO_GROUND',collisionBehavior:'REQUIRED'});this.cursor.append(mapPin(this.markerLib.PinElement,'place'));this.cursor.dataset.markerRole='place';if(this.iconsVisible!==false)this.element.append(this.cursor);}else this.cursor.position={lng:coord[0],lat:coord[1]};
  }
  orbit(heading,tilt){this.element.heading+=heading;this.element.tilt=Math.max(0,Math.min(85,this.element.tilt+tilt));}
  panPixels(dx,dy){const c=this.element.center,r=this.element.range||15000,heading=(this.element.heading||0)*Math.PI/180;const mpp=2*r*Math.tan(35*Math.PI/360)/this.container.clientHeight;const east=(dx*Math.cos(heading)-dy*Math.sin(heading))*mpp,north=(-dy*Math.cos(heading)-dx*Math.sin(heading))*mpp;this.element.center={lat:c.lat+north/111320,lng:c.lng+east/(111320*Math.cos(c.lat*Math.PI/180)),altitude:c.altitude};}
  setIconsVisible(visible){
    this.iconsVisible=Boolean(visible);
    if(!visible)for(const r of this.recreationRecords?.values()||[])r.marker?.remove();
    this.renderRecreation();
    const markers=[this.weatherMarker,this.cursor,...(this.waypointElements||[])];
    if(!visible||typeof IconClusters==='undefined')for(const elements of this.overlays?.values()||[])for(const el of elements)if(el.dataset?.appMarker)markers.push(el);
    for(const el of markers.filter(Boolean)){if(this.iconsVisible){if(!el.parentElement)this.element.append(el);}else el.remove();}
    if(!visible||!this.recreationData)this.syncIconClusters();
  }
  setRecreation(fc){this.recreationData=fc;if(this.element)this.renderRecreation();}
  scheduleIconClusters(){if(typeof IconClusters==='undefined')return;clearTimeout(this.clusterTimer);this.clusterTimer=setTimeout(()=>this.syncIconClusters(),0);}
  syncIconClusters(){
    if(typeof IconClusters==='undefined'||!this.element?.center)return;
    clearTimeout(this.clusterTimer);this.iconClusters||=new Map();this.refreshMarkerBudget();const candidates=[];
    for(const[id,r]of this.recreationRecords||[])if(r.active&&r.badge){
      const spec=r.badge;
      candidates.push({id:'rec/'+id,spec,coord:spec.coord,priority:spec.priority,role:spec.role});
    }
    const camera={center:this.element.center,range:this.element.range||15000,heading:this.element.heading||0,tilt:this.element.tilt||0,fov:this.element.fov||35,width:this.container.clientWidth,height:this.container.clientHeight};
    this.collectTrailBadges(candidates,camera);
    if(this.iconsVisible===false){for(const r of this.iconClusters.values())r.marker.remove();this.iconClusters.clear();return;}
    const project=IconClusters.projector(camera);
    const inside=p=>p&&p[0]>=-64&&p[0]<=camera.width+64&&p[1]>=-64&&p[1]<=camera.height+64;
    const visible=candidates.filter(item=>{
      item.pixel=project(item.coord);
      if(inside(item.pixel))return true;
      item.spec.marker?.remove();return false;
    });
    for(const[name,specs]of this.overlayMarkerSpecs||[])specs.forEach((spec,i)=>{
      const pixel=project(spec.coord);
      if(!inside(pixel)){spec.marker?.remove();return;}
      visible.push({id:name+'/'+i+'/'+spec.title,coord:spec.coord,priority:spec.priority||0,role:spec.role,spec,pixel});
    });
    const groups=IconClusters.group(visible,camera,IconClusters.spacing(camera)),wanted=new Set();
    for(const group of groups){if(group.members.length===1){const m=group.members[0],el=m.marker||(m.spec.marker||=m.spec.create());if(!el.parentElement)this.element.append(el);continue;}
      for(const m of group.members)(m.marker||m.spec?.marker)?.remove();const summary=IconClusters.summary(group.members,MapMarkerRoles);
      const key=group.key+'|'+summary.label;
      wanted.add(key);let record=this.iconClusters.get(key);
      if(!record){
        const count=group.members.length,options={position:{lng:group.coord[0],lat:group.coord[1]},altitudeMode:'CLAMP_TO_GROUND',title:summary.label+' · Zoom in',collisionBehavior:'REQUIRED',collisionPriority:100};
        const vector=Boolean(this.lib.MarkerInteractiveElement&&this.htmlMarkerCount<1000),marker=vector?new this.lib.MarkerInteractiveElement(options):new this.lib.Marker3DInteractiveElement({...options,drawsWhenOccluded:true,sizePreserved:true});
        const svg=IconClusters.symbol(summary.role,count,NativeMapSymbols);
        marker.dataset.dominantRole=summary.role;
        const template=document.createElement('template');template.innerHTML=svg;marker.append(vector?template.content.firstElementChild:template);marker.dataset.iconCluster=String(count);marker.dataset.markerRoles=[...new Set(group.members.map(m=>m.role).filter(Boolean))].join(',');
        if(vector)this.htmlMarkerCount++;record={marker,group};marker.addEventListener('gmp-click',e=>{e.stopPropagation();e.preventDefault?.();const g=record.group;this.lookAt(g.coord[0],g.coord[1],Math.max(60,(this.element.range||15000)*.38));});this.iconClusters.set(key,record);this.element.append(marker);
      }else{
        const prior=record.group.coord;record.group=group;
        if(prior[0]!==group.coord[0]||prior[1]!==group.coord[1])record.marker.position={lng:group.coord[0],lat:group.coord[1]};
      }
    }
    for(const[key,r]of this.iconClusters)if(!wanted.has(key)){r.marker.remove();this.iconClusters.delete(key);}
    this.alignBadgePixels();
  }
  // SDK transforms are fractional. Offset the composited layer by at most half a
  // device pixel after placement, without changing the geographic anchor.
  alignBadgePixels(){
    if(typeof window==='undefined'||this.alignFrame)return;
    this.alignFrame=requestAnimationFrame(()=>{
      this.alignFrame=0;
      const scale=window.devicePixelRatio||1,updates=[],visibility=[];
      const panels=(this.badgePanels||[]).filter(el=>!el.hidden&&getComputedStyle(el).visibility!=='hidden')
        .map(el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height);
      const markers=this.element.querySelectorAll('gmp-marker-interactive[data-marker-role],gmp-marker-interactive[data-icon-cluster]');
      for(const marker of markers){
        const rect=marker.getBoundingClientRect(),{x,y,width}=rect;
        if(!width||marker.inert||x < -64||y < -64)continue;
        const blocked=IconClusters.obscured(rect,panels,innerWidth,innerHeight);
        if(blocked!==marker.hasAttribute('data-obscured'))visibility.push([marker,blocked]);
        const [dx,dy]=this.badgeOffsets?.get(marker)||[0,0];
        const offsetX=Math.round(x*scale)/scale-x,offsetY=Math.round(y*scale)/scale-y;
        if(Math.abs(offsetX)+Math.abs(offsetY)>.001)updates.push([marker,dx+offsetX,dy+offsetY]);
      }
      for(const [marker,blocked] of visibility)marker.toggleAttribute('data-obscured',blocked);
      this.badgeOffsets||=new WeakMap();
      for(const [marker,x,y] of updates){
        marker.style.translate=x+'px '+y+'px';
        this.badgeOffsets.set(marker,[x,y]);
      }
    });
  }
  // Keep agency badges separate from polylines. Only ungrouped badges allocate SDK markers.
  collectTrailBadges(candidates,camera){
    this.trailBadges||=new Map();
    const next=new Map(),project=IconClusters.projector(camera);
    const collect=(role,records,inspect)=>{
      for(const [key,r] of records){
        if(!r.anchor||!r.el.parentElement)continue;
        const p=r.feature.properties,name=p.route_number||p.name||'';
        const id=role+'/'+(!name||/^Unnamed|^Mapped /.test(name)?key:name);
        if(next.has(id))continue;
        const pixel=project(r.anchor);
        if(!pixel||pixel[0]<0||pixel[1]<0||pixel[0]>camera.width||pixel[1]>camera.height)continue;
        const old=this.trailBadges.get(id);
        if(old?.record===r&&old.coord===r.anchor){next.set(id,old);continue;}
        const spec={record:r,coord:r.anchor,role,create:()=>{
          const [lng,lat]=r.anchor;
          const el=this.categoryMarker({position:{lng,lat},altitudeMode:'CLAMP_TO_GROUND',
            title:(p.name||name)+' · '+MapMarkerRoles[role].label,
            collisionBehavior:'OPTIONAL_AND_HIDES_LOWER_PRIORITY',collisionPriority:25},role);
          el.addEventListener('gmp-click',e=>{
            e.stopPropagation();
            if(!this.consumeCoordinate(e,r.anchor,true))inspect(r.feature,r.anchor);
          });
          return el;
        }};
        next.set(id,spec);
      }
    };
    if(this.iconsVisible!==false){
      const publicLayers=this.publicLayerManager;
      for(const [source,state] of publicLayers?.states||[])if(source!=='contours')collect(source,state.records,f=>publicLayers.inspect(f));
      if(this.localMapLayers)collect('cpw',this.localMapLayers.records,this.localMapLayers.sourceClick);
    }
    for(const [id,spec] of this.trailBadges)if(next.get(id)!==spec)spec.marker?.remove();
    this.trailBadges=next;
    for(const [id,spec] of next)candidates.push({id:'agency/'+id,coord:spec.coord,priority:25,role:spec.role,spec});
  }
  refreshMarkerBudget(){this.htmlMarkerCount=this.element?.querySelectorAll?.('gmp-marker-interactive').length||0;}
  categoryMarker(options,role){
    // Native HTML markers retain vector detail on Retina. Keep dense views on GPU.
    const vector=Boolean(this.lib.MarkerInteractiveElement&&typeof nativeMapSymbol==='function'&&(this.htmlMarkerCount||0)<1000);
    const marker=vector?new this.lib.MarkerInteractiveElement(options):new this.lib.Marker3DInteractiveElement({...options,drawsWhenOccluded:true,sizePreserved:true});
    marker.append(vector?nativeMapSymbol(role,24):mapPin(this.markerLib.PinElement,role));
    (marker.dataset||={}).appMarker='true';marker.dataset.markerRenderer=vector?'vector':'texture';marker.dataset.markerRole=role;
    if(vector)this.htmlMarkerCount=(this.htmlMarkerCount||0)+1;
    return marker;
  }
  // Keep anchors attached to one source vertex while the user nudges the map.
  // Only find a replacement when the prior anchor leaves the visible path.
  lineAnchor(record,inside){
    const prior=record.badge?.coord;
    if(prior&&inside(prior))return prior;
    const g=record.geometry,paths=g.type==='LineString'?[g.coordinates]:g.coordinates;
    let longest=0,anchor=null;
    for(const points of paths){
      let start=0;
      for(let i=0;i<=points.length;i++){
        if(i<points.length&&inside(points[i]))continue;
        if(i-start>longest){longest=i-start;anchor=points[start+Math.floor(longest/2)];}
        start=i+1;
      }
    }
    return anchor;
  }
  async renderRecreation(){
    const serial=this.recreationSerial=(this.recreationSerial||0)+1;
    if(!this.lib||!this.recreationData)return;
    this.refreshMarkerBudget();
    if(!this.recreationRecords)this.recreationRecords=new Map();const wanted=new Set(),names=new Set(),bounds=this.viewportBounds();
    const inside=c=>c[0]>=bounds.w&&c[0]<=bounds.e&&c[1]>=bounds.s&&c[1]<=bounds.n;
    this.geometryBounds||=new WeakMap();
    const range=this.element.range||0;
    const width=range<3000?5.5:range<8500?4:range<22000?3:2.5;
    const footprint=range>150000?range*2*Math.tan((this.element.fov||35)*Math.PI/360)/Math.max(200,this.container.clientHeight):0;
    const lonScale=111320*Math.cos((this.element.center?.lat||0)*Math.PI/180);
    for(const f of this.recreationData.features){
      while(typeof LayerRenderBudget!=='undefined'&&LayerRenderBudget.shouldYield()){await LayerRenderBudget.pause();if(serial!==this.recreationSerial)return;}
      const p=f.properties,g=f.geometry,id=p.id;
      let box=this.geometryBounds.get(g);if(!box){const coords=g.type==='Point'?[g.coordinates]:g.type==='LineString'?g.coordinates:g.type==='MultiLineString'?g.coordinates.flat():[];box={w:Infinity,e:-Infinity,s:Infinity,n:-Infinity};for(const[lng,lat]of coords){box.w=Math.min(box.w,lng);box.e=Math.max(box.e,lng);box.s=Math.min(box.s,lat);box.n=Math.max(box.n,lat);}this.geometryBounds.set(g,box);}
      if(box.e<bounds.w||box.w>bounds.e||box.n<bounds.s||box.s>bounds.n)continue;wanted.add(id);
      let record=this.recreationRecords.get(id);if(record&&record.geometry!==g){record.lines.forEach(el=>el.remove());record.marker?.remove();this.recreationRecords.delete(id);record=null;}
      if(!record){record={geometry:g,lines:[],feature:f};this.recreationRecords.set(id,record);}
      // Keep a badge candidate for subpixel sections. Allocate exact lines on zoom.
      const draw=!footprint||Math.hypot((box.e-box.w)*lonScale,(box.n-box.s)*111320)>=footprint*2;
      record.feature=f;record.active=true;record.used=performance.now();
      if(g.type!=='Point'){
        // Set a complete style before mounting. New lines never flash the SDK default.
        const color=trailColor(p),dim=this.hasActiveRoute;
        const strokeColor=dim?color+'48':color;
        const strokeWidth=p.category==='lift'?Math.max(2,width-1.5):width;
        const outerColor=dim?'#11142638':p.category==='piste'?'#ffffff':'#0e1726';
        const styleChanged=record.color!==strokeColor||record.width!==strokeWidth||record.edge!==outerColor;
        if(draw&&!record.lines.length){
          for(const path of g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[]){
            const el=new this.lib.Polyline3DInteractiveElement({
              path:path.map(([lng,lat])=>({lng,lat})),altitudeMode:'CLAMP_TO_GROUND',drawsOccludedSegments:false,
              strokeWidth,strokeColor,outerColor,outerWidth:.32,zIndex:p.category==='lift'?6:p.category==='piste'?8:7
            });
            el.addEventListener('gmp-click',e=>{
              e.stopPropagation();
              const point=e.position&&[e.position.lng,e.position.lat];
              if(!point||!this.onHistoryCoordinate?.(point))this.onRecreationFeature?.(record.feature,point);
            });
            record.lines.push(el);
          }
        }else if(styleChanged){
          for(const el of record.lines)Object.assign(el,{strokeColor,strokeWidth,outerColor});
        }
        record.color=strokeColor;record.width=strokeWidth;record.edge=outerColor;
        for(const el of record.lines){
          if(!draw)el.remove();
          else if(!el.parentElement)this.element.append(el);
        }
      }
      let coord=g.type==='Point'?g.coordinates:null;
      if(this.iconsVisible!==false&&!coord&&['trail','road','tour','piste','lift'].includes(p.category)){
        const anonymous=!p.name||/^Unnamed|^Mapped /.test(p.name);
        const badgeId=markerRole(p)+'/'+(anonymous?id:p.name);
        if(!names.has(badgeId)&&(!anonymous||range<1200)){
          coord=this.lineAnchor(record,inside);
          if(coord)names.add(badgeId);
        }
      }
      if(coord&&inside(coord)&&this.iconsVisible!==false){
        const role=markerRole(p),key=coord.join(',')+'/'+role;
        if(record.markerKey!==key){
          record.marker?.remove();record.marker=null;record.markerKey=key;
          const priority=g.type==='Point'?80:40;
          const badge=record.badge={coord,role,priority,create:()=>{
            const el=this.categoryMarker({position:{lng:coord[0],lat:coord[1]},altitudeMode:'CLAMP_TO_GROUND',title:p.name+' · '+MapMarkerRoles[role].label,collisionBehavior:g.type==='Point'?'REQUIRED':'OPTIONAL_AND_HIDES_LOWER_PRIORITY',collisionPriority:priority},role);
            el.addEventListener('gmp-click',e=>{e.stopPropagation();if(!this.onHistoryCoordinate?.(coord))this.onRecreationFeature?.(record.feature,coord);});
            record.marker=el;return el;
          }};
          if(typeof IconClusters==='undefined')this.element.append(badge.marker=badge.create());
        }
      }else if(record.badge){record.marker?.remove();record.marker=null;record.markerKey=null;record.badge=null;}
    }
    for(const[id,record]of this.recreationRecords)if(!wanted.has(id)){while(typeof LayerRenderBudget!=='undefined'&&LayerRenderBudget.shouldYield()){await LayerRenderBudget.pause();if(serial!==this.recreationSerial)return;}record.lines.forEach(el=>el.remove());record.marker?.remove();record.active=false;}
    const recordLimit=this.container.clientWidth<700?2000:4000;if(this.recreationRecords.size>recordLimit)for(const[id,r]of [...this.recreationRecords].filter(([,r])=>!r.active).sort((a,b)=>a[1].used-b[1].used)){this.recreationRecords.delete(id);if(this.recreationRecords.size<=recordLimit)break;}
    this.syncIconClusters();

  }
  async resolvePlace(query,surf=false){
    try{
      const {Geocoder}=await google.maps.importLibrary('geocoding');
      const response=await new Geocoder().geocode({address:query+', USA',componentRestrictions:{country:'US'},region:'us'});
      const results=response.results.filter(r=>{const p=r.geometry.location;return BCRegions.contains(p.lng(),p.lat())||(surf&&p.lng()>=-125.5&&p.lng()<=-117&&p.lat()>=32.5&&p.lat()<=49);});
      if(results.length){const r=results[0];return {name:r.formatted_address,coord:[r.geometry.location.lng(),r.geometry.location.lat()],place_id:r.place_id,source:'Google Maps geocoding'};}
    }catch(_){}
    const batches=await Promise.allSettled(BCRegions.all.map(async region=>{const r=await fetch('/api/places?region='+region.id+'&q='+encodeURIComponent(query));if(!r.ok)throw Error('Place lookup unavailable');return r.json();})),data={places:batches.flatMap(r=>r.status==='fulfilled'?r.value.places||[]:[])};
    if(!data.places?.length)throw new Error('No public '+BCRegions.current.name+' place matched “'+query+'”. Try an exact town or trailhead name. Google address search also needs Geocoding API enabled.');
    if(data.places.length>1)throw new Error('More than one public place matches “'+query+'”. Use a more specific trailhead or peak name.');return data.places[0];
  }
  async trailInfo(name,coord,area=BCRegions.current.name){
    const {Place}=await google.maps.importLibrary('places');
    const {places}=await Place.searchByText({textQuery:name+' trail '+area,fields:['id','displayName','location'],maxResultCount:1,locationBias:{center:{lng:coord[0],lat:coord[1]},radius:10000}});
    const p=places?.[0];if(p)await p.fetchFields({fields:['photos','rating','userRatingCount','reviews','googleMapsURI']});if(!p||!p.location||RouteEngine.meters(coord,[p.location.lng(),p.location.lat()])>12000)return null;
    const words=name.toLowerCase().split(/\W+/).filter(w=>w.length>=3&&!['trail','road','mapped','endpoint','turnaround'].includes(w));
    if(words.length&&!words.every(w=>p.displayName.toLowerCase().includes(w)))return null;
    return {name:p.displayName,url:p.googleMapsURI,rating:p.rating,count:p.userRatingCount,photos:(p.photos||[]).slice(0,2).map(photo=>({url:photo.getURI({maxWidth:480,maxHeight:300}),authors:photo.authorAttributions||[]})),reviews:(p.reviews||[]).slice(0,1).map(r=>({text:(typeof r.text==='string'?r.text:r.text?.text||'').split(/\s+/).slice(0,20).join(' '),rating:r.rating,author:r.authorAttribution?.displayName||'Google reviewer',authorUrl:r.authorAttribution?.uri,date:r.relativePublishTimeDescription||''}))};
  }
  scheduleCameraChange(){
    clearTimeout(this.cameraTimer);
    this.cameraTimer=setTimeout(()=>{
      const m=this.element,c=m?.center;if(!c)return;
      const key=[c.lng,c.lat,m.range,m.heading,m.tilt,m.fov,this.container.clientWidth,this.container.clientHeight].join('/');
      if(this.cameraKey===key)return;
      this.cameraKey=key;this.renderRecreation();this.onCameraChange?.();
    },180);
  }
  viewportBounds(){
    // Ground-plane corner rays cover the asymmetric far edge of a tilted camera.
    // A symmetric box around the center dropped visible markers near the horizon.
    const c=this.element.center,r=this.element.range||15000,aspect=this.container.clientWidth/Math.max(200,this.container.clientHeight),tilt=Math.min(85,this.element.tilt||0)*Math.PI/180,heading=(this.element.heading||0)*Math.PI/180;
    const tangent=Math.tan((this.element.fov||35)*Math.PI/360),height=r*Math.cos(tilt),back=r*Math.sin(tilt),points=[];
    for(const y of [-tangent,tangent])for(const x of [-tangent*aspect,tangent*aspect]){
      const down=Math.cos(tilt)-y*Math.sin(tilt),scale=Math.min(Math.max(2000000,r*2),Math.max(height,height/Math.max(.005,down))),forward=-back+(Math.sin(tilt)+y*Math.cos(tilt))*scale,east=x*scale*Math.cos(heading)+forward*Math.sin(heading),north=-x*scale*Math.sin(heading)+forward*Math.cos(heading);
      points.push([c.lng+east/(111320*Math.max(.1,Math.cos(c.lat*Math.PI/180))),c.lat+north/111320]);
    }
    // Small overscan prevents a marker blinking as an edge rounds during navigation.
    const lngs=points.map(p=>p[0]),lats=points.map(p=>p[1]),padLng=(Math.max(...lngs)-Math.min(...lngs))*.08,padLat=(Math.max(...lats)-Math.min(...lats))*.08;
    return new MapBounds([[Math.min(...lngs)-padLng,Math.min(...lats)-padLat],[Math.max(...lngs)+padLng,Math.max(...lats)+padLat]]);
  }
  // A near miss over bare terrain can still select a narrow visible line.
  // Work only on tap, never on pointer movement. Bound the radius in ground metres.
  pickNearbyLine([lng,lat]){
    const range=this.element.range;
    if(!range||range>30000)return false;
    const sx=111320*Math.cos(lat*Math.PI/180),sy=111320;
    const pixels=this.container.clientWidth<=700?15:8;
    const radius=Math.min(24,pixels*2*range*Math.tan((this.element.fov||35)*Math.PI/360)/Math.max(200,this.container.clientHeight));
    const dx=radius/sx,dy=radius/sy;
    let best=radius*radius,hit;
    const scan=(points,feature,open)=>{
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i];
        const x=(a[0]-lng)*sx,y=(a[1]-lat)*sy,u=(b[0]-a[0])*sx,v=(b[1]-a[1])*sy;
        const t=Math.max(0,Math.min(1,-(x*u+y*v)/(u*u+v*v||1)));
        const d=(x+t*u)**2+(y+t*v)**2;
        if(d<best){best=d;hit={feature,open,coord:[lng+(x+t*u)/sx,lat+(y+t*v)/sy]};}
      }
    };
    for(const r of this.recreationRecords?.values()||[]){
      if(!r.active||!r.lines.length)continue;
      const b=this.geometryBounds.get(r.geometry);
      if(b.e<lng-dx||b.w>lng+dx||b.n<lat-dy||b.s>lat+dy)continue;
      const paths=r.geometry.type==='LineString'?[r.geometry.coordinates]:r.geometry.coordinates;
      r.lines.forEach((el,i)=>{if(el.parentElement)scan(paths[i],r.feature,this.onRecreationFeature);});
    }
    const agency=(records,open)=>{
      for(const r of records.values()){
        if(!r.el.parentElement||!r.points)continue;
        const [w,s,e,n]=r.bounds;
        if(e>=lng-dx&&w<=lng+dx&&n>=lat-dy&&s<=lat+dy)scan(r.points,r.feature,open);
      }
    };
    for(const [source,state] of this.publicLayerManager?.states||[])if(source!=='contours')agency(state.records,(f,c)=>this.publicLayerManager.inspect(f,c));
    if(this.localMapLayers)agency(this.localMapLayers.records,this.localMapLayers.sourceClick);
    if(!hit?.open)return false;
    hit.open(hit.feature,hit.coord);return true;
  }
  consumeCoordinate(event,point,deferWeather=false){const p=event.position&&[event.position.lng,event.position.lat]||point;if(!p)return false;if(this.onHistoryCoordinate?.(p))return true;const picked=this.onMapClick?.(p);if(!deferWeather)this.onLocation?.(p,'Map location',false);return picked;}
  clearOverlay(name){sceneLayerProgress('cancel','draw-'+name);this.overlayJobs?.delete(name);this.overlays?.get(name)?.forEach(el=>el.remove());this.overlays?.delete(name);this.ownershipRecords?.delete(name);if(this.overlayMarkerSpecs?.delete(name))this.scheduleIconClusters();}
  async setOwnershipOverlay(name,items,{fill=false,opacity=1,onClick}={}){
    if(!this.lib)return;this.overlays||=new Map();this.overlayJobs||=new Map();this.ownershipRecords||=new Map();
    const job={},old=this.ownershipRecords.get(name)||new Map(),next=new Map(),elements=[],stats={created:0,reused:0,limited:false,maxBatchMs:0};this.overlayJobs.set(name,job);
    // A visual budget bounds native objects; omitted detail is explicitly reported.
    let vertices=0;const wanted=[];
    for(const item of items){const count=fill?item.rings.reduce((n,r)=>n+r.length,0):item.path.length;if(wanted.length>=1600||vertices+count>80000){stats.limited=true;continue;}vertices+=count;wanted.push(item);}
    sceneLayerProgress('set',{id:'draw-'+name,label:({publicLand:'Public boundaries',privateLand:'Private boundaries',blmShade:'BLM shading'})[name]||'Ownership',phase:'drawing',done:0,total:wanted.length});
    this.overlays.set(name,elements);this.ownershipRecords.set(name,next);let start=performance.now(),createdInBatch=0;
    for(const item of wanted){
      while(typeof LayerRenderBudget!=='undefined'&&LayerRenderBudget.shouldYield()){await LayerRenderBudget.pause();if(this.overlayJobs.get(name)!==job){for(const r of old.values())if(!elements.includes(r.el))r.el.remove();return false;}}
      if(createdInBatch>=12||performance.now()-start>2.5||(typeof LayerRenderBudget!=='undefined'&&LayerRenderBudget.shouldYield())){sceneLayerProgress('set',{id:'draw-'+name,label:({publicLand:'Public boundaries',privateLand:'Private boundaries',blmShade:'BLM shading'})[name]||'Ownership',phase:'drawing',done:elements.length,total:wanted.length});stats.maxBatchMs=Math.max(stats.maxBatchMs,performance.now()-start);await (typeof LayerRenderBudget!=='undefined'?LayerRenderBudget.pause():new Promise(requestAnimationFrame));if(this.overlayJobs.get(name)!==job){for(const r of old.values())if(!elements.includes(r.el))r.el.remove();return false;}start=performance.now();createdInBatch=0;}
      const geometry=fill?item.rings:item.path,prior=old.get(item.key);let el;
      if(prior&&prior.geometry===geometry&&prior.fill===fill){el=prior.el;stats.reused++;}else{
        prior?.el.remove();const path=(fill?item.rings[0]:item.path).map(([lng,lat])=>({lng,lat}));
        el=fill?new this.lib.Polygon3DInteractiveElement({path,altitudeMode:'CLAMP_TO_GROUND',strokeWidth:0}):new this.lib.Polyline3DInteractiveElement({path,altitudeMode:'CLAMP_TO_GROUND',strokeWidth:2,drawsOccludedSegments:false});
        if(fill&&item.rings.length>1)el.innerPaths=item.rings.slice(1).map(r=>r.map(([lng,lat])=>({lng,lat})));
        el.addEventListener('gmp-click',e=>{e.stopPropagation();if(!this.consumeCoordinate(e))onClick?.(el.ownershipItem);});this.element.append(el);stats.created++;createdInBatch++;
      }
      (el.dataset||={}).overlay=name;el.ownershipItem=item;if(fill)el.fillColor=item.color+Math.round(opacity*255).toString(16).padStart(2,'0');else el.strokeColor=item.color;
      next.set(item.key,{el,geometry,fill});elements.push(el);
    }
    // Remove an old generation that was superseded before all of its items were reused.
    for(const[key,r]of old)if(!next.has(key))r.el.remove();stats.maxBatchMs=Math.max(stats.maxBatchMs,performance.now()-start);this.ownershipMetrics||={};this.ownershipMetrics[name]=stats;sceneLayerProgress('finish','draw-'+name);return stats;
  }
  async setOverlay(name,items,{opacity=1,onClick,strokeOnly=false,width=2,zIndex=1,yieldEvery=0}={}){
    if(!this.lib)return;this.clearOverlay(name);if(!this.overlays)this.overlays=new Map();const elements=[];this.overlays.set(name,elements);if(!this.overlayJobs)this.overlayJobs=new Map();const job={};this.overlayJobs.set(name,job);let index=0,batchStart=performance.now();
    this.refreshMarkerBudget();this.overlayMarkerSpecs||=new Map();const specs=[];this.overlayMarkerSpecs.set(name,specs);
    const progressLabel=({snotel:'Snow stations',wx:'Weather stations',peaks:'Peaks'})[name];if(progressLabel)sceneLayerProgress('set',{id:'draw-'+name,label:progressLabel,phase:'drawing',done:0,total:items.length});
    for(const item of items){
      while(typeof LayerRenderBudget!=='undefined'&&LayerRenderBudget.shouldYield()){await LayerRenderBudget.pause();if(this.overlayJobs.get(name)!==job)return false;}
      if(index++&&((yieldEvery&&index%Math.min(yieldEvery,24)===0)||performance.now()-batchStart>2.5||(typeof LayerRenderBudget!=='undefined'&&LayerRenderBudget.shouldYield()))){if(progressLabel)sceneLayerProgress('set',{id:'draw-'+name,label:progressLabel,phase:'drawing',done:index,total:items.length});await (typeof LayerRenderBudget!=='undefined'?LayerRenderBudget.pause():new Promise(requestAnimationFrame));if(this.overlayJobs.get(name)!==job)return false;batchStart=performance.now();}
      if(item.point&&typeof IconClusters!=='undefined'){
        const spec={coord:item.point,title:item.title||'',priority:item.priority||0,role:item.role||(name==='snotel'?'snow':undefined),create:()=>{const [lng,lat]=item.point,options={position:{lng,lat},altitudeMode:'CLAMP_TO_GROUND',title:item.title||'',collisionBehavior:'REQUIRED',collisionPriority:item.priority||0};
          const el=item.role?this.categoryMarker(options,item.role):new this.lib.Marker3DInteractiveElement({...options,drawsWhenOccluded:true,sizePreserved:true});
          if(!item.role)el.append(new this.markerLib.PinElement({background:item.color,borderColor:'#fff',glyphColor:'#fff',glyphText:item.glyph||'',scale:item.scale||.65}));
          el.dataset.appMarker='true';if(onClick)el.addEventListener('gmp-click',e=>{e.stopPropagation();if(!this.consumeCoordinate(e,item.point))onClick(item);});elements.push(el);return el;
        }};specs.push(spec);continue;
      }
      if(item.point){const [lng,lat]=item.point,options={position:{lng,lat},altitudeMode:'CLAMP_TO_GROUND',title:item.title||'',collisionBehavior:'REQUIRED',collisionPriority:item.priority||0};const el=item.role?this.categoryMarker(options,item.role):new this.lib.Marker3DInteractiveElement({...options,drawsWhenOccluded:true,sizePreserved:true});
        if(!item.role)el.append(new this.markerLib.PinElement({background:item.color,borderColor:'#ffffff',glyphColor:'#ffffff',...(item.icon?{glyphSrc:new URL('/icons/map/'+item.icon+'.svg',location.href)}:{glyphText:item.glyph||''}),scale:item.scale||.65}));
        (el.dataset||={}).appMarker='true';if(onClick)el.addEventListener('gmp-click',e=>{e.stopPropagation();if(!this.consumeCoordinate(e,item.point))onClick(item);});if(this.iconsVisible!==false)this.element.append(el);elements.push(el);continue;
      }
      if(strokeOnly){for(const ring of item.rings){const el=new this.lib.Polyline3DInteractiveElement({path:[...ring,ring[0]].map(([lng,lat])=>({lng,lat})),altitudeMode:'CLAMP_TO_GROUND',strokeColor:item.color,strokeWidth:width,drawsOccludedSegments:false,zIndex});if(onClick)el.addEventListener('gmp-click',e=>{e.stopPropagation();if(!this.consumeCoordinate(e,item.point))onClick(item);});this.element.append(el);elements.push(el);}continue;}
      const el=new this.lib.Polygon3DElement({path:item.rings[0].map(([lng,lat])=>({lng,lat})),altitudeMode:'CLAMP_TO_GROUND',fillColor:item.color+Math.round(opacity*255).toString(16).padStart(2,'0'),strokeWidth:0,zIndex});
      if(item.rings.length>1)el.innerPaths=item.rings.slice(1).map(r=>r.map(([lng,lat])=>({lng,lat})));this.element.append(el);elements.push(el);
    }
    this.syncIconClusters();if(progressLabel)sceneLayerProgress('finish','draw-'+name);return true;
  }
  setOverlayOpacity(name,opacity){for(const el of this.overlays?.get(name)||[])if(el.fillColor)el.fillColor=el.fillColor.slice(0,7)+Math.round(opacity*255).toString(16).padStart(2,'0');}
  setSelectedFeature(feature){
    if(this.selectedFeature===feature)return;
    if(feature){this.weatherMarker?.remove();this.weatherMarker=null;}
    this.alignBadgePixels();
    this.selectedFeature=feature;this.selectionElements?.forEach(el=>el.remove());this.selectionElements=[];if(!feature||!this.lib)return;
    const g=feature.geometry;for(const coords of g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[]){const el=new this.lib.Polyline3DElement({path:coords.map(([lng,lat])=>({lng,lat,altitude:1})),altitudeMode:'RELATIVE_TO_MESH',strokeColor:trailColor(feature.properties),strokeWidth:8,outerColor:'#ffffff',outerWidth:.36,drawsOccludedSegments:false,zIndex:20});this.element.append(el);this.selectionElements.push(el);}
  }
  setWeatherPoint(coord){
    if(!this.lib)return;
    this.weatherMarker?.remove();
    const marker=this.weatherMarker=new this.lib.Marker3DElement({
      position:{lng:coord[0],lat:coord[1]},altitudeMode:'CLAMP_TO_GROUND',
      collisionBehavior:'REQUIRED',sizePreserved:true,title:'Selected map location'
    });
    const template=document.createElement('template');
    template.innerHTML=MapModes.selection();
    marker.append(template);marker.dataset.markerRole='selection';
    if(this.iconsVisible!==false)this.element.append(marker);
  }
  routeGroups(features){
    const groups=[],base=typeof MapModes==='undefined'?'#1769ef':MapModes.active.color;
    const colors={1:'#50B848',2:'#bda900',3:'#F7941E',4:'#ED1C24',5:'#231F20'};
    for(const f of features){
      const color=this.forecastVisible===false?base:colors[f.properties?.danger_level]||base;
      const leg=f.properties?.leg_index,coords=f.geometry.coordinates,last=groups.at(-1);
      if(last&&last.leg===leg&&last.color===color&&last.coords.at(-1)[0]===coords[0][0]&&last.coords.at(-1)[1]===coords[0][1]){
        for(let i=1;i<coords.length;i++)last.coords.push(coords[i]);
      }else groups.push({color,leg,coords:[...coords]});
    }
    return groups;
  }
  appendRouteLeg(fc,{animate=true,durationMs=550}={}){
    if(!this.lib)return Promise.resolve(false);
    const features=fc?.features||[];
    if(features.some(f=>f.geometry?.type!=='LineString'||f.geometry.coordinates.length<2||f.geometry.coordinates.some(c=>!Number.isFinite(c[0])||!Number.isFinite(c[1]))))return Promise.reject(new Error('A route leg needs valid mapped line geometry.'));
    if(!features.length)return Promise.resolve(true);
    this.routeSerial??=0;const serial=this.routeSerial;
    this.routeData={type:'FeatureCollection',features:[...(this.routeData?.features||[]),...features]};this.routeElements||=[];
    if(!this.hasActiveRoute){this.hasActiveRoute=true;this.renderRecreation();}
    const groups=this.routeGroups(features);
    for(const group of groups){group.element=new this.lib.Polyline3DElement({path:group.coords.slice(0,2).map(([lng,lat])=>({lng,lat,altitude:2})),strokeColor:group.color,strokeWidth:7,outerColor:'#ffffff',outerWidth:.3,drawsOccludedSegments:true,altitudeMode:'RELATIVE_TO_MESH'});this.routeElements.push(group.element);}
    animate=animate&&!matchMedia('(prefers-reduced-motion:reduce)').matches;
    const duration=animate?Math.max(80,Math.min(2000,Number.isFinite(durationMs)?durationMs:550)):0,count=groups.reduce((n,g)=>n+g.coords.length,0),start=performance.now();
    return new Promise(resolve=>{
      const draw=now=>{
        if(this.routeSerial!==serial){resolve(false);return;}
        let available=duration?Math.ceil(count*Math.min(1,(now-start)/duration)):count;
        for(const group of groups){const size=Math.min(group.coords.length,Math.max(0,available));if(size>=2&&group.size!==size){group.size=size;group.element.path=group.coords.slice(0,size).map(([lng,lat])=>({lng,lat,altitude:2}));if(!group.mounted){this.element.append(group.element);group.mounted=true;}}available-=group.coords.length;}
        if(duration&&now-start<duration)requestAnimationFrame(draw);else resolve(true);
      };
      if(duration)requestAnimationFrame(draw);else draw(start);
    });
  }
  setRoute(fc,{animate=false}={}){
    animate=animate&&!matchMedia('(prefers-reduced-motion:reduce)').matches;
    const active=Boolean(fc.features.length);if(active!==this.hasActiveRoute){this.hasActiveRoute=active;this.renderRecreation();}this.routeData=fc;const serial=this.routeSerial=(this.routeSerial||0)+1;
    this.routeElements?.forEach(el=>el.remove());this.routeElements=[];if(!this.lib)return;
    const groups=this.routeGroups(fc.features);
    for(const group of groups){group.element=new this.lib.Polyline3DElement({path:group.coords.slice(0,animate?2:undefined).map(([lng,lat])=>({lng,lat,altitude:2})),strokeColor:group.color,strokeWidth:7,outerColor:'#ffffff',outerWidth:.3,drawsOccludedSegments:true,altitudeMode:'RELATIVE_TO_MESH'});this.element.append(group.element);this.routeElements.push(group.element);}
    if(!animate||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
    const count=groups.reduce((n,g)=>n+g.coords.length,0),start=performance.now();const draw=now=>{if(this.routeSerial!==serial)return;let available=Math.ceil(count*Math.min(1,(now-start)/1200));for(const g of groups){const size=Math.max(2,Math.min(g.coords.length,available));g.element.path=g.coords.slice(0,size).map(([lng,lat])=>({lng,lat,altitude:2}));available-=g.coords.length;}if(now-start<1200)requestAnimationFrame(draw);};requestAnimationFrame(draw);
  }
  zoom(factor){this.element.range=Math.min(40000000,Math.max(30,this.element.range*factor));}
  resetNorth(){this.element.heading=0;}
  setForecastVisibility(visible){if(this.forecastVisible===visible)return;this.forecastVisible=visible;for(const {el}of this.polygons){if(visible){if(!el.parentElement)this.element.append(el);}else el.remove();}if(this.routeData)this.setRoute(this.routeData);}
  setOpacity(value){this.opacity=value;this.polygons.forEach(({el,color})=>el.fillColor=color+Math.round(value*255).toString(16).padStart(2,'0'));}
  setForecast(fc){
    if(!this.lib)return;
    // Both forecasts publish independently. Reuse the other state's untouched polygons.
    const previous=new Map(this.polygons.map(record=>[record.rings,record])),next=[];
    const colors={1:'#50B848',2:'#FFF200',3:'#F7941E',4:'#ED1C24',5:'#231F20'};
    for(const f of fc.features){
      const color=colors[+f.properties.danger_level]||'#9aa5b1';
      const polygons=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;
      for(const rings of polygons){
        const fill=color+Math.round(this.opacity*255).toString(16).padStart(2,'0');
        let record=previous.get(rings);
        if(record){
          previous.delete(rings);
          if(record.color!==color)record.el.fillColor=fill;
          record.properties=f.properties;record.color=color;
        }else{
          const el=new this.lib.Polygon3DInteractiveElement({altitudeMode:'CLAMP_TO_GROUND',fillColor:fill,strokeColor:'#283b36cc',strokeWidth:2,geodesic:true});
          record={el,color,rings,properties:f.properties};
          el.path=rings[0].map(([lng,lat])=>({lat,lng}));
          if(rings.length>1)el.innerPaths=rings.slice(1).map(r=>r.map(([lng,lat])=>({lat,lng})));
          el.addEventListener('gmp-click',e=>{
            e.stopPropagation();
            if(!this.consumeCoordinate(e))this.onFeature(record.properties);
          });
          if(this.forecastVisible!==false)this.element.append(el);
        }
        next.push(record);
      }
    }
    for(const record of previous.values())record.el.remove();
    this.polygons=next;
  }
  static load(key){
    if(window.google?.maps?.importLibrary)return Promise.resolve();
    if(this.loading)return this.loading;
    this.loading=new Promise((resolve,reject)=>{const script=document.createElement('script');let settled=false;
      const timer=setTimeout(()=>done(new Error('Google Maps timed out. Check your connection and retry.')),20000);
      const done=error=>{if(settled)return;settled=true;clearTimeout(timer);if(error){this.loading=null;script.remove();reject(error);}else resolve();};
      window.__bcGoogleReady=()=>{delete window.__bcGoogleReady;done();};
      const params=new URLSearchParams({key,v:'beta',libraries:'maps3d,marker',loading:'async',callback:'__bcGoogleReady'});
      script.src='https://maps.googleapis.com/maps/api/js?'+params;script.onerror=()=>done(new Error('Google Maps could not be downloaded. Check your connection.'));document.head.append(script);
    });return this.loading;
  }
}
