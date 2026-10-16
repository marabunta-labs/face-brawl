// Face mesh detection (MediaPipe Face Landmarker) + reconstruction of the
// face as 32x32 pixel art with features drawn from the real geometry.
import { makeStages, lmToPx, expandLandmarks } from './damage.js';
import { cutoutFromOval } from './cutout.js';
import { detectImage, segmentHair } from './landmarks.js';

// Resolution of the pixel art face sprite. 40 = the exact size at which the head is drawn
// in the game (HEAD_PX): each face pixel is one game pixel, aligned
// with the body's pixel grid, with no uneven rescaling. 20 = chunky pixel (x2).
export let GRID = 40;
/** Side length (px) of the high-resolution face on which wounds are painted. */
export const HI = 160;
/**
 * In-game size of the boxer's head (so that 1 face px = 1 game px).
 * With hair the framing is wider (room for the quiff and the sides), so the sprite is larger by the same factor: the
 * face itself then has the same size with and without hair (about 37 px tall, eyes about 13 px apart).
 */
export const HEAD_PX = 40, HEAD_PX_HAIR = 60;
const TARGET_EYES = 12.8; // widest allowed distance between the eye centres, in sprite pixels
/** Changes the sprite resolution: 40/20 (pixel art) or 0 = "unpixelated" (HD). */
export function setGrid(n) { GRID = n | 0; }
/** Is unpixelated mode active? */
export function isSoft() { return GRID === 0; }
const OUTLINE = [27, 16, 38];

/** Loads the photo and detects the face mesh. status: 'ok' | 'noface' | 'nodetector' */
export async function analyze(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  const src = document.createElement('canvas');
  src.width = Math.round(bmp.width * scale);
  src.height = Math.round(bmp.height * scale);
  src.getContext('2d').drawImage(bmp, 0, 0, src.width, src.height);
  let feat = null, hair = null;
  let status = 'ok';
  try {
    feat = await detectImage(src);
    if (!feat) status = 'noface';
  } catch (err) {
    console.warn('Detector not available', err);
    status = 'nodetector';
  }
  try { hair = await segmentHair(src); } catch (err) { console.warn('Hair segmentation not available', err); }
  return { src, feat, status, hair };
}

// ---------- color ----------
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

function kmeans(px, k, iters = 8) {
  if (!px.length) return [[128, 128, 128]];
  k = Math.min(k, px.length);
  const sorted = [...px].sort((a, b) => lum(a) - lum(b));
  let cent = Array.from({ length: k }, (_, i) => sorted[Math.floor(((i + 0.5) * sorted.length) / k)].slice());
  for (let it = 0; it < iters; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < k; i++) {
        const d = dist2(p, cent[i]);
        if (d < bd) { bd = d; bi = i; }
      }
      const s = sum[bi];
      s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    cent = cent.map((c, i) => (sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3]] : c));
  }
  return cent;
}

function hueShift([r, g, b], deg) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  h = (h + deg / 360 + 1) % 1;
  const f = (p, q, t) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  if (s === 0) return [r * 255, g * 255, b * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
}

const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * Square crop box from the face outline, with extra top margin
 * to include the forehead and some hair. Returns {x,y,w,h} in src px.
 */
export function frameFromFeatures(feat, src, hair = false) {
  const pts = feat.faceOval;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const fw = maxX - minX, fh = maxY - minY;
  // framing fitted to the outline: in pixel art every pixel counts, so no
  // resolution is wasted on transparent margins (the outline polygon already does the cropping)
  // with hair, room is needed on top (quiff) and at the sides
  const padTop = fh * (hair ? 0.62 : 0.05), padBot = fh * (hair ? 0.05 : 0.04), padSide = fw * (hair ? 0.3 : 0.08);
  let x0 = minX - padSide, y0 = minY - padTop;
  let x1 = maxX + padSide, y1 = maxY + padBot;
  // make square
  let w = x1 - x0, h = y1 - y0;
  let side = Math.max(w, h);
  // Same face size for everyone: faces whose eyes sit far apart would come out bigger in the sprite, so the crop is
  // widened until the eye distance is at most TARGET_EYES sprite pixels (it is never narrowed, so nothing gets clipped).
  const eyes = Math.hypot(feat.eyeRc.x - feat.eyeLc.x, feat.eyeRc.y - feat.eyeLc.y);
  const spriteEyes = (eyes / side) * (hair ? HEAD_PX_HAIR : HEAD_PX);
  if (eyes > 0 && spriteEyes > TARGET_EYES) side *= spriteEyes / TARGET_EYES;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return { x: cx - side / 2, y: cy - side / 2, w: side, h: side };
}

