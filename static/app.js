function startApp() {
const COLORS = {1:'#50B848', 2:'#FFF200', 3:'#F7941E', 4:'#ED1C24', 5:'#231F20'};
const NAMES  = {1:'Low', 2:'Moderate', 3:'Considerable', 4:'High', 5:'Extreme', '-1':'No rating'};
const NOCOLOR = '#9aa5b1';
const ASPECTS = ['north','northeast','east','southeast','south','southwest','west','northwest'];
const BANDS = ['upper','middle','lower']; // outer ring -> inner ring

const dangerColorExpr = ['match', ['to-number', ['get','danger_level']],
  1, COLORS[1], 2, COLORS[2], 3, COLORS[3], 4, COLORS[4], 5, COLORS[5], NOCOLOR];

// Snow depth color bands (our own design - CalTopo's SNOTEL layer colors by sensor type,
// not by depth, so there's no existing "CalTopo scheme" to match here).
const SNOW_DEPTH_COLOR_EXPR = ['step', ['get', 'depth_in'],
  '#9aa5b1',       // 0in - bare ground
  1,  '#c9a876',   // 1-11in - thin
  12, '#c6d94f',   // 12-23in - building
  24, '#4fc3f7',   // 24-35in - moderate
  36, '#1e88e5',   // 36-47in - good
  48, '#1a3c8c',   // 48-59in - deep
  60, '#7b1fa2'    // 60in+ - very deep
];

// ==== AVY ENGINE START (pure functions, no DOM) ====
const BAND_IDX = { upper:0, middle:1, lower:2 };
const LEVEL_RGB = {1:[80,184,72], 2:[255,242,0], 3:[247,148,30], 4:[237,28,36], 5:[35,31,32]};

// Slope-angle shading, independent of avalanche danger. Covers the full 0+ range, so every
// slope gets colored (nothing is left transparent).
const SLOPE_BANDS = [
  [0,  10, [255,255,255]],  // white
  [10, 25, [144,238,144]],  // light green
  [25, 30, [255,245,157]],  // light yellow
  [30, 35, [204,85,0]],     // burnt orange
  [35, 40, [255,0,0]],      // red
  [40, 45, [128,0,128]],    // purple
  [45, 999, [65,105,225]],  // royal blue
];
function slopeColor(deg) {
  for (const [lo, hi, c] of SLOPE_BANDS) if (deg >= lo && deg < hi) return c;
  return null; // negative/NaN safety net; should not occur in practice
}

// Per-zone lookup: level (1-5, 0 = none) for each of 8 aspects x 3 elevation bands (index = aspect*3 + band).
// Rule: aspect/elevation cells named in an avalanche problem get that band's rating; other cells get
// one level lower (min 1). If a zone lists no problems, every cell gets the band rating.
function buildZoneModel(p) {
  const bands = typeof p.bands === 'string' ? JSON.parse(p.bands) : p.bands;
  const problems = typeof p.problems === 'string' ? JSON.parse(p.problems) : (p.problems || []);
  const zl = +p.danger_level;
  let base = [bands && bands.above, bands && bands.near, bands && bands.below].map(v => (+v > 0 ? +v : 0));
  const fallback = Math.max(...base, zl > 0 ? zl : 0);
  if (!fallback) return null;
  base = base.map(v => v || fallback);
  const flagged = new Set();
  problems.forEach(pr => (pr.location || []).forEach(l => {
    const t = String(l).toLowerCase().trim().split(/\s+/);
    const ai = ASPECTS.indexOf(t[0]);
    if (ai < 0) return;
    if (t[1] in BAND_IDX) flagged.add(ai * 3 + BAND_IDX[t[1]]);
    else for (let b = 0; b < 3; b++) flagged.add(ai * 3 + b);
  }));
  const levels = new Uint8Array(24), isProb = new Uint8Array(24);
  for (let a = 0; a < 8; a++) for (let b = 0; b < 3; b++) {
    const i = a * 3 + b, hit = flagged.has(i);
    isProb[i] = hit ? 1 : 0;
    levels[i] = (!flagged.size || hit) ? base[b] : Math.max(1, base[b] - 1);
  }
  return { levels, isProb, hasProblems: flagged.size > 0 };
}

// elev: Float32Array(256*256) metres. zoneIdx: Uint8Array, 0 = outside any zone, else (zone index + 1).
// Returns RGBA Uint8ClampedArray(256*256*4).
function shadeTile(elev, zoneIdx, models, z, latDeg, opts) {
  const N = 256, out = new Uint8ClampedArray(N * N * 4);
  const res = 40075016.686 * Math.cos(latDeg * Math.PI / 180) / (N * Math.pow(2, z)); // metres / pixel
  const tanMin = Math.tan(opts.minSlope * Math.PI / 180);
  for (let y = 0; y < N; y++) {
    const yu = y > 0 ? y - 1 : 0, yd = y < N - 1 ? y + 1 : N - 1;
    for (let x = 0; x < N; x++) {
      const i = y * N + x, zi = zoneIdx[i];
      if (!zi) continue;
      const model = models[zi - 1];
      if (!model) continue;
      const xl = x > 0 ? x - 1 : 0, xr = x < N - 1 ? x + 1 : N - 1;
      const gx = (elev[y * N + xr] - elev[y * N + xl]) / ((xr - xl) * res);   // rise going east
      const gy = (elev[yu * N + x] - elev[yd * N + x]) / ((yd - yu) * res);   // rise going north
      if (Math.hypot(gx, gy) < tanMin) continue;
      // slope faces downhill: azimuth clockwise from north
      const az = ((Math.atan2(-gx, -gy) * 180 / Math.PI) + 360) % 360;
      const ai = Math.round(az / 45) % 8;
      const e = elev[i];
      const band = e > opts.aboveM ? 0 : (e >= opts.belowM ? 1 : 2);
      const lvl = model.levels[ai * 3 + band];
      const c = LEVEL_RGB[lvl];
      if (!c) continue;
      const o = i * 4;
      out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255;
    }
  }
  return out;
}

// elev: Float32Array(256*256) metres, no zone/danger join - shades every pixel by its raw slope angle.
function shadeSlopeAngleTile(elev, z, latDeg) {
  const N = 256, out = new Uint8ClampedArray(N * N * 4);
  const res = 40075016.686 * Math.cos(latDeg * Math.PI / 180) / (N * Math.pow(2, z));
  for (let y = 0; y < N; y++) {
    const yu = y > 0 ? y - 1 : 0, yd = y < N - 1 ? y + 1 : N - 1;
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const xl = x > 0 ? x - 1 : 0, xr = x < N - 1 ? x + 1 : N - 1;
      const gx = (elev[y * N + xr] - elev[y * N + xl]) / ((xr - xl) * res);
      const gy = (elev[yu * N + x] - elev[yd * N + x]) / ((yd - yu) * res);
      const deg = Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI;
      const c = slopeColor(deg);
      if (!c) continue;
      const o = i * 4;
      out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255;
    }
  }
  return out;
}
// ==== AVY ENGINE END ====

// ---- slope-shading tile protocol (browser only) ----
let zoneFeatures = [], zoneModels = [], zoneBBoxes = [], slopeVersion = 0, slopeAngleVersion = 0;
let avyOpts = { minSlope:30, aboveM:11750*0.3048, belowM:11250*0.3048 };

