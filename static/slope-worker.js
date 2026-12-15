importScripts('/terrain-contours.js');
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

self.onmessage = async ({data:m}) => {
  try {
    const rgba = m.kind === 'angle' ? shadeSlopeAngleTile(m.elev,m.z,m.lat) : shadeTile(m.elev,m.zoneIdx,m.models,m.z,m.lat,m.opts);
    if(m.vector){self.postMessage({id:m.id,result:TerrainContours.fromPixels(m.performance?TerrainContours.reduce(rgba,256,m.kind):rgba,m.performance?128:256,m.z,m.tx,m.ty)});return;}
    const c = new OffscreenCanvas(256,256);
    c.getContext('2d').putImageData(new ImageData(rgba,256,256),0,0);
    const result = await (await c.convertToBlob({type:'image/png'})).arrayBuffer();
    self.postMessage({id:m.id,result},[result]);
  } catch(e) { self.postMessage({id:m.id,error:e.message}); }
};