/**
 * The hair segmenter also labels beards, stubble or a dark background as "hair". Hair only counts when there is
 * enough of it above the forehead; otherwise the tight no-hair framing is used (and the face is not shrunk for nothing).
 */
function usableHair(mask, feat) {
  if (!mask) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of feat.faceOval) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const fw = maxX - minX, fh = maxY - minY;
  const x0 = Math.max(0, Math.round(minX)), x1 = Math.min(mask.width, Math.round(maxX));
  const y0 = Math.max(0, Math.round(minY - fh * 0.35)), y1 = Math.min(mask.height, Math.round(minY + fh * 0.12));
  if (x1 <= x0 || y1 <= y0) return null;
  const d = mask.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, x1 - x0, y1 - y0).data;
  let on = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) on++;
  return on / ((x1 - x0) * (y1 - y0)) > 0.12 ? mask : null; // below ~12 % of the band above the forehead: bald or hat-less
}

/** Projects a point from src px to the g-sized grid according to the frame. */
function projector(frame, g = GRID) {
  return (p) => ({ x: ((p.x - frame.x) / frame.w) * g, y: ((p.y - frame.y) / frame.h) * g });
}


// ---------- fighter construction ----------
const centroidP = (pts) => { let x = 0, y = 0; for (const p of pts) { x += p.x; y += p.y; } return { x: x / pts.length, y: y / pts.length }; };

/** NORMALIZED landmarks (0..1 over the crop) with everything wounds and expressions need. */
function featuresToNorm(feat, frame) {
  const proj = projector(frame, 1);
  const byX = (a, b) => a.c.x - b.c.x;
  // left/right by position in the image (MediaPipe names them by the person's side)
  const eyes = [{ c: proj(feat.eyeRc), poly: feat.eyeR.map(proj) }, { c: proj(feat.eyeLc), poly: feat.eyeL.map(proj) }].sort(byX);
  const brows = [feat.browR, feat.browL].map((b) => ({ c: centroidP(b.map(proj)) })).sort(byX);
  const nose = proj(feat.noseTip), lips = feat.lips.map(proj);
  const u = Math.hypot(eyes[1].c.x - eyes[0].c.x, eyes[1].c.y - eyes[0].c.y);
  // chin = lowest point of the outline (the editor moves the oval, not the "chin" point)
  const oval = feat.faceOval.map(proj);
  const chin = oval.reduce((b, p) => (p.y > b.y ? p : b), oval[0]);
  return {
    eyeL: eyes[0].c, eyeR: eyes[1].c, eyeLpoly: eyes[0].poly, eyeRpoly: eyes[1].poly,
    browL: brows[0].c, browR: brows[1].c,
    nose, nostrilL: { x: nose.x - u * 0.12, y: nose.y - u * 0.01 }, nostrilR: { x: nose.x + u * 0.12, y: nose.y - u * 0.01 },
    mouth: centroidP(lips), lips, chin: { x: chin.x, y: chin.y },
  };
}

const lumOf = lum;
/** 4x4 Bayer matrix (ordered dithering) normalized to -0.5..0.5. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);

/** Downscales a canvas to g x g by successive halvings (area average, no aliasing). */
function reduceTo(cv, g) {
  let cur = cv, n = cv.width;
  while (n > g) {
    const next = n / 2 >= g ? Math.round(n / 2) : g;
    const c = document.createElement('canvas'); c.width = c.height = next;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, next, next);
    cur = c; n = next;
  }
  return cur;
}

/**
 * Turns the high-resolution stages into PIXEL ART: downscales, boosts color, quantizes with
 * ONE palette shared by all stages (so the skin does not change tone when taking
 * hits), ordered dithering only on wounded areas (bruise gradients) and a 1 px
 * dark outline on the outside, like the body.
 * @param {HTMLCanvasElement[]} hiList  high-resolution stages; [0] = healthy face
 */
