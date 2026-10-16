// Turns a photo into a pixel art stage (backdrop up to the horizon + fixed floor) with a reduced palette.
import { W, H, HORIZON, drawFloor } from './game.js';

const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

function kmeans(px, k, iters = 7) {
  const step = Math.max(1, Math.floor(px.length / 1500)); // sample for speed
  const sample = px.filter((_, i) => i % step === 0);
  const sorted = [...sample].sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
  let c = Array.from({ length: k }, (_, i) => sorted[Math.floor(((i + 0.5) * sorted.length) / k)].slice());
  for (let it = 0; it < iters; it++) {
    const sum = c.map(() => [0, 0, 0, 0]);
    for (const p of sample) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < k; i++) { const d = dist2(p, c[i]); if (d < bd) { bd = d; bi = i; } }
      const s = sum[bi]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    c = c.map((q, i) => (sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3]] : q));
  }
  return c;
}

/**
 * Photo -> pixel art stage. The backdrop extends up to the horizon (like the image-based stages) and below it goes a
 * FIXED game FLOOR, with colors taken from the photo itself: so it is always clear where the fighters step.
 * opts: zoom (1 = whole photo fitted to the width), px / py (0..1) = which part of the crop is visible when zoomed in.
 */
const CELL = 2; // backdrop "pixel": 2x2 game px (finer than before, but the pixel art still shows)
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const hexOf = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export function buildStage(src, { zoom = 1, px = 0.5, py = 0.5 } = {}) {
  const gw = W / CELL, gh = HORIZON / CELL;
  // crop with the backdrop's proportion (W : HORIZON), zoomable and pannable
  const ratio = W / HORIZON;
  const he = src.height * 0.86; // the bottom 14% of a photo is usually floor: the game's floor replaces it
  let sw = src.width, sh = src.width / ratio;
  if (sh > he) { sh = he; sw = sh * ratio; }
  sw /= Math.max(1, zoom); sh /= Math.max(1, zoom);
  const sx = (src.width - sw) * Math.min(1, Math.max(0, px)), sy = (he - sh) * Math.min(1, Math.max(0, py));

  const small = document.createElement('canvas'); small.width = gw; small.height = gh;
  const sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.imageSmoothingQuality = 'high';
  // two-step downscale to keep detail (averages instead of skipping pixels)
  const mid = document.createElement('canvas'); mid.width = gw * 3; mid.height = gh * 3;
  mid.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, mid.width, mid.height);
  sctx.drawImage(mid, 0, 0, gw, gh);

  const img = sctx.getImageData(0, 0, gw, gh), d = img.data, pxs = [];
  let br = [0, 0, 0], nb = 0;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = (y * gw + x) * 4;
    // darker and muted, a bit of contrast, and a soft vignette at the edges: so the fighters stand out
    const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const vx = (x / gw - 0.5) * 2, vy = (y / gh - 0.5) * 2, vig = 1 - 0.28 * Math.min(1, vx * vx * 0.6 + vy * vy * 0.5);
    for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, ((l + (d[i + k] - l) * 1.15 - 128) * 1.12 + 128) * 0.78 * vig));
    if (y > gh * 0.8) { br[0] += d[i]; br[1] += d[i + 1]; br[2] += d[i + 2]; nb++; }
    pxs.push([d[i], d[i + 1], d[i + 2]]);
  }
  const pal = kmeans(pxs, 28);
  for (let i = 0; i < d.length; i += 4) {
    let bi = 0, bd = Infinity;
    for (let k = 0; k < pal.length; k++) { const q = dist2([d[i], d[i + 1], d[i + 2]], pal[k]); if (q < bd) { bd = q; bi = k; } }
    d[i] = pal[bi][0]; d[i + 1] = pal[bi][1]; d[i + 2] = pal[bi][2];
  }
  sctx.putImageData(img, 0, 0);

  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const o = out.getContext('2d');
  o.imageSmoothingEnabled = false;
  o.drawImage(small, 0, 0, W, HORIZON);
  // the foot of the backdrop blends into the floor (6 px shadow) so there is no hard cut
  for (let k = 0; k < 6; k++) { o.fillStyle = `rgba(10,6,20,${0.05 + k * 0.04})`; o.fillRect(0, HORIZON - 6 + k, W, 1); }
  // fixed floor using the photo's palette (average of its bottom strip), darkened and slightly purple to match the rest of the game
  const avg = nb ? br.map((v) => v / nb) : [60, 50, 80];
  const top = mix(mix(avg, [58, 42, 74], 0.45), [0, 0, 0], 0.3);
  drawFloor(o, { top: hexOf(top), bot: hexOf(mix(top, [0, 0, 0], 0.55)), line: hexOf(mix(top, [0, 0, 0], 0.3)), edge: hexOf(mix(avg, [255, 255, 255], 0.35)), cols: 9, rows: 5, kind: 'slab' });
  return out;
}
