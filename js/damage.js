// REALISTIC bruising on the photo itself. Instead of pasting opaque drawings on top,
// the face pixels are modified: bruises MULTIPLY the skin color
// (so the photo's texture still shows through), swelling WARPS the face,
// eyelids close using skin from the same face and blood is painted with
// volume (dark center, light edge, specular highlight). All with noise so that
// shapes are irregular and no two wounds look alike (seed per fighter).
//
// Work is ALWAYS done at high resolution (the "hi" face, normally 192 px). For pixel
// art mode, face.js then pixelates and quantizes these stages with a common palette.
//
// Stages: 0 healthy → 1 redness/scratch → 2 bruise/cut → 3 swollen/bleeding → 4 KO.
// Variant 'bruise' (punches → bruises) or 'blood' (kicks → blood).

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
/** smoothstep; with a > b it is inverted (1 at a, 0 at b). */
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** 2D value noise with 3 octaves; returns ~[0,1]. */
function noiser(seed) {
  const h = (x, y) => {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177); n ^= n >>> 16;
    return (n >>> 0) / 4294967295;
  };
  const vn = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
  };
  return (x, y) => vn(x, y) * 0.55 + vn(x * 2.1 + 7.3, y * 2.1 + 1.7) * 0.3 + vn(x * 4.3 + 3.1, y * 4.3 + 9.2) * 0.15;
}

// ---------- geometry ----------
/** Scales the normalized landmarks (0..1) to px of a canvas of side N. */
export function lmToPx(lmN, N) {
  const P = (p) => ({ x: p.x * N, y: p.y * N });
  const out = {};
  for (const [k, v] of Object.entries(lmN)) out[k] = Array.isArray(v) ? v.map(P) : P(v);
  return out;
}

/** From the 4 basic points (old saved characters) it invents the rest. */
export function expandLandmarks(lm, N) {
  if (lm.eyeLpoly && lm.lips && lm.chin) return lm;
  const u = Math.max(8, lm.eyeR.x - lm.eyeL.x);
  const ring = (c, rx, ry, n = 6) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return { x: c.x + Math.cos(a) * rx, y: c.y + Math.sin(a) * ry }; });
  return {
    eyeL: lm.eyeL, eyeR: lm.eyeR,
    eyeLpoly: lm.eyeLpoly || ring(lm.eyeL, u * 0.22, u * 0.09), eyeRpoly: lm.eyeRpoly || ring(lm.eyeR, u * 0.22, u * 0.09),
    browL: lm.browL || { x: lm.eyeL.x, y: lm.eyeL.y - u * 0.3 }, browR: lm.browR || { x: lm.eyeR.x, y: lm.eyeR.y - u * 0.3 },
    nose: lm.nose, nostrilL: lm.nostrilL || { x: lm.nose.x - u * 0.13, y: lm.nose.y }, nostrilR: lm.nostrilR || { x: lm.nose.x + u * 0.13, y: lm.nose.y },
    mouth: lm.mouth, lips: lm.lips || ring(lm.mouth, u * 0.3, u * 0.07, 10),
    chin: lm.chin || { x: lm.mouth.x, y: lm.mouth.y + u * 0.55 },
  };
}

// ---------- pixel operations ----------
/** Normal blend of a color onto pixel i with alpha a (respects the face's alpha). */
function over(d, i, r, g, b, a) {
  a *= d[i + 3] / 255;
  if (a <= 0) return;
  d[i] += (r - d[i]) * a; d[i + 1] += (g - d[i + 1]) * a; d[i + 2] += (b - d[i + 2]) * a;
}
/** Multiplies the pixel by a color (0..1) with strength a: preserves the skin texture. */
function mult(d, i, mr, mg, mb, a) {
  a *= d[i + 3] / 255;
  if (a <= 0) return;
  d[i] *= 1 - a + a * mr; d[i + 1] *= 1 - a + a * mg; d[i + 2] *= 1 - a + a * mb;
}
/** Lightens (k>0) or darkens (k<0) the pixel. */
function shade(d, i, k) {
  const a = d[i + 3] / 255; if (a <= 0) return;
  if (k >= 0) { d[i] += (255 - d[i]) * k * a; d[i + 1] += (255 - d[i + 1]) * k * a; d[i + 2] += (255 - d[i + 2]) * k * a; }
  else { const f = 1 + k * a; d[i] *= f; d[i + 1] *= f; d[i + 2] *= f; }
}