function toPixelArt(hiList, g) {
  const datas = hiList.map((cv) => reduceTo(cv, g).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, g, g));
  const inside = (img, i) => img.data[i + 3] >= 128;
  // color boost (more saturation and a bit of contrast: in pixel art dull colors look dirty)
  for (const img of datas) for (let i = 0; i < img.data.length; i += 4) {
    if (!inside(img, i)) continue;
    const d = img.data, l = lumOf([d[i], d[i + 1], d[i + 2]]);
    for (let k = 0; k < 3; k++) d[i + k] = clamp((l + (d[i + k] - l) * 1.15 - 128) * 1.06 + 128, 0, 255);
  }
  for (const img of datas) sharpen(img, g, 0.5);
  const base = datas[0];
  const basePx = [], woundPx = [];
  for (let i = 0; i < base.data.length; i += 4) if (inside(base, i)) basePx.push([base.data[i], base.data[i + 1], base.data[i + 2]]);
  for (const img of datas.slice(1)) for (let i = 0; i < img.data.length; i += 4) {
    if (!inside(img, i)) continue;
    const d = img.data, b = base.data;
    const diff = Math.abs(d[i] - b[i]) + Math.abs(d[i + 1] - b[i + 1]) + Math.abs(d[i + 2] - b[i + 2]);
    if (diff > 28) woundPx.push([d[i], d[i + 1], d[i + 2], diff]);
  }
  const K = g <= 24 ? 9 : g <= 40 ? 13 : 18;
  const palette = kmeans(basePx, K);
  if (woundPx.length > 12) {
    // wounds are only a few pixels: the ones most different from healthy skin are grouped so that
    // bruises and blood keep their own tones instead of blending into the skin
    woundPx.sort((p, q) => q[3] - p[3]);
    palette.push(...kmeans(woundPx.slice(0, Math.max(12, Math.round(woundPx.length * 0.6))).map((p) => p.slice(0, 3)), g <= 24 ? 6 : 11));
  }
  const OUT = [27, 16, 38];
  return datas.map((img) => {
    const d = img.data, res = new ImageData(g, g), r = res.data, b = base.data;
    const ins = (x, y) => x >= 0 && y >= 0 && x < g && y < g && d[(y * g + x) * 4 + 3] >= 128;
    for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) {
      const i = (y * g + x) * 4;
      if (!inside(img, i)) {
        // 1 px outer outline
        if (ins(x - 1, y) || ins(x + 1, y) || ins(x, y - 1) || ins(x, y + 1)) { r[i] = OUT[0]; r[i + 1] = OUT[1]; r[i + 2] = OUT[2]; r[i + 3] = 255; }
        continue;
      }
      let p = [d[i], d[i + 1], d[i + 2]];
      const wounded = Math.abs(p[0] - b[i]) + Math.abs(p[1] - b[i + 1]) + Math.abs(p[2] - b[i + 2]) > 30;
      if (wounded) { const o = BAYER[(y & 3) * 4 + (x & 3)] * 14; p = [p[0] + o, p[1] + o, p[2] + o]; }
      let bi = 0, bd = Infinity;
      for (let k = 0; k < palette.length; k++) { const dd = dist2(p, palette[k]); if (dd < bd) { bd = dd; bi = k; } }
      const c = palette[bi];
      r[i] = c[0]; r[i + 1] = c[1]; r[i + 2] = c[2]; r[i + 3] = 255;
    }
    const cv = document.createElement('canvas'); cv.width = cv.height = g;
    cv.getContext('2d').putImageData(res, 0, 0);
    return cv;
  });
}

/** 3x3 unsharp mask over face pixels only: defines eyes, brows and mouth when downscaling. */
function sharpen(img, g, amt) {
  const d = img.data, src = new Uint8ClampedArray(d);
  for (let y = 1; y < g - 1; y++) for (let x = 1; x < g - 1; x++) {
    const i = (y * g + x) * 4;
    if (src[i + 3] < 128) continue;
    for (let k = 0; k < 3; k++) {
      let s = 0, n = 0;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const j = ((y + dy) * g + x + dx) * 4; if (src[j + 3] >= 128) { s += src[j + k]; n++; } }
      if (n) d[i + k] = clamp(src[i + k] + (src[i + k] - s / n) * amt, 0, 255);
    }
  }
}

function medianSkin(cv, lm) {
  const g = cv.width, data = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, g, g).data;
  const nx = Math.round(lm.nose.x * g), ny = Math.round(lm.nose.y * g), samples = [];
  for (let y = ny - 2; y <= ny + 2; y++) for (let x = nx - 3; x <= nx + 3; x++) {
    if (x < 0 || y < 0 || x >= g || y >= g) continue;
    const i = (y * g + x) * 4;
    if (data[i + 3] < 200 || data[i] === 27 && data[i + 1] === 16) continue;
    samples.push([data[i], data[i + 1], data[i + 2]]);
  }
  if (!samples.length) return [224, 168, 120];
  samples.sort((a, b) => lum(a) - lum(b));
  return samples[Math.floor(samples.length / 2)];
}