function prepareZones(fc) {
  zoneFeatures = fc.features.filter(f=>!f.properties.region||f.properties.region==='colorado');
  zoneModels = zoneFeatures.map(f => buildZoneModel(f.properties));
  zoneBBoxes = zoneFeatures.map(f => {
    let w = 180, s = 90, e = -180, n = -90;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    polys.forEach(poly => poly[0].forEach(([lo, la]) => { w = Math.min(w, lo); e = Math.max(e, lo); s = Math.min(s, la); n = Math.max(n, la); }));
    return [w, s, e, n];
  });
}
function tilePx(z, tx, ty, lng, lat) {
  const n = Math.pow(2, z), r = lat * Math.PI / 180;
  return [((lng + 180) / 360 * n - tx) * 256,
          ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n - ty) * 256];
}
function tileLngLat(z, tx, ty) {
  const n = Math.pow(2, z);
  return [tx / n * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / n))) * 180 / Math.PI];
}
let slopeWorker = null, workerJob = 0;
const workerJobs = new Map();
function failWorker() {
  if (slopeWorker) slopeWorker.terminate();
  slopeWorker = null;
  for (const job of workerJobs.values()) job.reject(new Error('Slope worker unavailable'));
  workerJobs.clear();
}
try {
  slopeWorker = new Worker('/slope-worker.js');
  slopeWorker.onmessage = ({data}) => {
    const job = workerJobs.get(data.id);
    if (!job) return;
    workerJobs.delete(data.id);
    data.error ? job.reject(new Error(data.error)) : job.resolve(data.result);
  };
  slopeWorker.onerror = failWorker;
} catch (_) {}
// Shared elevation-tile cache (also powers the slope-angle hover readout). LRU-ish eviction.
const elevTileCache = new Map(); // "z/x/y" -> Float32Array(256*256) metres, or absent if never fetched/failed
const ELEV_CACHE_MAX = 300;
const elevPending = new Map();
async function fetchElevTile(z, tx, ty, signal) {
  const key = `${z}/${tx}/${ty}`;
  if (!elevPending.has(key)) {
    // A shared request must not be cancelled by just one layer's abort signal.
    const pending = fetchElevTileRaw(z,tx,ty).finally(() => elevPending.delete(key));
    elevPending.set(key,pending);
  }
  return elevPending.get(key);
}
async function fetchElevTileRaw(z, tx, ty, signal) {
  const key = `${z}/${tx}/${ty}`;
  if (elevTileCache.has(key)) {
    const v = elevTileCache.get(key);
    elevTileCache.delete(key); elevTileCache.set(key, v); // refresh recency
    return v;
  }
  let elev = null;
  try {
    const resp = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`, { signal });
    if (resp.ok) {
      const bmp = await createImageBitmap(await resp.blob(), { colorSpaceConversion:'none' });
      const dc = new OffscreenCanvas(256, 256), dctx = dc.getContext('2d', { willReadFrequently:true });
      dctx.drawImage(bmp, 0, 0);
      bmp.close();
      const px = dctx.getImageData(0, 0, 256, 256).data;
      elev = new Float32Array(256 * 256);
      for (let i = 0; i < elev.length; i++) elev[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    }
  } catch (e) { return null; } // aborted or network error: don't cache
  if (elev) {
    elevTileCache.set(key, elev);
    if (elevTileCache.size > ELEV_CACHE_MAX) elevTileCache.delete(elevTileCache.keys().next().value);
  }
  return elev;
}

function readAvyOpts() {
  const FT = 0.3048, TREELINE_FT = 11500, NEAR_FT = 250;   // near treeline = 11,250-11,750 ft
  avyOpts = { minSlope: +$('minSlope').value,
              aboveM: (TREELINE_FT + NEAR_FT) * FT, belowM: (TREELINE_FT - NEAR_FT) * FT };
}
function rebuildSlopes() {readAvyOpts();slopeVersion++;document.dispatchEvent(new Event('analysis-layers-changed'));}
function rebuildSlopeAngle() {slopeAngleVersion++;document.dispatchEvent(new Event('analysis-layers-changed'));}

// ---- Public/private land ownership boundaries ----
// Live-queried from BLM's "Surface Management Agency" (SMA) ArcGIS REST service, which
// classifies ALL land (not just public land) into agency/ownership categories - including
// an explicit "private" class - so we don't have to guess at parcel lines ourselves.
const LAND_BASE = 'https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_LimitedScale/MapServer';
// Sublayer ids for each ownership category in that service (layer 1, the merged view, is broken
// server-side, so each category is queried separately and the results are merged client-side).
const PUBLIC_LAND_LAYERS = [7, 8, 9, 10, 11, 13, 14, 15]; // BLM, NPS, USFS, USFW, USBR, other federal, state, local
const PRIVATE_LAND_LAYERS = [16]; // "Private or unknown"
const LAND_MIN_ZOOM = 9; // below this the bbox is too big for a fast/useful query - ask the user to zoom in
let ownershipLoader;
const ownershipVersions=new Map();
function setLandNote(msg){$('landNote').textContent=msg||'BLM ownership boundaries are a general guide, not a legal survey or public-access guarantee.';}
function refreshLandLayers(immediate=false){
  if(!ownershipLoader){const worker=new OwnershipWorker();ownershipLoader=new OwnershipLoader({base:'/api/ownership',prepare:(features,bounds)=>worker.prepare(features,bounds),onStatus:setLandNote,onData:(id,data,version)=>{if(ownershipVersions.get(id)===version)return;ownershipVersions.set(id,version);map.getSource(id)?.setData(data);}});}
  const b=map.getBounds();ownershipLoader.schedule({zoom:map.getZoom(),bounds:[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()],publicOn:$('publicLandOn').checked,privateOn:$('privateLandOn').checked,shadeOn:$('blmShadeOn').checked},immediate===true);
}

// ---- SNOTEL snow depth ----
// NRCS's AWDB REST API (free, no key, open CORS) - station metadata is small and statewide
// (~100 CO stations) so it's fetched whole, unlike the land-ownership layer which is tiled
// by viewport. Depth readings lag a day or so, so we pull the last week per station and use
// whichever is the most recent actual value, rather than assuming "today" has posted yet.
const SNOTEL_STATIONS_URL = `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/stations?stationTriplets=*:CO:SNTL,*:OR:SNTL&activeOnly=true`;
const SNOTEL_DATA_URL = `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=*:CO:SNTL,*:OR:SNTL&elements=SNWD&duration=DAILY&beginDate=-7&endDate=0&returnFlags=false`;
let snotelStations = null;   // cached station metadata (triplet -> {name, lat, lon, elevation, ...})
let snotelRefreshTimer = null;

async function fetchSnotelStations() {
  if (snotelStations) return snotelStations;
  const r = await fetch(SNOTEL_STATIONS_URL);
  if (!r.ok) throw new Error(`station list request failed (${r.status})`);
  const list = await r.json();
  snotelStations = {};
  for (const s of list) snotelStations[s.stationTriplet] = s;
  return snotelStations;
}

async function refreshSnotel() {
  $('snotelNote').textContent = 'Loading SNOTEL stations...';
  if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.set({id:'snow-stations',label:'Snow stations',phase:'fetching'});
  try {
    const stations = await fetchSnotelStations();
    const r = await fetch(SNOTEL_DATA_URL);
    if (!r.ok) throw new Error(`snow depth request failed (${r.status})`);
    const rows = await r.json();
    const features = [];
    for (const row of rows) {
      const st = stations[row.stationTriplet];
      if (!st) continue;
      const series = (row.data && row.data[0] && row.data[0].values) || [];
      let latest = null;
      for (let i = series.length - 1; i >= 0; i--) {
        if (series[i].value !== null && series[i].value !== undefined) { latest = series[i]; break; }
      }
      if (!latest) continue;  // station reporting nothing recently - leave it off the map
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [st.longitude, st.latitude] },
        properties: {
          name: st.name, elevation: st.elevation, stationId: st.stationId,
          depth_in: latest.value, asof: latest.date
        }
      });
    }
    map.getSource('snotel').setData({ type: 'FeatureCollection', features });
    $('snotelNote').textContent = features.length
      ? `${features.length} of ${Object.keys(stations).length} Colorado and Oregon SNOTEL stations reporting. Click a dot for details.`
      : 'No current SNOTEL readings available right now.';
    if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.finish('snow-stations');
  } catch (e) {
    if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.set({id:'snow-stations',label:'Snow stations',phase:'error',message:'Could not load this station layer.'});
    console.error('SNOTEL fetch failed', e);
    $('snotelNote').textContent = 'Could not load SNOTEL data: ' + e.message;
  }
}

// ---- NWS weather stations ----
// api.weather.gov's full CO station list is 2,000+, almost all crowd-sourced mesonet
// sensors with cryptic IDs and no individual public forecast page. We only show the
// official ICAO-coded (K***) airport/ASOS stations - a few dozen, each with a real name
// and a genuine forecast. The station list itself barely changes, so it's fetched once
// and cached; today's forecast is fetched lazily per station, on click.
const WX_STATIONS_URLS = ['CO','OR'].map(state=>`https://api.weather.gov/stations?state=${state}&limit=500`);
let wxStations = null;  // cached: array of {id, name, lat, lon, elevation}

async function fetchWxStations() {
  if (wxStations) return wxStations;
  const stations = [];
  await Promise.all(WX_STATIONS_URLS.map(async initial=>{
  let url = initial;
  let pages = 0;
  while (url && pages < 10) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`station list request failed (${r.status})`);
    const j = await r.json();
    if (!j.features || !j.features.length) break;
    for (const f of j.features) {
      if (!/^K[A-Z]{3}$/.test(f.properties.stationIdentifier)) continue;
      stations.push({
        id: f.properties.stationIdentifier,
        name: f.properties.name,
        lon: f.geometry.coordinates[0],
        lat: f.geometry.coordinates[1],
        elevation: f.properties.elevation ? f.properties.elevation.value : null
      });
    }
    pages++;
    url = j.pagination && j.pagination.next;
  }
  }));
  wxStations = stations;
  return stations;
}

async function refreshWx() {
  $('wxNote').textContent = 'Loading weather stations...';
  if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.set({id:'weather-stations',label:'Weather stations',phase:'fetching'});
  try {
    const stations = await fetchWxStations();
    const features = stations.map(st => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [st.lon, st.lat] },
      properties: st
    }));
    map.getSource('wx').setData({ type: 'FeatureCollection', features });
    $('wxNote').textContent = `${features.length} official NWS airport/ASOS stations in Colorado and Oregon. Click one for today's forecast.`;
    if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.finish('weather-stations');
  } catch (e) {
    if(typeof LayerLoadProgress!=='undefined')LayerLoadProgress.set({id:'weather-stations',label:'Weather stations',phase:'error',message:'Could not load this station layer.'});
    console.error('Weather station fetch failed', e);
    $('wxNote').textContent = 'Could not load weather stations: ' + e.message;
  }
}

// Broadcast-tower icon, drawn directly on a canvas (no external image/SVG needed) and
// registered once via map.addImage so the symbol layer can reference it by name.
function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function buildWxIcon() {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  roundRectPath(ctx, 2, 2, size - 4, size - 4, 10);
  ctx.fillStyle = '#eef1f4';
  ctx.fill();
  ctx.strokeStyle = '#c7ccd2';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const cx = size / 2, boxY = 15, boxSize = 8;
  ctx.strokeStyle = '#1a1f26';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // pole
  ctx.beginPath();
  ctx.moveTo(cx, size - 9);
  ctx.lineTo(cx, boxY + boxSize);
  ctx.stroke();
  // base feet
  ctx.beginPath();
  ctx.moveTo(cx - 5, size - 9);
  ctx.lineTo(cx + 5, size - 9);
  ctx.stroke();
  // antenna box
  ctx.strokeRect(cx - boxSize / 2, boxY, boxSize, boxSize);
  // signal arcs - two concentric brackets on each side of the antenna box
  const boxCy = boxY + boxSize / 2;
  ctx.lineWidth = 2;
  [7, 11].forEach(radius => {
    ctx.beginPath();
    ctx.arc(cx, boxCy, radius, -Math.PI / 3, Math.PI / 3);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, boxCy, radius, Math.PI - Math.PI / 3, Math.PI + Math.PI / 3);
    ctx.stroke();
  });

  return ctx.getImageData(0, 0, size, size);
}