/** Walks the bounding rectangle (clamped to the canvas) calling fn(x, y, i). */
function eachPx(N, x0, y0, x1, y1, fn) {
  const ax = Math.max(0, Math.floor(x0)), ay = Math.max(0, Math.floor(y0));
  const bx = Math.min(N - 1, Math.ceil(x1)), by = Math.min(N - 1, Math.ceil(y1));
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) fn(x, y, (y * N + x) * 4);
}

/** Bulge: magnifies the area around (cx,cy) → real swelling of the face. */
function bulge(img, N, cx, cy, R, k) {
  if (k <= 0) return;
  const src = new Uint8ClampedArray(img.data), d = img.data;
  const at = (x, y, c) => src[(Math.min(N - 1, Math.max(0, y)) * N + Math.min(N - 1, Math.max(0, x))) * 4 + c];
  eachPx(N, cx - R, cy - R, cx + R, cy + R, (x, y, i) => {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy, r2 = (dx * dx + dy * dy) / (R * R);
    if (r2 >= 1) return;
    const f = 1 - k * (1 - r2) * (1 - r2);
    const sx = cx + dx * f - 0.5, sy = cy + dy * f - 0.5;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
    for (let c = 0; c < 4; c++) {
      d[i + c] = lerp(lerp(at(x0, y0, c), at(x0 + 1, y0, c), fx), lerp(at(x0, y0 + 1, c), at(x0 + 1, y0 + 1, c), fx), fy);
    }
  });
}

/** Traces a path of variable width; px(i, lateral, t, a) paints each covered pixel. */
function stroke(img, N, pts, widthAt, px) {
  const d = img.data;
  const segs = []; let total = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1], len = Math.hypot(b.x - a.x, b.y - a.y) || 1e-6;
    segs.push({ a, b, len, s0: total }); total += len;
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const wMax = Math.max(widthAt(0), widthAt(0.5), widthAt(1)) + 1;
  eachPx(N, minX - wMax, minY - wMax, maxX + wMax, maxY + wMax, (x, y, i) => {
    let best = Infinity, bt = 0, bl = 0;
    for (const s of segs) {
      const vx = s.b.x - s.a.x, vy = s.b.y - s.a.y;
      const u = clamp01(((x + 0.5 - s.a.x) * vx + (y + 0.5 - s.a.y) * vy) / (s.len * s.len));
      const qx = s.a.x + vx * u, qy = s.a.y + vy * u;
      const dist = Math.hypot(x + 0.5 - qx, y + 0.5 - qy);
      if (dist < best) { best = dist; bt = (s.s0 + u * s.len) / total; bl = ((x + 0.5 - s.a.x) * vy - (y + 0.5 - s.a.y) * vx) / s.len; }
    }
    const w = widthAt(bt);
    if (best > w) return;
    px(d, i, bl / Math.max(w, 1e-6), bt, smooth(w, w * 0.6, best));
  });
}

/** Path from a to b with waviness (cuts/trickles are never straight). */
function wobbly(a, b, n, amp, rnd) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, j = k === 0 || k === n ? 0 : (rnd() - 0.5) * 2 * amp;
    pts.push({ x: a.x + dx * t + nx * j, y: a.y + dy * t + ny * j });
  }
  return pts;
}