/**
 * Generates everything playable from the high-resolution face and its landmarks:
 * the 5 damage stages (punches and kicks), already pixelated or in HD depending on GRID.
 * @param opts.preview  healthy face only (for the editor, which repaints while dragging)
 */
export function fighterFromHi(hi, lmN, { seed = 1, grid = GRID, preview = false, headPx = HEAD_PX } = {}) {
  const SOFT = grid === 0;
  const g = SOFT ? 0 : Math.round((grid * headPx) / HEAD_PX); // 40/20 → 48/24 with hair
  const stagesHi = preview ? [hi] : makeStages(hi, lmN, 'bruise', seed);
  const altHi = preview ? [hi] : makeStages(hi, lmN, 'blood', seed);
  let stages, alt;
  if (SOFT) { stages = stagesHi; alt = altHi; }
  else {
    const all = toPixelArt([...stagesHi, ...altHi.slice(1)], g);
    stages = all.slice(0, stagesHi.length);
    alt = [all[0], ...all.slice(stagesHi.length)];
  }
  const base = stages[0], N = base.width;
  const px = lmToPx(lmN, N), lm = { eyeL: px.eyeL, eyeR: px.eyeR, nose: px.nose, mouth: px.mouth };
  const skin = hex(medianSkin(base, lmN));
  return { stages, alt, skin, landmarks: lm, lmN, base, hi, seed, soft: SOFT, grid, headPx, chinN: lmN.chin.y };
}

/**
 * Builds the fighter from the facial features (feat).
 * @param src   full photo
 * @param feat  detected/edited features (faceOval, eyeR/L, brows, lips, nose…)
 * @param hue   hue shift (rival clone)
 */
export function buildFighter(src, feat, { hue = 0, preview = false, hair = null } = {}) {
  hair = usableHair(hair, feat);
  const frame = frameFromFeatures(feat, src, !!hair);
  const proj = projector(frame, HI);
  let oval = feat.faceOval.map(proj);
  if (hair) oval = raiseForehead(oval);
  const hi = cutoutFromOval(src, frame, oval, HI, hair);
  if (hue) shiftHue(hi, hue);
  const lmN = featuresToNorm(feat, frame);
  const seed = Math.round((lmN.eyeL.x + lmN.eyeR.y * 7 + lmN.mouth.x * 13) * 1000 + hue * 3 + 1);
  return fighterFromHi(hi, lmN, { seed, preview, headPx: hair ? HEAD_PX_HAIR : HEAD_PX });
}

/**
 * The mesh oval ends mid-forehead; between it and the segmented hair there is an
 * uncovered strip of skin. With hair, the top of the outline is raised to overlap it.
 */
function raiseForehead(oval) {
  let cy = 0, minY = Infinity, maxY = -Infinity;
  for (const p of oval) { cy += p.y; minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  cy /= oval.length;
  const h = maxY - minY, sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  return oval.map((p) => ({ x: p.x, y: p.y - h * 0.2 * sm(((cy - p.y) / (cy - minY) - 0.3) / 0.7) }));
}

/** Rebuilds a fighter at the current resolution (GRID) without re-analyzing the photo. */
export function refit(f) { return fighterFromHi(f.hi, f.lmN, { seed: f.seed, headPx: f.headPx }); }

/** Clone with a different hue from the saved face (roster characters: no photo or features). */
export function recolorFighter(f, hue) {
  const hi = document.createElement('canvas'); hi.width = f.hi.width; hi.height = f.hi.height;
  hi.getContext('2d').drawImage(f.hi, 0, 0);
  shiftHue(hi, hue);
  return fighterFromHi(hi, f.lmN, { seed: (f.seed || 1) + Math.round(hue * 3), headPx: f.headPx });
}

function shiftHue(cv, hue) {
  const ctx = cv.getContext('2d', { willReadFrequently: true }), img = ctx.getImageData(0, 0, cv.width, cv.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const c = hueShift([d[i], d[i + 1], d[i + 2]], hue);
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Rebuilds the data of a saved record. Old records only carry the
 * base sprite (64 px) and 4 landmarks in px: they are expanded into a starting face.
 */
export function legacyToHi(img, lm) {
  const hi = document.createElement('canvas'); hi.width = hi.height = HI;
  const x = hi.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, HI, HI);
  const n = img.width, P = (p) => ({ x: p.x / n, y: p.y / n });
  const lmN = {};
  for (const [k, v] of Object.entries(lm)) lmN[k] = Array.isArray(v) ? v.map(P) : P(v);
  return { hi, lmN };
}