// NASA GIBS imagery is published a few hours after capture, so "today" can have gaps -
// yesterday (UTC) is reliably available. Recomputed on a timer so a tab left open overnight
// rolls over to the new day's imagery without needing a page reload.
const emptyData=()=>({type:'FeatureCollection',features:[]});
const map = new MapDataStore({center:BCRegions.current.center,zoom:BCRegions.current.zoom,
  sources:Object.fromEntries(['danger','peaks','publicLand','privateLand','blmShade','snotel','wx'].map(id=>[id,{type:'geojson',data:emptyData()}])),
  layers:[{id:'danger-fill',paint:{'fill-opacity':.15}},{id:'danger-line'},{id:'danger-label'},
    {id:'public-land-line',layout:{visibility:'none'}},{id:'private-land-line',layout:{visibility:'none'}},
    {id:'snotel-points',layout:{visibility:'none'}},{id:'wx-points',layout:{visibility:'none'}}]
});
window.bcPeaksData=BCRegions.collection('peaks',fc=>map.getSource('peaks')?.setData(fc));

const $ = id => document.getElementById(id);

// Live-view tracking for auto-refresh: the server re-pulls CAIC in the background, and while
// the user is looking at today's forecast the page picks up new data on its own.
let liveDay = null;        // the day the server reported for the live (today) forecast
let viewingLive = true;    // false while browsing a past date from the date picker
let forecastRequest = 0;
let lastFetchedAt = null;  // server fetch time of the data currently on the map

async function loadDay(day, { silent = false } = {}) {
  const live = !day || day === liveDay,request=++forecastRequest;
  try {
  if (!silent) $('status').textContent = 'Loading forecast...';
  await BCRegions.forecast(live?null:day,fc=>{
  if(request!==forecastRequest)return;
  if (fc.error) { if (!silent) $('status').textContent = 'Error: ' + fc.error; return; }
  viewingLive = live;
  if (live) liveDay = fc.day;
  if (silent && fc.fetched_at && fc.fetched_at === lastFetchedAt) return;  // nothing new
  lastFetchedAt = fc.fetched_at || null;
  map.getSource('danger').setData(fc);
  prepareZones(fc);
  document.dispatchEvent(new CustomEvent('forecast-updated', { detail:fc }));
  rebuildSlopes();
  const rated = fc.features.filter(f => +f.properties.danger_level > 0).length;
  $('day').value = fc.day;
  $('status').textContent = fc.features.length
    ? `${fc.features.length} zones, ${rated} rated (${fc.day})`
    : `No saved forecast for ${fc.day}. History only exists for days the server has run.`;
  if (!rated && fc.features.length) $('status').textContent += ' - unrated zones are not slope-shaded.';
  if (live && fc.fetched_at) {
    $('status').textContent += ' · auto-refreshes';
  }
  const b = $('banner');
  if (fc.demo) { b.textContent = 'DEMO DATA - not a real forecast'; b.style.display = 'block'; }
  else if (fc.stale) {
    b.textContent = fc.warnings?.join(' ') || 'Some regional forecasts are out of date. Check the source date for each zone.';
    b.style.display = 'block';
  }
  else if (fc.features.length && !rated) {
    b.textContent = 'No zones currently rated (likely off-season or forecasts not yet published)';
    b.style.display = 'block';
  } else if (fc.warnings?.length) { b.textContent=fc.warnings.join(' ');b.style.display='block'; } else b.style.display = 'none';
  });
  } catch (err) {
    console.error(err);
    if (silent) return;  // background refresh: keep showing the last good data
    const net = err instanceof TypeError;   // fetch() itself failed: server unreachable
    $('status').textContent = net
      ? 'Cannot reach the server at ' + location.origin + '. Is python3 server.py still running in Terminal? Open this page from http://localhost:8000.'
      : 'Could not load forecast: ' + (err && err.message ? err.message : err);
  }
}

// ---- aspect / elevation rose (same rule as the map shading) ----
function rose(model) {
  const size = 240, c = size/2, rOuter = 100, ringW = 30, gap = 2;
  const pt = (r, deg) => { const a = (deg-90)*Math.PI/180; return [c + r*Math.cos(a), c + r*Math.sin(a)]; };
  let svg = `<svg viewBox="0 0 ${size} ${size}" width="100%" role="img" aria-label="Aspect and elevation danger rose">`;
  BANDS.forEach((band, bi) => {
    const r1 = rOuter - bi*ringW, r0 = r1 - ringW + gap;
    ASPECTS.forEach((asp, ai) => {
      const a0 = ai*45 - 22.5 + 1, a1 = ai*45 + 22.5 - 1;
      const [x0,y0] = pt(r1,a0), [x1,y1] = pt(r1,a1), [x2,y2] = pt(r0,a1), [x3,y3] = pt(r0,a0);
      const k = ai*3 + bi, lvl = model.levels[k], prob = model.isProb[k];
      svg += `<path d="M${x0},${y0} A${r1},${r1} 0 0 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 0 0 ${x3},${y3} Z"
        fill="${COLORS[lvl] || 'none'}" fill-opacity="${prob ? 1 : 0.6}" stroke="${prob ? '#000' : 'currentColor'}"
        stroke-opacity="${prob ? 1 : 0.35}" stroke-width="${prob ? 2 : 1}"><title>${asp} ${band}: ${NAMES[lvl] || 'n/a'}${prob ? ' (avalanche problem)' : ''}</title></path>`;
    });
  });
  ['N','E','S','W'].forEach((t,i) => { const [x,y] = pt(rOuter+12, i*90);
    svg += `<text x="${x}" y="${y}" font-size="12" text-anchor="middle" dominant-baseline="middle" fill="currentColor">${t}</text>`; });
  return svg + '</svg>';
}

function badge(l) {
  const bg = COLORS[l] || NOCOLOR, fg = (l===2 || !COLORS[l]) ? '#111' : '#fff';
  return `<span class="badge" style="background:${bg};color:${fg}">${l>0 ? l + ' ' : ''}${NAMES[l] ?? 'No rating'}</span>`;
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

function openDetailPanel() {
  const version=MapUI.open('detail');
  $('detail').scrollTop = 0;
  if (IS_PHONE()) setControlsCollapsed(true);
  return version;
}
function positionDetailPanel() {}

function showDetail(p) {
  const bands = typeof p.bands === 'string' ? JSON.parse(p.bands) : p.bands;
  const problems = typeof p.problems === 'string' ? JSON.parse(p.problems) : (p.problems || []);
  let h = `<h2>${esc(p.name)}</h2><div>${badge(+p.danger_level)}</div>`;
  if (bands) h += `<table class="bands"><tr><td>Above treeline</td><td>${badge(bands.above)}</td></tr>
      <tr><td>Near treeline</td><td>${badge(bands.near)}</td></tr>
      <tr><td>Below treeline</td><td>${badge(bands.below)}</td></tr></table>`;
  const model = buildZoneModel(p);
  if (model) {
    h += `<div style="margin-top:8px">${rose(model)}</div>
          <div class="small">Same colors as the slope shading. Outer ring = above treeline, middle = near, inner = below. Bold outlines = aspects/elevations named in an avalanche problem; the others are shown one level lower.</div>`;
  }
  if (problems.length) {
    problems.forEach(pr => h += `<div class="prob"><b>${esc(pr.name)}</b>
      <div class="small">Likelihood: ${esc(pr.likelihood ?? 'n/a')} &middot; Size: ${esc([].concat(pr.size||[]).join('-') || 'n/a')}</div></div>`);
  } else h += `<div class="small" style="margin-top:8px">No avalanche problem details for this zone/date.</div>`;
  if (p.bottom_line) h += `<div class="prob"><b>Bottom line</b><div class="small forecast-copy">${esc(p.bottom_line_text || p.bottom_line)}</div></div>`;
  if (p.link) h += `<div class="prob"><a href="${esc(p.link)}" target="_blank" rel="noopener">Full regional forecast</a></div>`;
  $('detailBody').innerHTML = h;
  openDetailPanel();
  positionDetailPanel();
}

function showSnotelDetail(p) {
  const h = `<h2>${esc(p.name)}</h2>
    <div class="small">Elevation: ${Math.round(p.elevation).toLocaleString()} ft &middot; SNOTEL station ${esc(p.stationId)}</div>
    <div style="margin-top:8px;font-size:22px;font-weight:700">${p.depth_in}&quot; snow depth</div>
    <div class="small" style="margin-top:2px">As of ${esc(p.asof)}</div>
    <div class="prob"><a href="https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=${encodeURIComponent(p.stationId)}" target="_blank" rel="noopener">Station page (NRCS)</a></div>`;
  $('detailBody').innerHTML = h;
  openDetailPanel();
  positionDetailPanel();
}

async function showWeatherDetail(p) {
  const mapClickUrl = `https://forecast.weather.gov/MapClick.php?lat=${p.lat}&lon=${p.lon}`;
  const elevFt = p.elevation != null ? Math.round(p.elevation * 3.28084).toLocaleString() + ' ft' : null;
  $('detailBody').innerHTML = `<h2>${esc(p.name)}</h2>
    <div class="small">Station ${esc(p.id)}${elevFt ? ' &middot; ' + elevFt : ''}</div>
    <div class="small" style="margin-top:8px">Loading today's forecast...</div>`;
  const detailVersion=openDetailPanel();
  positionDetailPanel();
  try {
    const pr = await fetch(`https://api.weather.gov/points/${p.lat},${p.lon}`);
    if (!pr.ok) throw new Error(`points request failed (${pr.status})`);
    const pj = await pr.json();
    const fr = await fetch(pj.properties.forecast);
    if (!fr.ok) throw new Error(`forecast request failed (${fr.status})`);
    const fj = await fr.json();
    const period = fj.properties.periods[0];
    const h = `<h2>${esc(p.name)}</h2>
      <div class="small">Station ${esc(p.id)}${elevFt ? ' &middot; ' + elevFt : ''}</div>
      <div style="margin-top:8px;font-size:22px;font-weight:700">${period.temperature}&deg;${esc(period.temperatureUnit)} &middot; ${esc(period.shortForecast)}</div>
      <div class="small" style="margin-top:4px">${esc(period.name)}</div>
      <table class="bands" style="margin-top:8px">
        <tr><td>Wind speed</td><td>${esc(period.windSpeed || 'n/a')}</td></tr>
        <tr><td>Wind direction</td><td>${esc(period.windDirection || 'n/a')}</td></tr>
      </table>
      <div class="small" style="margin-top:8px">${esc(period.detailedForecast)}</div>
      <div class="prob"><a href="${esc(mapClickUrl)}" target="_blank" rel="noopener">Full forecast (NWS)</a></div>`;
    if(MapUI.state.version!==detailVersion)return;
    $('detailBody').innerHTML = h;
    positionDetailPanel();
  } catch (e) {
    if(MapUI.state.version!==detailVersion)return;
    console.error('Weather station forecast fetch failed', e);
    $('detailBody').innerHTML += `<div class="small" style="margin-top:8px;color:#b00">Could not load forecast: ${esc(e.message)}</div>`;
    positionDetailPanel();
  }
}

// ---- interactions ----
map.on('style.load', async () => {
  await loadDay();
  Promise.allSettled(BCRegions.all.map(r=>fetch('/api/days?region='+r.id).then(r=>r.json()))).then(results=>{const days=results.flatMap(r=>r.status==='fulfilled'&&Array.isArray(r.value)?r.value:[]).sort();if(days.length)$('day').min=days[0];});
  map.addImage('wx-icon', buildWxIcon());
});
map.on('moveend', refreshLandLayers);
function tileXYForLngLat(z, lng, lat) {
  const n = Math.pow(2, z), r = lat * Math.PI / 180;
  const x = (lng + 180) / 360 * n;
  const y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
  const tx = Math.floor(x), ty = Math.floor(y);
  return [tx, ty, (x - tx) * 256, (y - ty) * 256];
}
const IS_TOUCH = window.matchMedia('(hover: none)').matches;
const IS_PHONE = () => window.matchMedia('(max-width: 700px)').matches;
const READ_HINT = IS_TOUCH ? 'Tap the map to read the angle.' : 'Move over the map to read the angle.';
let lastHoverT = 0;
async function readSlopeAt(e) {
  const z = Math.min(14, Math.max(8, Math.round(map.getZoom())));
  const [tx, ty, px, py] = tileXYForLngLat(z, e.lngLat.lng, e.lngLat.lat);
  const elev = await fetchElevTile(z,tx,ty);
  if (!elev) { $('slopeReadout').textContent = 'Loading terrain for this spot...'; return; }
  const x = Math.min(255, Math.max(0, Math.round(px))), y = Math.min(255, Math.max(0, Math.round(py)));
  const res = 40075016.686 * Math.cos(e.lngLat.lat * Math.PI / 180) / (256 * Math.pow(2, z));
  const xl = x > 0 ? x - 1 : 0, xr = x < 255 ? x + 1 : 255, yu = y > 0 ? y - 1 : 0, yd = y < 255 ? y + 1 : 255;
  const gx = (elev[y * 256 + xr] - elev[y * 256 + xl]) / ((xr - xl) * res);
  const gy = (elev[yu * 256 + x] - elev[yd * 256 + x]) / ((yd - yu) * res);
  const deg = Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI;
  const az = ((Math.atan2(-gx, -gy) * 180 / Math.PI) + 360) % 360;
  const ai = Math.round(az / 45) % 8;
  $('slopeReadout').textContent = `Slope: ${deg.toFixed(0)}°, ${ASPECTS[ai]} aspect (approx, from terrain data)`;
}
map.on('mouseleave', () => {
  if ($('slopeAngleOn').checked && !IS_TOUCH) $('slopeReadout').textContent = READ_HINT;
});
const updateCompass = () => { $('dial').style.transform = `rotate(${-map.getBearing()}deg)`; };
map.on('rotate', updateCompass);
map.on('load', updateCompass);
const resetNorth = () => map.easeTo({ bearing:0, duration:400 });
$('compass').onclick = resetNorth;
$('compass').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); resetNorth(); } };
// ---- peak search ----
let allPeaks = [];
window.bcPeaksData.then(fc => {
  if (!fc || !fc.features) return;
  allPeaks = fc.features.map(f => ({
    name: f.properties.name, ele_ft: f.properties.ele_ft,
    lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1]
  }));
}).catch(() => {});