// ---------- wounds ----------
/** Bruise with three color layers (yellow-green outside, red-purple, dark blue core). */
function bruise(img, N, noise, o) {
  const { cx, cy, rx, ry, rot = 0, k = 1, seed = 0 } = o;
  const cr = Math.cos(rot), sr = Math.sin(rot), R = Math.max(rx, ry) * 1.4;
  eachPx(N, cx - R, cy - R, cx + R, cy + R, (x, y, i) => {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    const lx = (dx * cr + dy * sr) / rx, ly = (-dx * sr + dy * cr) / ry;
    // noise distorts the edge: an irregular blotch, not an ellipse
    let t = Math.hypot(lx, ly) + (noise(x * 0.07 + seed, y * 0.07 + seed) - 0.5) * 0.9;
    if (t > 1.2) return;
    const blot = 0.7 + 0.6 * noise(x * 0.22 + seed * 3, y * 0.22 - seed); // inner mottling
    const edge = smooth(1.2, 0.55, t) * 0.65 * k;                // yellowish/greenish halo
    const mid = smooth(1.0, 0.2, t) * 0.95 * k * blot;           // red-purple
    const core = smooth(0.68, 0.0, t) * 1.0 * k * blot;          // dark blue-purple
    const d = img.data;
    mult(d, i, 0.9, 0.84, 0.52, edge);
    mult(d, i, 0.64, 0.34, 0.62, clamp01(mid));
    mult(d, i, 0.38, 0.24, 0.74, clamp01(core));
    over(d, i, 84, 36, 104, clamp01(core) * 0.28); // so it also shows on dark skin
  });
}

/** Diffuse redness (recent hit, no bruise yet). */
function flush(img, N, noise, o) {
  const { cx, cy, rx, ry, k = 1, seed = 0 } = o;
  eachPx(N, cx - rx, cy - ry, cx + rx, cy + ry, (x, y, i) => {
    const t = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry) + (noise(x * 0.09 + seed, y * 0.09) - 0.5) * 0.5;
    const a = smooth(1, 0.1, t) * 0.5 * k;
    if (a > 0) { mult(img.data, i, 0.96, 0.7, 0.68, a); over(img.data, i, 205, 80, 80, a * 0.18); }
  });
}

/**
 * Swollen eye: the eyelid closes with skin from the face itself (taken from the cheek),
 * with a curved line of lashes and a shaded fold. closure 0..1.
 */
function swollenLid(img, N, eye, poly, u, closure) {
  if (closure <= 0.02) return;
  const d = img.data;
  // skin color: average of several samples under the eye (unwounded area)
  let r = 0, g = 0, b = 0, n = 0;
  for (const [ox, oy] of [[-0.25, 0.55], [0, 0.6], [0.25, 0.55], [-0.4, 0.45], [0.4, 0.45]]) {
    const x = Math.round(eye.x + ox * u), y = Math.round(eye.y + oy * u);
    if (x < 0 || y < 0 || x >= N || y >= N) continue;
    const i = (y * N + x) * 4; if (d[i + 3] < 200) continue;
    r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
  }
  if (!n) return;
  r /= n; g /= n; b /= n;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of poly) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const ew = Math.max(maxX - minX, u * 0.3), eh = Math.max(maxY - minY, u * 0.08);
  const rx = ew * 0.72, ry = eh * (0.9 + 1.5 * closure), cy = (minY + maxY) / 2 + eh * 0.15;
  eachPx(N, eye.x - rx - 2, cy - ry - 2, eye.x + rx + 2, cy + ry + 2, (x, y, i) => {
    const t = Math.hypot((x + 0.5 - eye.x) / rx, (y + 0.5 - cy) / ry);
    const a = smooth(1, 0.8, t) * clamp01(closure * 1.4);
    if (a <= 0) return;
    // volume: lighter on top (bulging eyelid), darker toward the bottom
    const lit = ((cy - y) / ry) * 0.07;
    over(d, i, r * (1 + lit), g * (1 + lit), b * (1 + lit), a);
  });
  // lash line (smooth curve) and upper fold
  const lash = [-1, -0.5, 0, 0.5, 1].map((s) => ({ x: eye.x + s * rx * 0.85, y: cy + ry * 0.12 + (1 - s * s) * ry * 0.18 }));
  stroke(img, N, lash, () => Math.max(0.9, u * 0.03), (dd, i, lat, t, a) => over(dd, i, 58, 30, 36, a * 0.85 * closure));
  const crease = lash.map((p) => ({ x: p.x, y: p.y - ry * 0.55 }));
  stroke(img, N, crease, () => Math.max(0.8, u * 0.025), (dd, i, lat, t, a) => mult(dd, i, 0.8, 0.66, 0.68, a * 0.55 * closure));
}

/** Bump: relief lit from the upper left with redness in the center (no opaque "ball"). */
function bump(img, N, o) {
  const { cx, cy, R, k = 1 } = o;
  bulge(img, N, cx, cy, R * 1.25, 0.16 * k);
  const L = [-0.45, -0.55, 0.7], ln = Math.hypot(...L);
  eachPx(N, cx - R, cy - R, cx + R, cy + R, (x, y, i) => {
    const nx = (x + 0.5 - cx) / R, ny = (y + 0.5 - cy) / R, r2 = nx * nx + ny * ny;
    if (r2 >= 1) return;
    const h = Math.sqrt(1 - r2), dot = (nx * L[0] + ny * L[1] + h * L[2]) / ln;
    const edgeFade = smooth(1, 0.55, r2); // the relief blends into the forehead, with no hard edge
    shade(img.data, i, Math.max(-0.25, Math.min(0.2, (dot - 0.72) * 0.3)) * k * edgeFade);
    mult(img.data, i, 0.95, 0.74, 0.7, (1 - r2) * 0.55 * k);
  });
}

/** Scrape: irregular elongated patch, red with scab spots. */
function scrape(img, N, noise, o) {
  const { cx, cy, rx, ry, rot, k = 1, seed = 0 } = o;
  const cr = Math.cos(rot), sr = Math.sin(rot), R = Math.max(rx, ry) * 1.3;
  eachPx(N, cx - R, cy - R, cx + R, cy + R, (x, y, i) => {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    const lx = (dx * cr + dy * sr) / rx, ly = (-dx * sr + dy * cr) / ry;
    const nz = noise(x * 0.18 + seed, y * 0.18 - seed);
    const t = Math.hypot(lx, ly) + (nz - 0.5) * 0.9;
    const a = smooth(1, 0.55, t) * k;
    if (a <= 0) return;
    const d = img.data;
    mult(d, i, 0.9, 0.5, 0.5, a * 0.8);                 // raw flesh
    if (noise(x * 0.5 + seed * 2, y * 0.5) > 0.66) over(d, i, 120, 24, 30, a * 0.6); // scabs
    else if (nz > 0.58) over(d, i, 230, 120, 120, a * 0.18);                          // moisture/shine
  });
}

/** Blood trickle: opaque dark center, specular highlight on one side, drop at the end. */
function bloodTrail(img, N, pts, w0, k = 1, drop = true) {
  // irregular width: blood gathers in lumps as it runs down (never a uniform thread)
  const w = (t) => Math.max(0.7, lerp(w0, w0 * 0.7, t) * (1 + 0.3 * Math.sin(t * 11 + w0)));
  stroke(img, N, pts, w, (d, i, lat, t, a) => {
    const depth = 1 - Math.abs(lat);                       // 1 center .. 0 edge
    // translucent film at the edge (skin shows through), denser and darker in the center
    const R = lerp(214, 130, depth * 0.9), G = lerp(44, 12, depth), B = lerp(48, 24, depth);
    over(d, i, R, G, B, a * lerp(0.7, 0.96, depth) * k);
    if (lat < -0.15 && lat > -0.65) over(d, i, 255, 150, 150, a * 0.38 * k); // wet shine
  });
  if (drop) {
    const e = pts[pts.length - 1], rr = w0 * 0.85;
    eachPx(N, e.x - rr - 1, e.y - rr - 1, e.x + rr + 1, e.y + rr + 1, (x, y, i) => {
      const dd = Math.hypot(x + 0.5 - e.x, y + 0.5 - e.y) / rr;
      if (dd > 1) return;
      over(img.data, i, lerp(190, 110, 1 - dd), 22, 32, smooth(1, 0.7, dd) * k);
      if (dd < 0.55 && x < e.x && y < e.y) over(img.data, i, 255, 170, 170, 0.45 * k);
    });
  }
}