function uniquePlaceResults(list){
  const seen=new Set(),areas=[];return list.filter(p=>{const coordinates=p.feature?.geometry?.coordinates?.slice(0,2)||[p.lon,p.lat],name=p.name.toLowerCase().replace(/\bmt\.?\s/g,'mount ').replace(/[^a-z0-9]+/g,' ').trim(),kind=p.feature?.properties?.category,key=name+'/'+coordinates.join(',');if(seen.has(key))return false;if(['destination','resort'].includes(kind)){if(areas.some(a=>a.name===name&&RouteEngine.meters(a.coordinates,coordinates)<1500))return false;areas.push({name,coordinates});}seen.add(key);return true;}).slice(0,25);
}
function searchPeaks(q) {
  q = q.trim().toLowerCase();
  if (!q) return (window.RecentPlaces?.list()||[]).map(({feature})=>({name:feature.properties.name,feature,subtitle:'Recent place',onSelect:()=>document.dispatchEvent(new CustomEvent('open-recent-place',{detail:feature}))}));
  const extras = [...(window.bcSavedResults?.(q)||[]),...(window.bcSearchPlaces?window.bcSearchPlaces(q):[]),...(window.bcSearchAgencyPlaces?window.bcSearchAgencyPlaces(q):[])];
  const starts = [], contains = [];
  for (const p of allPeaks) {
    const n = p.name.toLowerCase();
    if (n.startsWith(q)) starts.push(p); else if (n.includes(q)) contains.push(p);
  }
  starts.sort((a, b) => (b.ele_ft || 0) - (a.ele_ft || 0));
  contains.sort((a, b) => (b.ele_ft || 0) - (a.ele_ft || 0));
  return uniquePlaceResults(extras.concat(starts,contains));
}
function renderPeakResults(list,page=0) {
  const box = $('peakResults');
  if (!list.length && ($('peakSearchInput').value.trim()||!window.RecentPlaces?.queries().length)) {
    box.innerHTML = $('peakSearchInput').value.trim() ? '<div class="empty">'+(placeSearchPending?'Searching mapped places…':'No matching places found.')+'</div>' : '';
    box.style.display = $('peakSearchInput').value.trim() ? 'block' : 'none';
    return;
  }
  peakPage=Math.max(0,Math.min(Math.ceil(list.length/4)-1,page));
  box.innerHTML=list.slice(peakPage*4,peakPage*4+4).map((p,offset)=>{const i=peakPage*4+offset;
    const kind=p.feature?.properties?.category,icon=kind==='zone'?'shield':kind==='parking'?'parking':kind==='trailhead'?'trailhead':kind==='trail'?'route':'mountain',tone=kind==='zone'?'zone':kind==='destination'?'area':'';
    const subtitle=p.subtitle||(p.ele_ft?p.ele_ft.toLocaleString()+' ft · Peak':'Peak');
    return `<div class="search-result-row"><button type="button" class="item" data-i="${i}"><span class="result-symbol ${tone}">${p.feature&&kind!=='zone'?categoryBadgeHTML(p.feature.properties,23):uiIcon(icon)}</span><span class="result-copy"><span class="result-name">${esc(p.name)}</span><span class="el">${esc(subtitle)}</span></span></button><button class="result-actions-trigger" data-i="${i}" aria-label="Actions for ${esc(p.name)}" aria-haspopup="menu" aria-expanded="false">${uiIcon('more')}</button></div>`;
  }).join('');
  box.style.display='block';
  if(list.length>4){const nav=document.createElement('nav');nav.className='click-pagination search-pagination';nav.setAttribute('aria-label','Search results pages');const back=document.createElement('button'),next=document.createElement('button'),info=document.createElement('span');back.textContent='Previous';next.textContent='Next';back.disabled=peakPage===0;next.disabled=(peakPage+1)*4>=list.length;info.textContent=(peakPage+1)+' / '+Math.ceil(list.length/4);nav.append(back,info,next);box.append(nav);back.onclick=e=>{e.stopPropagation();peakActive=Math.max(0,(peakPage-1)*4);renderPeakResults(list,peakPage-1);};next.onclick=e=>{e.stopPropagation();peakActive=(peakPage+1)*4;renderPeakResults(list,peakPage+1);};}
  box.querySelectorAll('.item').forEach(el=>el.onclick=()=>selectPeak(list[+el.dataset.i]));
  if(!$('peakSearchInput').value.trim()&&window.RecentPlaces){
    const recent=document.createElement('div');recent.className='search-recall';
    for(const q of RecentPlaces.queries().slice(0,3)){
      const b=document.createElement('button');b.textContent='↺ '+q;
      b.onclick=()=>{const input=$('peakSearchInput');input.value=q;input.focus();input.dispatchEvent(new Event('input'));};recent.append(b);
    }
    const clear=document.createElement('button');clear.textContent='Clear history';clear.onclick=()=>{RecentPlaces.clear();peakResultsCache=[];renderPeakResults([]);};
    recent.append(clear);box.prepend(recent);
  }
  function act(action,p){
    window.RecentPlaces?.remember($('peakSearchInput').value);
    const feature=p.feature||{type:'Feature',geometry:{type:'Point',coordinates:[p.lon,p.lat]},properties:{id:'peak-'+p.lon+'-'+p.lat,name:p.name,category:'peak',ele_ft:p.ele_ft,source:'OpenStreetMap contributors',source_url:'https://www.openstreetmap.org/'}};
    box.style.display='none';$('peakSearchInput').blur();document.dispatchEvent(new CustomEvent('search-action',{detail:{action,feature}}));
  }
  box.querySelectorAll('.result-actions-trigger').forEach(button=>button.onclick=e=>{e.stopPropagation();const p=list[+button.dataset.i];openActionMenu(button,[
    {label:'Create route',icon:'route',tone:'route',onSelect:()=>act('route',p)},
    {label:'Add waypoint',icon:'plus',tone:'waypoint',onSelect:()=>act('waypoint',p)},
    {label:'Save pin',icon:'pin',tone:'save',onSelect:()=>act('save',p)}
  ]);});

}
function selectPeak(p) {
  window.RecentPlaces?.remember($('peakSearchInput').value);
  if (p.onSelect) { p.onSelect(); $('peakSearchInput').value=p.name; $('peakResults').style.display='none';$('peakSearchInput').blur(); return; }
  map.flyTo({ center: [p.lon, p.lat], zoom: 13.5, essential: true });
  document.dispatchEvent(new CustomEvent('peak-selected', { detail:p }));
  $('peakSearchInput').value = p.name;
  $('peakResults').style.display = 'none';
  $('peakSearchInput').blur();   // dismiss the phone keyboard
}
let peakResultsCache = [],peakActive=0,peakPage=0,placeSearchPending=false;
$('peakSearchInput').addEventListener('focus',()=>{if(!$('peakSearchInput').value.trim()){peakResultsCache=searchPeaks('');peakActive=0;renderPeakResults(peakResultsCache);}});
let reportSearchTimer,reportSearchController;
$('peakSearchInput').oninput = e => {
  const query=e.target.value.trim();peakActive=0;placeSearchPending=Boolean(query&&(window.bcSearchReports||window.bcSearchCpw));peakResultsCache=searchPeaks(query);renderPeakResults(peakResultsCache);
  clearTimeout(reportSearchTimer);reportSearchController?.abort();
  if((!window.bcSearchReports&&!window.bcSearchCpw)||!query)return;
  reportSearchController=new AbortController();const controller=reportSearchController;
  reportSearchTimer=setTimeout(async()=>{try{
    const saved=(await Promise.all([window.bcSearchReports?.(query,controller.signal).catch(()=>[])||[],window.bcSearchCpw?.(query,controller.signal).catch(()=>[])||[]])).flat();
    if(controller.signal.aborted||$('peakSearchInput').value.trim()!==query||document.activeElement!==$('peakSearchInput'))return;
    peakResultsCache=uniquePlaceResults([...searchPeaks(query),...saved]);renderPeakResults(peakResultsCache);
  }catch(error){if(error.name!=='AbortError')console.warn('Saved place search unavailable');}},100);
};
$('peakSearchInput').onkeydown = e => {
  if(['ArrowDown','ArrowUp'].includes(e.key)&&peakResultsCache.length){e.preventDefault();peakActive=(peakActive+(e.key==='ArrowDown'?1:-1)+peakResultsCache.length)%peakResultsCache.length;renderPeakResults(peakResultsCache,Math.floor(peakActive/4));[...$('peakResults').querySelectorAll('.item')].forEach(el=>el.classList.toggle('active',+el.dataset.i===peakActive));}
  if (e.key === 'Enter' && peakResultsCache.length) selectPeak(peakResultsCache[peakActive]);
  if (e.key === 'Escape') { $('peakResults').style.display = 'none'; e.target.blur(); }
};
document.addEventListener('click', e => {
  if (!$('peakSearch').contains(e.target)) $('peakResults').style.display = 'none';
});