/** Cut: dark irregular line with inflamed lips around it. */
function cut(img, N, a, b, w, rnd, k = 1) {
  const pts = wobbly(a, b, 6, w * 0.9, rnd);
  stroke(img, N, pts, () => w * 2.6, (d, i, lat, t, al) => mult(d, i, 0.92, 0.62, 0.6, al * 0.55 * k)); // inflamed skin
  stroke(img, N, pts, (t) => w * (0.55 + 0.6 * Math.sin(Math.PI * t)), (d, i, lat, t, al) => {
    over(d, i, 92, 8, 20, al * 0.97 * k);
    if (Math.abs(lat) < 0.35) over(d, i, 150, 20, 30, al * 0.4 * k);
  });
}

function pointInPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// ---------- plan per stage ----------
// Each stage adds/intensifies wounds. s1..s4 = intensity of each wound at that stage.
const PLAN = {
  bruise: {
    flushCheek: [0.5, 0.35, 0.2, 0],
    eyeA: [0, 0.55, 0.9, 1], eyeB: [0, 0, 0.45, 0.9],
    cheekA: [0, 0.4, 0.6, 0.75], cheekB: [0, 0, 0, 0.55],
    lidA: [0, 0.15, 0.55, 1], lidB: [0, 0, 0.2, 0.8],
    bump: [0, 0, 0.55, 1], lipSwell: [0, 0, 0.35, 0.8], jaw: [0, 0, 0, 0.6],
    scrape: [0, 0, 0, 0], browCutA: [0, 0, 0, 0], browCutB: [0, 0, 0, 0], nose: [0, 0, 0, 0.3], lipCut: [0, 0, 0, 0],
  },
  blood: {
    flushCheek: [0.45, 0.3, 0.2, 0],
    eyeA: [0, 0, 0.45, 0.8], eyeB: [0, 0, 0, 0.45],
    cheekA: [0, 0, 0, 0], cheekB: [0, 0, 0, 0],
    lidA: [0, 0, 0.3, 0.7], lidB: [0, 0, 0, 0.3],
    bump: [0, 0, 0, 0], lipSwell: [0, 0, 0.4, 0.7], jaw: [0, 0, 0, 0],
    scrape: [0.55, 0.8, 0.9, 1], browCutA: [0.5, 0.9, 1, 1], browCutB: [0, 0, 0, 0.7],
    nose: [0, 0.4, 0.85, 1], lipCut: [0, 0, 0.7, 1],
  },
};

/**
 * @param hi      healthy face canvas (NxN, alpha outside the silhouette)
 * @param lmN     normalized landmarks (0..1); those from old versions are expanded
 * @param variant 'bruise' | 'blood'
 * @param seed    seed (varies side, shapes and noise per fighter)
 * @returns 5 NxN canvases (stages 0..4) at the same resolution as `hi`
 */
export function makeStages(hi, lmN, variant = 'bruise', seed = 1) {
  const N = hi.width;
  const L = expandLandmarks(lmToPx(lmN, N), N);
  const plan = PLAN[variant] || PLAN.bruise;
  const rnd0 = rng(seed * 2654435761 + (variant === 'blood' ? 97 : 13));
  const sideA = rnd0() < 0.5 ? 'L' : 'R';
  const flip = (s) => (s === 'L' ? 'R' : 'L');
  return [0, 1, 2, 3, 4].map((stage) => renderStage(hi, L, plan, stage, sideA, flip(sideA), seed, variant));
}

function renderStage(hi, L, plan, stage, sideA, sideB, seed, variant) {
  const N = hi.width, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(hi, 0, 0);
  if (stage === 0) return c;
  const img = ctx.getImageData(0, 0, N, N);
  const noise = noiser(seed * 31 + 5), rnd = rng(seed * 977 + stage * 7919 + 3);
  const S = stage - 1; // index into the plan tables
  const u = Math.hypot(L.eyeR.x - L.eyeL.x, L.eyeR.y - L.eyeL.y);      // unit = distance between the eyes
  const eye = (s) => (s === 'L' ? L.eyeL : L.eyeR), poly = (s) => (s === 'L' ? L.eyeLpoly : L.eyeRpoly);
  const brow = (s) => (s === 'L' ? L.browL : L.browR), out = (s) => (s === 'L' ? -1 : 1); // away from the face center
  const g = (key) => plan[key][S];

  // 1) warps (swelling), before painting on top
  const bulgeAmt = [0.04, 0.09, 0.15, 0.22][S];
  bulge(img, N, (L.eyeL.x + L.eyeR.x) / 2, (L.eyeL.y + L.eyeR.y) / 2 + u * 0.55, u * 1.15, bulgeAmt * 0.6); // cheeks
  for (const s of ['A', 'B']) {
    const side = s === 'A' ? sideA : sideB, k = g('eye' + s);
    if (k > 0) bulge(img, N, eye(side).x, eye(side).y + u * 0.05, u * 0.5, 0.2 * k);
  }
  if (g('lipSwell') > 0) bulge(img, N, L.mouth.x, L.mouth.y, u * 0.42, 0.14 * g('lipSwell'));

  // 2) swollen eyelids (before the bruises: so the purple also tints the eyelid)
  for (const s of ['A', 'B']) {
    const side = s === 'A' ? sideA : sideB;
    swollenLid(img, N, eye(side), poly(side), u, g('lid' + s));
  }

  // 3) redness and bruises (they multiply the skin)
  const k0 = g('flushCheek');
  if (k0 > 0) for (const s of [sideA, sideB]) flush(img, N, noise, { cx: eye(s).x + out(s) * u * 0.12, cy: eye(s).y + u * 0.62, rx: u * 0.4, ry: u * 0.3, k: k0, seed: s === 'L' ? 3 : 9 });
  for (const s of ['A', 'B']) {
    const side = s === 'A' ? sideA : sideB, e = eye(side), k = g('eye' + s);
    if (k > 0) bruise(img, N, noise, { cx: e.x, cy: e.y + u * 0.1, rx: u * (0.44 + 0.2 * k), ry: u * (0.32 + 0.16 * k), rot: out(side) * 0.15, k, seed: s === 'A' ? 4 : 11 });
    const kc = g('cheek' + s);
    if (kc > 0) bruise(img, N, noise, { cx: e.x + out(side) * u * 0.16, cy: e.y + u * 0.68, rx: u * 0.42, ry: u * 0.32, rot: out(side) * 0.5, k: kc, seed: s === 'A' ? 21 : 27 });
  }
  if (g('jaw') > 0) bruise(img, N, noise, { cx: L.chin.x + out(sideA) * u * 0.25, cy: L.chin.y - u * 0.18, rx: u * 0.3, ry: u * 0.2, rot: 0.3, k: g('jaw'), seed: 33 });

  // 4) swollen lip and bump
  if (g('lipSwell') > 0) {
    const kk = g('lipSwell'), lips = L.lips;
    let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
    for (const p of lips) { mnx = Math.min(mnx, p.x); mxx = Math.max(mxx, p.x); mny = Math.min(mny, p.y); mxy = Math.max(mxy, p.y); }
    eachPx(N, mnx - 1, mny - 1, mxx + 1, mxy + 1, (x, y, i) => {
      if (!pointInPoly(lips, x + 0.5, y + 0.5)) return;
      mult(img.data, i, 0.92, 0.66, 0.68, 0.5 * kk);
      if (y + 0.5 < L.mouth.y) shade(img.data, i, 0.05 * kk);
    });
  }
  if (g('bump') > 0) {
    const bx = (L.eyeL.x + L.eyeR.x) / 2 + out(sideA) * u * 0.3, by = Math.min(L.browL.y, L.browR.y) - u * 0.34;
    bump(img, N, { cx: bx, cy: by, R: u * 0.27, k: g('bump') });
  }

  // 5) scrape
  if (g('scrape') > 0) {
    const e = eye(sideA);
    scrape(img, N, noise, { cx: e.x + out(sideA) * u * 0.2, cy: e.y + u * 0.72, rx: u * 0.34, ry: u * 0.14, rot: out(sideA) * 0.75, k: g('scrape'), seed: 5 });
  }

  // 6) blood (always last: it goes on top of everything)
  for (const s of ['A', 'B']) {
    const side = s === 'A' ? sideA : sideB, k = g('browCut' + s);
    if (k <= 0) continue;
    const b = brow(side), len = u * (0.26 + 0.16 * k), w = Math.max(1, u * 0.034 * (0.7 + 0.3 * k));
    // diagonal cut crossing the brow (outer part higher)
    const a0 = { x: b.x - out(side) * len * 0.45, y: b.y + len * 0.28 }, a1 = { x: b.x + out(side) * len * 0.45, y: b.y - len * 0.3 };
    cut(img, N, a0, a1, w, rnd, k);
    if (k > 0.6) { // blood runs down the eyelid toward the temple: curved, never straight
      const e = eye(side), sx = lerp(a0.x, a1.x, 0.4), sy = lerp(a0.y, a1.y, 0.4);
      const ex = e.x + out(side) * u * 0.2, ey = e.y + u * (0.3 + 0.28 * k);
      const pts = [];
      for (let q = 0; q <= 8; q++) { // Bézier curve with slight waviness
        const t = q / 8, cx = sx + out(side) * u * 0.24, cy = (sy + ey) / 2 - u * 0.05;
        pts.push({ x: (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * cx + t * t * ex + (q && q < 8 ? (rnd() - 0.5) * u * 0.035 : 0), y: (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * cy + t * t * ey });
      }
      bloodTrail(img, N, pts, w * 1.9, k);
    }
  }
  const kn = g('nose');
  if (kn > 0) {
    const mTop = Math.min(...L.lips.map((p) => p.y));
    const w = Math.max(1, u * 0.03 * (0.7 + 0.5 * kn));
    for (const n of [L.nostrilL, L.nostrilR]) {
      const end = { x: lerp(n.x, L.mouth.x, 0.45), y: lerp(n.y, mTop, 0.35 + 0.6 * kn) };
      bloodTrail(img, N, wobbly({ x: n.x, y: n.y + u * 0.02 }, end, 4, u * 0.015, rnd), w, kn, false);
    }
    if (kn > 0.6) { // small pool on the upper lip
      const cx = L.mouth.x, cy = mTop - u * 0.04;
      eachPx(N, cx - u * 0.18, cy - u * 0.1, cx + u * 0.18, cy + u * 0.06, (x, y, i) => {
        const t = Math.hypot((x + 0.5 - cx) / (u * 0.13), (y + 0.5 - cy) / (u * 0.055)) + (noise(x * 0.3, y * 0.3) - 0.5) * 0.4;
        over(img.data, i, lerp(190, 110, t), 18, 28, smooth(1, 0.7, t) * 0.9 * kn);
      });
    }
  }
  const kl = g('lipCut');
  if (kl > 0) {
    const lx = L.mouth.x + out(sideA) * u * 0.1, ly = Math.max(...L.lips.map((p) => p.y));
    const a0 = { x: lx, y: ly - u * 0.1 }, a1 = { x: lx + 0.02 * u, y: ly + u * 0.03 };
    cut(img, N, a0, a1, Math.max(0.9, u * 0.026), rnd, kl);
    bloodTrail(img, N, wobbly({ x: lx, y: ly }, { x: lx + out(sideA) * u * 0.04, y: ly + u * (0.12 + 0.12 * kl) }, 3, u * 0.012, rnd), Math.max(1, u * 0.028), kl);
  }

  ctx.putImageData(img, 0, 0);
  return c;
}