$('closeDetail').onclick = () => MapUI.close();
window.addEventListener('resize', () => { if ($('detail').style.display === 'block') positionDetailPanel(); });
$('day').onchange = e => loadDay(e.target.value);
// Auto-refresh the live forecast while it's on screen (server refreshes from CAIC every 30 min).
function refreshLive() { if (viewingLive && !document.hidden) loadDay(null, { silent: true }); }
setInterval(refreshLive, 10 * 60 * 1000);
document.addEventListener('visibilitychange', refreshLive);  // e.g. reopening the app on a phone
$('op').oninput = e => map.setPaintProperty('danger-fill', 'fill-opacity', +e.target.value);
$('slopeOn').onchange = rebuildSlopes;
$('slopeOp').oninput = e => { if (map.getLayer('avy')) map.setPaintProperty('avy', 'raster-opacity', +e.target.value); };
let _t; const later = () => { clearTimeout(_t); _t = setTimeout(rebuildSlopes, 300); };
$('minSlope').oninput = e => { $('minSlopeV').textContent = e.target.value; later(); };
$('slopeAngleOn').onchange = () => {
  rebuildSlopeAngle();
  const on = $('slopeAngleOn').checked;
  $('slopeAngleLegend').style.display = on ? 'block' : 'none';
  $('slopeReadout').textContent = on
    ? READ_HINT
    : 'Turn on slope angle shading, then ' + READ_HINT.toLowerCase();
};
$('slopeAngleOp').oninput = e => { if (map.getLayer('slopeangle')) map.setPaintProperty('slopeangle', 'raster-opacity', +e.target.value); };
for(const id of ['publicLandOn','privateLandOn','blmShadeOn'])$(id).onchange=()=>{refreshLandLayers(true);};
$('snotelOn').onchange = () => {
  const on = $('snotelOn').checked;
  map.setLayoutProperty('snotel-points', 'visibility', on ? 'visible' : 'none');
  $('snotelLegend').style.display = on ? 'block' : 'none';
  if (on) {
    refreshSnotel();
    if (!snotelRefreshTimer) snotelRefreshTimer = setInterval(refreshSnotel, 30 * 60 * 1000);
  } else {
    $('snotelNote').textContent = 'USDA/NRCS SNOTEL stations, current snow depth. Click a dot for station details.';
  }
};
$('wxOn').onchange = () => {
  const on = $('wxOn').checked;
  map.setLayoutProperty('wx-points', 'visibility', on ? 'visible' : 'none');
  if (on) {
    refreshWx();
  } else {
    $('wxNote').textContent = "NWS official airport/ASOS stations. Click a station for today's forecast.";
  }
};
function wireSectionToggle(toggleId, bodyId, label) {
  const btn = $(toggleId), body = $(bodyId);
  btn.onclick = () => {
    const collapsed = body.classList.toggle('collapsed');
    btn.textContent = collapsed ? '+' : '\u2212';
    const title = (collapsed ? 'Expand ' : 'Collapse ') + label;
    btn.title = title;
    btn.setAttribute('aria-label', title);
  };
}
wireSectionToggle('slopeAngleSectionToggle', 'slopeAngleSectionBody', 'slope angle shading');
wireSectionToggle('landSectionToggle', 'landSectionBody', 'land ownership');
wireSectionToggle('snotelSectionToggle', 'snotelSectionBody', 'snow depth');
wireSectionToggle('wxSectionToggle', 'wxSectionBody', 'weather stations');

// ---- Historical weather data (double-click an area on the map) ----
const WX_ICON_PATHS = {
  newSnow: '<path d="M12 2v20M4.5 7l15 10M19.5 7l-15 10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/>',
  snowDepth: '<path d="M12 21V5m0 0l-3 3m3-3l3 3M8 21h8M9 9h2M9 13h2M9 17h2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  temp: '<path d="M11 14.3V5a2 2 0 1 1 4 0v9.3a4 4 0 1 1-4 0Z" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="13" cy="17" r="1.3" fill="currentColor"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.6-7.96A5 5 0 0 1 16 8.1 4.5 4.5 0 0 1 17.5 18H7Z" stroke="currentColor" stroke-width="1.6" fill="none"/>',
  windSpeed: '<path d="M3 8h11a2.5 2.5 0 1 0-2.5-2.5M3 12h15a2.5 2.5 0 1 1-2.5 2.5M3 16h8a2 2 0 1 1-2 2" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
  windGust: '<path d="M4 16a8 8 0 1 1 16 0M12 16l4.3-5.3" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/><circle cx="12" cy="16" r="1.3" fill="currentColor"/>',
  windDir: '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M12 6.5l2.3 5.5L20 14l-5.7 2-2.3 5.5-2.3-5.5L4 14l5.7-2Z" fill="currentColor"/>',
  precip: '<path d="M12 3s6 7.3 6 11.3A6 6 0 1 1 6 14.3C6 10.3 12 3 12 3Z" stroke="currentColor" stroke-width="1.6" fill="none"/>'
};
const WX_METRIC_COLORS = {
  snowDepth:'#2a78d6', windGust:'#eb6834', newSnow:'#1baf7a', windSpeed:'#eda100',
  cloud:'#e87ba4', precip:'#008300', windDir:'#6250d6', temp:'#e34948'
};
const WX_METRIC_TITLES = {
  snowDepth:'Snow depth', newSnow:'New snowfall', windSpeed:'Wind speed', windGust:'Wind gust',
  cloud:'Cloud coverage', precip:'Precipitation', windDir:'Wind direction', temp:'Temperature'
};
function wxIcon(name, color) {
  return `<svg class="wxIcon" viewBox="0 0 24 24" style="color:${color}">${WX_ICON_PATHS[name]}</svg>`;
}
function wxCard(iconName, statHtml, subHtml, bodyHtml) {
  return `<div class="wxCard">
    <div class="wxCardHead">${wxIcon(iconName, WX_METRIC_COLORS[iconName])}<h3>${esc(WX_METRIC_TITLES[iconName])}</h3></div>
    ${statHtml ? `<div class="wxStat">${statHtml}</div>` : ''}
    ${subHtml ? `<div class="wxStatSub">${subHtml}</div>` : ''}
    ${bodyHtml}
  </div>`;
}

function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.8, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function degToCompass(deg) {
  if (deg == null || isNaN(deg)) return null;
  const dirs = ['N','NE','E','SE','S','SW','W','NW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}
function cloudAmountToPct(amount) {
  const map = { SKC:0, CLR:0, FEW:25, SCT:50, BKN:75, OVC:100, VV:100 };
  return amount in map ? map[amount] : null;
}
function circularMeanDeg(degs) {
  const rad = Math.PI / 180;
  let sx = 0, sy = 0, n = 0;
  for (const d of degs) { if (d == null || isNaN(d)) continue; sx += Math.cos(d * rad); sy += Math.sin(d * rad); n++; }
  if (!n) return null;
  const deg = Math.atan2(sy / n, sx / n) / rad;
  return ((deg % 360) + 360) % 360;
}
function fmtMonthDay(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return (d.getMonth() + 1) + '/' + d.getDate();
}
function sumKey(rows, key) {
  const vals = rows.map(r => r[key]).filter(v => v != null && !isNaN(v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
}
function avgKey(rows, key) {
  const vals = rows.map(r => r[key]).filter(v => v != null && !isNaN(v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
function maxKey(rows, key) {
  const vals = rows.map(r => r[key]).filter(v => v != null && !isNaN(v));
  return vals.length ? Math.max(...vals) : null;
}

// ---- lightweight hand-rolled SVG charts (no external chart library) ----
function svgLineChart(rows, key, opts) {
  opts = opts || {};
  const w = IS_PHONE() ? 420 : 780, h = 150, padL = 38, padR = 12, padT = 10, padB = 22;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const vals = rows.map(r => r[key]);
  const present = vals.filter(v => v != null && !isNaN(v));
  if (!present.length) return '<div class="wxEmpty">No data for this period.</div>';
  let lo = Math.min(...present), hi = Math.max(...present);
  if (lo === hi) { lo -= 1; hi += 1; }
  const padV = (hi - lo) * 0.12;
  lo -= padV; hi += padV;
  const n = rows.length;
  const x = i => padL + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  const y = v => padT + plotH - ((v - lo) / (hi - lo)) * plotH;
  let path = '', started = false, lastPt = null, firstIdx = -1;
  vals.forEach((v, i) => {
    if (v == null || isNaN(v)) { started = false; return; }
    if (firstIdx < 0) firstIdx = i;
    path += (started ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1) + ' ';
    started = true;
    lastPt = [x(i), y(v)];
  });
  let area = '';
  if (path && firstIdx >= 0 && lastPt) {
    area = `M${x(firstIdx).toFixed(1)},${y(lo).toFixed(1)} ${path.replace(/^M/, 'L')} L${lastPt[0].toFixed(1)},${y(lo).toFixed(1)} Z`;
  }
  const color = opts.color || '#2a78d6';
  const grid = [0, 0.5, 1].map(t => {
    const gy = padT + plotH * t;
    const val = hi - (hi - lo) * t;
    return `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${w - padR}" y2="${gy.toFixed(1)}" stroke="var(--line)" stroke-width="1"/>
      <text x="${padL - 6}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${Math.round(val)}</text>`;
  }).join('');
  const labelEvery = opts.labelEvery || Math.max(1, Math.ceil(n / 6));
  let xlabels = '';
  rows.forEach((r, i) => {
    if (i % labelEvery === 0 || i === n - 1) {
      xlabels += `<text x="${x(i).toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(opts.labelFn ? opts.labelFn(r, i) : fmtMonthDay(r.date))}</text>`;
    }
  });
  const endDot = lastPt ? `<circle cx="${lastPt[0].toFixed(1)}" cy="${lastPt[1].toFixed(1)}" r="4" fill="${color}" stroke="var(--bg)" stroke-width="2"/>` : '';
  return `<svg class="wxChart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">
    ${grid}
    <path d="${area}" fill="${color}" fill-opacity="0.1" stroke="none"/>
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${endDot}
    ${xlabels}
  </svg>`;
}
function svgBarChart(rows, key, opts) {
  opts = opts || {};
  const w = IS_PHONE() ? 420 : 780, h = 150, padL = 38, padR = 12, padT = 10, padB = 22;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const vals = rows.map(r => r[key]);
  const present = vals.filter(v => v != null && !isNaN(v));
  if (!present.length) return '<div class="wxEmpty">No data for this period.</div>';
  const hi = Math.max(0.0001, ...present.map(v => Math.abs(v)));
  const n = rows.length;
  const slot = plotW / n;
  const barW = Math.max(2, Math.min(24, slot - 2));
  const color = opts.color || '#2a78d6';
  let bars = '';
  vals.forEach((v, i) => {
    if (v == null || isNaN(v) || v <= 0) return;
    const bh = (v / hi) * plotH;
    const bx = padL + i * slot + (slot - barW) / 2;
    const by = padT + plotH - bh;
    bars += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, bh).toFixed(1)}" rx="3" fill="${color}"/>`;
  });
  const grid = [0, 0.5, 1].map(t => {
    const gy = padT + plotH * t;
    const val = hi - hi * t;
    return `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${w - padR}" y2="${gy.toFixed(1)}" stroke="var(--line)" stroke-width="1"/>
      <text x="${padL - 6}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${val.toFixed(1)}</text>`;
  }).join('');
  const labelEvery = opts.labelEvery || Math.max(1, Math.ceil(n / 6));
  let xlabels = '';
  rows.forEach((r, i) => {
    if (i % labelEvery === 0 || i === n - 1) {
      const cx = padL + i * slot + slot / 2;
      xlabels += `<text x="${cx.toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(opts.labelFn ? opts.labelFn(r, i) : fmtMonthDay(r.date))}</text>`;
    }
  });
  return `<svg class="wxChart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">${grid}${bars}${xlabels}</svg>`;
}
function svgDirectionRose(rows) {
  const dirs = ['N','NE','E','SE','S','SW','W','NW'];
  const counts = Object.fromEntries(dirs.map(d => [d, 0]));
  rows.forEach(r => { const c = degToCompass(r.windDirDeg); if (c) counts[c]++; });
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (!total) return '<div class="wxEmpty">No wind direction data for this period.</div>';
  const barRows = dirs.map(d => ({ date: d, value: counts[d] }));
  return svgBarChart(barRows, 'value', { color: WX_METRIC_COLORS.windDir, labelFn: r => r.date, labelEvery: 1 });
}
function dirChipRow(rows) {
  const chips = rows.filter(r => r.windDirDeg != null)
    .map(r => `<span class="wxChip">${esc(fmtMonthDay(r.date))}: ${esc(degToCompass(r.windDirDeg) || '-')}</span>`).join('');
  return chips ? `<div class="wxChipRow">${chips}</div>` : '<div class="wxEmpty">No wind direction data for this period.</div>';
}

// ---- data fetchers ----
async function fetchSnotelDaily(triplet, beginRel, endRel, elements) {
  const url = `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=${encodeURIComponent(triplet)}&elements=${elements}&duration=DAILY&beginDate=${beginRel}&endDate=${endRel}&returnFlags=false`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`SNOTEL data request failed (${r.status})`);
  const j = await r.json();
  const out = {};
  for (const series of (j[0] ? j[0].data : [])) {
    const m = new Map();
    for (const v of series.values) m.set(v.date, v.value);
    out[series.stationElement.elementCode] = m;
  }
  return out;
}
async function fetchNwsObsDaily(stationId, daysBack) {
  const end = new Date();
  const start = new Date(end.getTime() - daysBack * 24 * 3600 * 1000);
  const url = `https://api.weather.gov/stations/${stationId}/observations?start=${start.toISOString()}&end=${end.toISOString()}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`station observations request failed (${r.status})`);
  const j = await r.json();
  const byDate = new Map();
  for (const f of j.features) {
    const p = f.properties;
    if (!p.timestamp) continue;
    const date = new Date(p.timestamp).toLocaleDateString('en-CA', { timeZone: 'America/Denver' });
    if (!byDate.has(date)) byDate.set(date, { temps: [], winds: [], gusts: [], dirs: [], clouds: [] });
    const b = byDate.get(date);
    if (p.temperature && p.temperature.value != null) b.temps.push(p.temperature.value * 9 / 5 + 32);
    if (p.windSpeed && p.windSpeed.value != null) b.winds.push(p.windSpeed.value / 1.60934);
    if (p.windGust && p.windGust.value != null) b.gusts.push(p.windGust.value / 1.60934);
    if (p.windDirection && p.windDirection.value != null) b.dirs.push(p.windDirection.value);
    if (p.cloudLayers && p.cloudLayers.length) {
      const pcts = p.cloudLayers.map(l => cloudAmountToPct(l.amount)).filter(v => v != null);
      if (pcts.length) b.clouds.push(Math.max(...pcts));
    }
  }
  const rows = [];
  for (const [date, b] of byDate) {
    rows.push({
      date,
      temp: b.temps.length ? b.temps.reduce((a, c) => a + c, 0) / b.temps.length : null,
      tempMax: b.temps.length ? Math.max(...b.temps) : null,
      tempMin: b.temps.length ? Math.min(...b.temps) : null,
      windSpeed: b.winds.length ? b.winds.reduce((a, c) => a + c, 0) / b.winds.length : null,
      windGust: b.gusts.length ? Math.max(...b.gusts) : null,
      windDirDeg: circularMeanDeg(b.dirs),
      cloud: b.clouds.length ? b.clouds.reduce((a, c) => a + c, 0) / b.clouds.length : null
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return rows;
}
async function fetchNoaaDaily(lat, lng, startISO, endISO) {
  const url = `/api/noaa-wx?lat=${lat}&lon=${lng}&start=${startISO}&end=${endISO}`;
  const r = await fetch(url);
  if (r.status === 503) return { configured: false, data: [] };
  if (!r.ok) throw new Error(`NOAA request failed (${r.status})`);
  const j = await r.json();
  return { configured: true, station: j.station, data: j.data || [] };
}
function buildDateRange(beginRel, endRel) {
  const dates = [];
  const today = new Date();
  for (let i = beginRel; i <= endRel; i++) {
    const d = new Date(today.getTime() + i * 24 * 3600 * 1000);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

// ---- view state & orchestration ----
let historyCtx = {};
const HIST_RANGE_LABELS = { '7d': 'Previous 7 Days', month: 'This Month', '3mo': 'Past 3 Months', '6mo': 'Past 6 Months', trends: 'Historical Monthly Trends' };
const MONTH_ABBR = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

async function openHistoryView(lat, lng) {
  historyCtx = { lat, lng, snotel: null, wx: null, range: '7d' };
  $('historyView').classList.add('open');
  $('historyTitle').textContent = `Historical weather — ${lat.toFixed(3)}, ${lng.toFixed(3)}`;
  $('historyStations').textContent = 'Finding nearby stations…';
  $('historyContent').innerHTML = '<div class="wxLoading">Loading…</div>';
  try {
    const [snoStations, wxList] = await Promise.all([fetchSnotelStations(), fetchWxStations()]);
    let nearestSno = null, nearestSnoDist = Infinity;
    for (const triplet in snoStations) {
      const st = snoStations[triplet];
      const d = haversineMiles(lat, lng, st.latitude, st.longitude);
      if (d < nearestSnoDist) { nearestSnoDist = d; nearestSno = st; }
    }
    let nearestWx = null, nearestWxDist = Infinity;
    for (const st of wxList) {
      const d = haversineMiles(lat, lng, st.lat, st.lon);
      if (d < nearestWxDist) { nearestWxDist = d; nearestWx = st; }
    }
    historyCtx.snotel = nearestSno ? { triplet: nearestSno.stationTriplet, name: nearestSno.name, distance: nearestSnoDist } : null;
    historyCtx.wx = nearestWx ? { id: nearestWx.id, name: nearestWx.name, distance: nearestWxDist } : null;
    const parts = [];
    parts.push(historyCtx.snotel
      ? `Snow/precip/temp: ${esc(historyCtx.snotel.name)} SNOTEL (${nearestSnoDist.toFixed(1)} mi away)`
      : 'No SNOTEL station found nearby');
    if (historyCtx.wx) parts.push(`Wind/cloud (7-day): ${esc(historyCtx.wx.name)} (${nearestWxDist.toFixed(1)} mi away)`);
    $('historyStations').innerHTML = parts.join(' &middot; ');
  } catch (e) {
    console.error('Station lookup failed', e);
    $('historyStations').textContent = 'Could not find nearby stations: ' + e.message;
  }
  selectHistoryRange('7d');
}
function closeHistoryView() {
  $('historyView').classList.remove('open');
}

async function selectHistoryRange(range) {
  historyCtx.range = range;
  ['histTab7d','histTabMonth','histTab3mo','histTab6mo','histTabTrends'].forEach(id => {
    $(id).classList.toggle('on', $(id).dataset.range === range);
  });
  $('historyContent').innerHTML = '<div class="wxLoading">Loading ' + esc(HIST_RANGE_LABELS[range]) + '&hellip;</div>';
  try {
    if (range === 'trends') await renderHistoryTrends();
    else await renderHistoryRangeDays(range);
  } catch (e) {
    console.error('Historical data load failed', e);
    $('historyContent').innerHTML = `<div class="wxEmpty">Could not load historical data: ${esc(e.message)}</div>`;
  }
}

async function renderHistoryRangeDays(range) {
  const { snotel, wx, lat, lng } = historyCtx;
  const now = new Date();
  let beginRel;
  if (range === '7d') beginRel = -6;
  else if (range === 'month') beginRel = -(now.getDate() - 1);
  else if (range === '3mo') beginRel = -90;
  else beginRel = -183;

  const snotelData = snotel ? await fetchSnotelDaily(snotel.triplet, beginRel, 0, 'SNWD,PRCP,TAVG,TMAX,TMIN') : null;
  const dates = (snotelData && snotelData.SNWD && snotelData.SNWD.size) ? [...snotelData.SNWD.keys()].sort() : buildDateRange(beginRel, 0);

  const snotelByDate = new Map();
  if (snotelData) {
    for (const date of dates) {
      snotelByDate.set(date, {
        snowDepth: snotelData.SNWD ? (snotelData.SNWD.get(date) ?? null) : null,
        precip: snotelData.PRCP ? (snotelData.PRCP.get(date) ?? null) : null,
        snoTemp: snotelData.TAVG ? (snotelData.TAVG.get(date) ?? null) : null,
        snoTempMax: snotelData.TMAX ? (snotelData.TMAX.get(date) ?? null) : null,
        snoTempMin: snotelData.TMIN ? (snotelData.TMIN.get(date) ?? null) : null
      });
    }
  }
  let prevDepth = null;
  for (const date of dates) {
    const rec = snotelByDate.get(date);
    if (!rec) continue;
    const depth = rec.snowDepth;
    rec.newSnow = (depth != null && prevDepth != null && depth > prevDepth) ? (depth - prevDepth) : (depth != null ? 0 : null);
    if (depth != null) prevDepth = depth;
  }

  let windCloudByDate = new Map();
  let windCloudSource = null;
  if (range === '7d' && wx) {
    const nwsRows = await fetchNwsObsDaily(wx.id, 7);
    nwsRows.forEach(r => windCloudByDate.set(r.date, r));
    windCloudSource = { label: `nearest airport station (${esc(wx.name)}, ${wx.distance.toFixed(1)} mi away)`, available: true };
  } else if (range !== '7d') {
    const startISO = dates[0], endISO = dates[dates.length - 1];
    try {
      const noaa = await fetchNoaaDaily(lat, lng, startISO, endISO);
      if (noaa.configured && noaa.data.length) {
        noaa.data.forEach(r => windCloudByDate.set(r.date, r));
        windCloudSource = { label: `nearest NOAA climate station${noaa.station && noaa.station.name ? ' (' + esc(noaa.station.name) + ')' : ''}`, available: true };
      } else {
        windCloudSource = { available: false };
      }
    } catch (e) {
      console.error('NOAA wind/cloud fetch failed', e);
      windCloudSource = { available: false };
    }
  } else {
    windCloudSource = { available: false };
  }

  const rows = dates.map(date => {
    const s = snotelByDate.get(date) || {};
    const w = windCloudByDate.get(date) || {};
    return {
      date,
      snowDepth: s.snowDepth ?? null, newSnow: s.newSnow ?? null, precip: s.precip ?? null,
      temp: (w.temp != null ? w.temp : s.snoTemp) ?? null,
      windSpeed: w.windSpeed ?? null, windGust: w.windGust ?? null, windDirDeg: w.windDirDeg ?? null, cloud: w.cloud ?? null
    };
  });

  renderHistoryCards(rows, { windCloudSource });
}

function renderHistoryCards(rows, opts) {
  const hasAny = key => rows.some(r => r[key] != null);
  let html = '';
  if (opts.windCloudSource && opts.windCloudSource.available) {
    html += `<div class="small" style="margin-bottom:10px">Wind/cloud data from ${opts.windCloudSource.label}.</div>`;
  }

  const curDepthRow = [...rows].reverse().find(r => r.snowDepth != null);
  html += wxCard('snowDepth',
    curDepthRow ? `${curDepthRow.snowDepth}&Prime;` : null,
    curDepthRow ? `as of ${esc(fmtMonthDay(curDepthRow.date))}` : null,
    hasAny('snowDepth') ? svgLineChart(rows, 'snowDepth', { color: WX_METRIC_COLORS.snowDepth }) : '<div class="wxEmpty">No snow depth data for this period.</div>');

  const totalNewSnow = sumKey(rows, 'newSnow');
  html += wxCard('newSnow',
    totalNewSnow != null ? `${totalNewSnow.toFixed(1)}&Prime; total` : null, null,
    hasAny('newSnow') ? svgBarChart(rows, 'newSnow', { color: WX_METRIC_COLORS.newSnow }) : '<div class="wxEmpty">No new-snow data for this period.</div>');

  const totalPrecip = sumKey(rows, 'precip');
  html += wxCard('precip',
    totalPrecip != null ? `${totalPrecip.toFixed(2)}&Prime; total` : null, 'water equivalent (rain + melted snow)',
    hasAny('precip') ? svgBarChart(rows, 'precip', { color: WX_METRIC_COLORS.precip }) : '<div class="wxEmpty">No precipitation data for this period.</div>');

  const avgTemp = avgKey(rows, 'temp');
  html += wxCard('temp',
    avgTemp != null ? `${avgTemp.toFixed(0)}&deg;F avg` : null, null,
    hasAny('temp') ? svgLineChart(rows, 'temp', { color: WX_METRIC_COLORS.temp }) : '<div class="wxEmpty">No temperature data for this period.</div>');

  const windUnavailable = opts.windCloudSource && opts.windCloudSource.available === false;
  const unavailNote = '<div class="wxEmpty">Connect a free NOAA climate token (see README) to see this for this time range.</div>';

  html += wxCard('cloud',
    windUnavailable ? null : (avgKey(rows, 'cloud') != null ? `${avgKey(rows, 'cloud').toFixed(0)}% avg` : null), null,
    windUnavailable ? unavailNote : (hasAny('cloud') ? svgLineChart(rows, 'cloud', { color: WX_METRIC_COLORS.cloud }) : '<div class="wxEmpty">No cloud data for this period.</div>'));

  html += wxCard('windSpeed',
    windUnavailable ? null : (avgKey(rows, 'windSpeed') != null ? `${avgKey(rows, 'windSpeed').toFixed(0)} mph avg` : null), null,
    windUnavailable ? unavailNote : (hasAny('windSpeed') ? svgLineChart(rows, 'windSpeed', { color: WX_METRIC_COLORS.windSpeed }) : '<div class="wxEmpty">No wind data for this period.</div>'));

  html += wxCard('windGust',
    windUnavailable ? null : (maxKey(rows, 'windGust') != null ? `${maxKey(rows, 'windGust').toFixed(0)} mph peak` : null), null,
    windUnavailable ? unavailNote : (hasAny('windGust') ? svgBarChart(rows, 'windGust', { color: WX_METRIC_COLORS.windGust }) : '<div class="wxEmpty">No gust data for this period.</div>'));

  html += wxCard('windDir', null, null,
    windUnavailable ? unavailNote : (hasAny('windDirDeg') ? (rows.length <= 10 ? dirChipRow(rows) : svgDirectionRose(rows)) : '<div class="wxEmpty">No wind direction data for this period.</div>'));

  $('historyContent').innerHTML = html;
}

async function renderHistoryTrends() {
  const { snotel, wx, lat, lng } = historyCtx;
  if (!snotel) {
    $('historyContent').innerHTML = '<div class="wxEmpty">No SNOTEL station found near this area for monthly trends.</div>';
    return;
  }
  const beginRel = -3653, endRel = 0;
  const snotelData = await fetchSnotelDaily(snotel.triplet, beginRel, endRel, 'SNWD,PRCP,TAVG');
  const allDates = snotelData.SNWD ? [...snotelData.SNWD.keys()].sort() : [];
  if (!allDates.length) {
    $('historyContent').innerHTML = '<div class="wxEmpty">No historical data available for this station.</div>';
    return;
  }

  const monthly = Array.from({ length: 12 }, () => ({ depthSum: 0, depthN: 0, newSnowSum: 0, newSnowYears: new Set(), precipSum: 0, precipYears: new Set(), tempSum: 0, tempN: 0 }));
  let prevDepth = null;
  for (const date of allDates) {
    const m = parseInt(date.slice(5, 7), 10) - 1;
    const depth = snotelData.SNWD.get(date);
    const prcp = snotelData.PRCP ? snotelData.PRCP.get(date) : null;
    const tavg = snotelData.TAVG ? snotelData.TAVG.get(date) : null;
    if (depth != null) { monthly[m].depthSum += depth; monthly[m].depthN++; }
    if (depth != null && prevDepth != null && depth > prevDepth) monthly[m].newSnowSum += (depth - prevDepth);
    if (depth != null) { monthly[m].newSnowYears.add(date.slice(0, 4)); prevDepth = depth; }
    if (prcp != null) { monthly[m].precipSum += prcp; monthly[m].precipYears.add(date.slice(0, 4)); }
    if (tavg != null) { monthly[m].tempSum += tavg; monthly[m].tempN++; }
  }
  const depthRows = monthly.map((m, i) => ({ date: MONTH_ABBR[i], value: m.depthN ? m.depthSum / m.depthN : null }));
  const newSnowRows = monthly.map((m, i) => ({ date: MONTH_ABBR[i], value: m.newSnowYears.size ? m.newSnowSum / m.newSnowYears.size : null }));
  const precipRows = monthly.map((m, i) => ({ date: MONTH_ABBR[i], value: m.precipYears.size ? m.precipSum / m.precipYears.size : null }));
  const tempRows = monthly.map((m, i) => ({ date: MONTH_ABBR[i], value: m.tempN ? m.tempSum / m.tempN : null }));
  const yearsOfRecord = new Date().getFullYear() - parseInt(allDates[0].slice(0, 4), 10);

  let noaaMonthly = null, noaaAvailable = false;
  try {
    const noaa = await fetchNoaaDaily(lat, lng, allDates[0], allDates[allDates.length - 1]);
    if (noaa.configured && noaa.data.length) {
      noaaAvailable = true;
      const nm = Array.from({ length: 12 }, () => ({ windSum: 0, windN: 0, gustSum: 0, gustN: 0, cloudSum: 0, cloudN: 0, dirs: [] }));
      noaa.data.forEach(r => {
        const m = parseInt(r.date.slice(5, 7), 10) - 1;
        if (r.windSpeed != null) { nm[m].windSum += r.windSpeed; nm[m].windN++; }
        if (r.windGust != null) { nm[m].gustSum += r.windGust; nm[m].gustN++; }
        if (r.cloud != null) { nm[m].cloudSum += r.cloud; nm[m].cloudN++; }
        if (r.windDirDeg != null) nm[m].dirs.push(r.windDirDeg);
      });
      noaaMonthly = {
        wind: nm.map((m, i) => ({ date: MONTH_ABBR[i], value: m.windN ? m.windSum / m.windN : null })),
        gust: nm.map((m, i) => ({ date: MONTH_ABBR[i], value: m.gustN ? m.gustSum / m.gustN : null })),
        cloud: nm.map((m, i) => ({ date: MONTH_ABBR[i], value: m.cloudN ? m.cloudSum / m.cloudN : null })),
        dirDeg: nm.map(m => circularMeanDeg(m.dirs))
      };
    }
  } catch (e) {
    console.error('NOAA monthly trends fetch failed', e);
  }

  let html = `<div class="small" style="margin-bottom:10px">Based on ${yearsOfRecord}+ years of record at ${esc(snotel.name)} SNOTEL${noaaAvailable ? ' and nearby NOAA climate data' : ''}.</div>`;
  html += wxCard('snowDepth', null, 'average by calendar month', svgBarChart(depthRows, 'value', { color: WX_METRIC_COLORS.snowDepth, labelFn: r => r.date, labelEvery: 1 }));
  html += wxCard('newSnow', null, 'average total by calendar month', svgBarChart(newSnowRows, 'value', { color: WX_METRIC_COLORS.newSnow, labelFn: r => r.date, labelEvery: 1 }));
  html += wxCard('precip', null, 'average total by calendar month (water equivalent)', svgBarChart(precipRows, 'value', { color: WX_METRIC_COLORS.precip, labelFn: r => r.date, labelEvery: 1 }));
  html += wxCard('temp', null, 'average by calendar month', svgBarChart(tempRows, 'value', { color: WX_METRIC_COLORS.temp, labelFn: r => r.date, labelEvery: 1 }));

  if (noaaAvailable) {
    html += wxCard('cloud', null, 'average by calendar month', svgBarChart(noaaMonthly.cloud, 'value', { color: WX_METRIC_COLORS.cloud, labelFn: r => r.date, labelEvery: 1 }));
    html += wxCard('windSpeed', null, 'average by calendar month', svgBarChart(noaaMonthly.wind, 'value', { color: WX_METRIC_COLORS.windSpeed, labelFn: r => r.date, labelEvery: 1 }));
    html += wxCard('windGust', null, 'average by calendar month', svgBarChart(noaaMonthly.gust, 'value', { color: WX_METRIC_COLORS.windGust, labelFn: r => r.date, labelEvery: 1 }));
    html += wxCard('windDir', null, 'prevailing direction by calendar month',
      `<div class="wxChipRow">${noaaMonthly.dirDeg.map((d, i) => d != null ? `<span class="wxChip">${MONTH_ABBR[i]}: ${degToCompass(d)}</span>` : '').join('')}</div>`);
  } else {
    const unavailNote = '<div class="wxEmpty">Connect a free NOAA climate token (see README) to see this for monthly trends.</div>';
    html += wxCard('cloud', null, null, unavailNote);
    html += wxCard('windSpeed', null, null, unavailNote);
    html += wxCard('windGust', null, null, unavailNote);
    html += wxCard('windDir', null, null, unavailNote);
  }

  $('historyContent').innerHTML = html;
}

$('historyClose').onclick = closeHistoryView;
['histTab7d','histTabMonth','histTab3mo','histTab6mo','histTabTrends'].forEach(id => {
  $(id).onclick = () => selectHistoryRange($(id).dataset.range);
});

$('slopeReadout').textContent = 'Turn on slope angle shading, then ' + READ_HINT.toLowerCase();
$('historyHint').textContent = 'Use the weather history button, then select a spot on the map.';

function setControlsCollapsed(collapsed) { document.dispatchEvent(new CustomEvent('workspace-collapse',{detail:collapsed})); }
function setLegendCollapsed(collapsed) { document.getElementById('legend').classList.toggle('collapsed', collapsed); }
initWorkspace({ map, loadDay, showDetail, showSnotelDetail, showWeatherDetail, openHistoryView, readSlopeAt,
  getSlopeTile: async (kind,z,tx,ty,performance=false)=>{
    const elev=await fetchElevTile(z,tx,ty);if(!elev)throw new Error('Terrain data unavailable.');
    const [w,n]=tileLngLat(z,tx,ty),[e,s]=tileLngLat(z,tx+1,ty+1),lat=(n+s)/2;
    let zoneIdx;
    if(kind==='danger'){
      const canvas=new OffscreenCanvas(256,256),ctx=canvas.getContext('2d',{willReadFrequently:true});
      zoneBBoxes.forEach((b,i)=>{if(!zoneModels[i]||b[0]>=e||b[2]<=w||b[1]>=n||b[3]<=s)return;
        ctx.fillStyle=`rgb(${i+1},0,0)`;const g=zoneFeatures[i].geometry;
        for(const poly of g.type==='Polygon'?[g.coordinates]:g.coordinates){ctx.beginPath();for(const ring of poly)ring.forEach(([lo,la],k)=>{const [x,y]=tilePx(z,tx,ty,lo,la);k?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.fill('evenodd');}
      });
      const rgba=ctx.getImageData(0,0,256,256).data;zoneIdx=new Uint8Array(256*256);for(let i=0;i<zoneIdx.length;i++)zoneIdx[i]=rgba[i*4+3]>=128?rgba[i*4]:0;
    }
    if(slopeWorker)return new Promise((resolve,reject)=>{const id=++workerJob;workerJobs.set(id,{resolve,reject});slopeWorker.postMessage({id,kind,elev,z,lat,zoneIdx,models:zoneModels,opts:avyOpts,vector:true,tx,ty,performance});});
    const rgba=kind==='angle'?shadeSlopeAngleTile(elev,z,lat):shadeTile(elev,zoneIdx,zoneModels,z,lat,avyOpts);
    return TerrainContours.fromPixels(performance?TerrainContours.reduce(rgba,256,kind):rgba,performance?128:256,z,tx,ty);
  },selectPeak, esc, COLORS, NAMES,
  getElevation: async ([lon,lat]) => {
    const [tx,ty,px,py]=tileXYForLngLat(13,lon,lat);
    const elev=await fetchElevTile(13,tx,ty);
    return elev ? RouteEngine.sampleGrid(elev,px,py) : null;
  }
});
$('btn3d').onclick = ()=>document.dispatchEvent(new Event('google-toggle-tilt'));

}


startApp();
