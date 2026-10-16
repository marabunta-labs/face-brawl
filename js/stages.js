// Varied default stages + animated effects layer (rain, crowd,
// parallax). Each stage is { name, bg, fx } where bg is a static
// 384x216 canvas and fx(ctx, t, shakeX) draws effects over the background fighters
// every frame (t = frames). Keeps the game's own floor (drawFloor).
import { W, H, GROUND, HORIZON, drawFloor } from './game.js';

// Seeded deterministic RNG so each stage is reproducible
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

function band(x, cols, top, bottom) {
  cols.forEach((col, i) => { x.fillStyle = col; x.fillRect(0, top + (i * (bottom - top)) / cols.length, W, (bottom - top) / cols.length + 1); });
}
function stars(x, r, n, maxY, color = '#ffffff') {
  for (let i = 0; i < n; i++) { x.fillStyle = color; x.globalAlpha = r() * 0.8 + 0.2; x.fillRect(Math.floor(r() * W), Math.floor(r() * maxY), 1, 1); }
  x.globalAlpha = 1;
}
function moon(x, cx, cy, rad, c1, c2) {
  x.fillStyle = c1; x.beginPath(); x.arc(cx, cy, rad, 0, 7); x.fill();
  x.fillStyle = c2; x.beginPath(); x.arc(cx, cy, rad * 0.78, 0, 7); x.fill();
}
// building skyline with windows; returns the window positions so they can be animated
function skyline(x, r, layers) {
  for (const [col, hMin, hMax, lit] of layers) {
    let bx = -10;
    while (bx < W) {
      const bw = 24 + Math.floor(r() * 28), bh = hMin + Math.floor(r() * (hMax - hMin));
      x.fillStyle = col; x.fillRect(bx, HORIZON - bh, bw, bh);
      if (lit) {
        for (let wy = HORIZON - bh + 6; wy < HORIZON - 8; wy += 9) for (let wx = bx + 4; wx < bx + bw - 4; wx += 7) {
          if (r() < 0.45) { x.fillStyle = r() < 0.5 ? '#ffd98a' : '#ff8fb0'; x.fillRect(wx, wy, 3, 4); }
        }
      }
      bx += bw + 2;
    }
  }
}

// ---- static background generators ----
function cityNight() {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'); const r = rng(42);
  band(x, ['#1a1033', '#2a1450', '#44206a', '#6a2a78', '#9a3a78', '#c85878', '#e8806c'], 0, HORIZON);
  moon(x, 290, 110, 26, '#fff2c4', '#ffd98a');
  stars(x, r, 40, 70);
  skyline(x, r, [['#2b1848', 60, 110, false], ['#1a0f30', 40, 90, true]]);
  drawFloor(x, 'city');
  return c;
}
function sunsetDojo() {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'); const r = rng(7);
  band(x, ['#2a1030', '#5a1e42', '#9c3a46', '#d8663a', '#f0a034', '#ffd27a'], 0, HORIZON);
  moon(x, 300, 104, 34, '#ffe8a0', '#ffb84a'); // large setting sun
  // distant mountains
  x.fillStyle = '#4a2448';
  for (let mx = -20; mx < W; mx += 70) { x.beginPath(); x.moveTo(mx, HORIZON); x.lineTo(mx + 45, HORIZON - 70 - (mx % 30)); x.lineTo(mx + 90, HORIZON); x.closePath(); x.fill(); }
  // pagoda/dojo silhouette
  x.fillStyle = '#2a1430'; x.fillRect(150, HORIZON - 60, 84, 60);
  x.beginPath(); x.moveTo(140, HORIZON - 60); x.lineTo(192, HORIZON - 86); x.lineTo(244, HORIZON - 60); x.closePath(); x.fill();
  drawFloor(x, 'dojo');
  return c;
}
function rooftop() {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'); const r = rng(123);
  band(x, ['#07122a', '#0e2448', '#163a6a', '#1e5a8c', '#2a7aa8'], 0, HORIZON);
  stars(x, r, 60, 90, '#bfe8ff');
  moon(x, 70, 100, 20, '#eaf4ff', '#bcd8f0');
  // bluish skyline with many lights (big city)
  skyline(x, r, [['#0a1c3a', 70, 130, false], ['#0e2a4e', 50, 110, true], ['#163a66', 30, 80, true]]);
  // antenna with light
  x.fillStyle = '#0a1c3a'; x.fillRect(330, HORIZON - 120, 4, 120);
  drawFloor(x, 'rooftop');
  return c;
}
function boxingRing() {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'); const r = rng(99);
  band(x, ['#120a1a', '#1c1226', '#241830'], 0, HORIZON);
  // central spotlight
  const g = x.createRadialGradient(W / 2, 20, 10, W / 2, 90, 180);
  g.addColorStop(0, 'rgba(255,240,200,0.5)'); g.addColorStop(1, 'rgba(255,240,200,0)');
  x.fillStyle = g; x.fillRect(0, 0, W, HORIZON);
  // crowd (silhouettes) in bands
  for (let row = 0; row < 3; row++) {
    const yy = 82 + row * 16;
    for (let hx = 4; hx < W; hx += 9) { x.fillStyle = ['#2a2036', '#342842', '#3e3050'][row]; x.beginPath(); x.arc(hx + (row % 2) * 4, yy, 4, 0, 7); x.fill(); }
  }
  // ring ropes
  x.strokeStyle = '#a02e3e'; x.lineWidth = 2;
  for (const yy of [HORIZON - 52, HORIZON - 38, HORIZON - 24]) { x.beginPath(); x.moveTo(0, yy); x.lineTo(W, yy); x.stroke(); }
  // posts
  x.fillStyle = '#e0e0e8'; x.fillRect(10, HORIZON - 62, 6, 62); x.fillRect(W - 16, HORIZON - 62, 6, 62);
  drawFloor(x, 'ring');
  return c;
}

// ---- animated effect layers ----
// Returns an fx(ctx, t) function according to the type.
function rainFx(seed = 1) {
  const r = rng(seed);
  const drops = Array.from({ length: 70 }, () => ({ x: r() * W, y: r() * GROUND, len: 6 + r() * 8, sp: 5 + r() * 4 }));
  return (ctx, t) => {
    ctx.strokeStyle = 'rgba(170,200,255,0.5)'; ctx.lineWidth = 1;
    for (const d of drops) {
      d.y += d.sp; d.x -= 1.2;
      if (d.y > GROUND) { d.y = -d.len; d.x = r() * W; }
      ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - 1.2, d.y + d.len); ctx.stroke();
    }
    // occasional lightning flash
    if (Math.floor(t) % 300 < 3) { ctx.fillStyle = 'rgba(200,220,255,0.25)'; ctx.fillRect(0, 0, W, GROUND); }
  };
}
function crowdFx(seed = 2, baseY = 70, rows = 3) {
  const r = rng(seed);
  // positions of "heads" that flicker/bounce slightly
  const heads = [];
  for (let row = 0; row < rows; row++) for (let hx = 4; hx < W; hx += 9) heads.push({ x: hx + (row % 2) * 4, y: baseY + row * 14, ph: r() * 6.28, row });
  return (ctx, t) => {
    for (const h of heads) {
      const bob = Math.sin(t * 0.08 + h.ph) * 1.4;
      ctx.fillStyle = ['#3a2c4a', '#463656', '#524064'][h.row % 3];
      ctx.beginPath(); ctx.arc(h.x, h.y + bob, 3, 0, 7); ctx.fill();
      // crowd cameras/flashes
      if ((Math.floor(t) + h.x) % 140 < 2 && Math.random() < 0.3) { ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(h.x) - 1, Math.round(h.y + bob) - 1, 2, 2); }
    }
  };
}
function fireflyFx(seed = 3) {
  const r = rng(seed);
  const fl = Array.from({ length: 24 }, () => ({ x: r() * W, y: 60 + r() * (GROUND - 80), ph: r() * 6.28, sp: 0.2 + r() * 0.3 }));
  return (ctx, t) => {
    for (const f of fl) {
      f.x += Math.sin(t * 0.02 + f.ph) * f.sp; f.y += Math.cos(t * 0.03 + f.ph) * 0.2;
      const a = 0.4 + 0.4 * Math.sin(t * 0.1 + f.ph);
      ctx.fillStyle = `rgba(255,240,150,${a})`; ctx.fillRect(Math.round(f.x), Math.round(f.y), 2, 2);
    }
  };
}

// ---- image-based stages: detailed pixel art (AI-generated) reduced to the game's resolution and palette ----
// The backdrop extends up to the horizon; the floor, lines and puddles are still drawn by the game (drawFloor).
const imageCache = {};
function buildImageStage(im, floor) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  // the images have ~25% floor at the bottom: they are used down to a bit below the wall/floor line (≈86% of the height), so that
  // that strip of street/concrete connects with the game's floor, which starts at the horizon
  const ratio = W / HORIZON; let sh = im.height * 0.86, sw = sh * ratio;
  if (sw > im.width) { sw = im.width; sh = sw / ratio; }
  x.imageSmoothingQuality = 'high';
  x.drawImage(im, (im.width - sw) / 2, 0, sw, sh, 0, 0, W, HORIZON);
  const img = x.getImageData(0, 0, W, HORIZON), d = img.data, STEP = 20; // reduced palette: ~13 levels per channel
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = Math.min(255, Math.round(d[i + k] / STEP) * STEP);
  x.putImageData(img, 0, 0);
  drawFloor(x, floor);
  return c;
}
const loadImageStage = (key, file, floor) => new Promise((done) => {
  const im = new Image();
  im.onload = () => { imageCache[key] = buildImageStage(im, floor); done(); };
  im.onerror = () => { console.warn('[stages] failed to load', file); done(); };
  im.src = file;
});
/** Resolves when the image-based stages are ready (otherwise they fall back to the city one). */
export const stagesReady = Promise.all([
  loadImageStage('alley', 'assets/stages/alley.jpg', 'alley'),
  loadImageStage('gym', 'assets/stages/gym.jpg', 'gym'),
]);

// catalog of default stages
export const STAGES = {
  city: { name: 'Night city', make: cityNight, fx: () => fireflyFx(11) },
  dojo: { name: 'Dojo at sunset', make: sunsetDojo, fx: () => fireflyFx(5) },
  rooftop: { name: 'Rainy rooftop', make: rooftop, fx: () => rainFx(21) },
  ring: { name: 'Boxing ring', make: boxingRing, fx: () => crowdFx(31, 82, 3) },
  alley: { name: 'Neon alley', make: () => imageCache.alley || cityNight(), fx: () => rainFx(7) },
  gym: { name: 'Underground gym', make: () => imageCache.gym || cityNight(), fx: () => fireflyFx(13) },
};
export const STAGE_KEYS = Object.keys(STAGES);

/** Returns { name, bg, fx } for a stage key (or a random one). */
export function makeStage(key) {
  if (!key || key === 'random') key = STAGE_KEYS[Math.floor(Math.random() * STAGE_KEYS.length)];
  const def = STAGES[key] || STAGES.city;
  return { name: def.name, bg: def.make(), fx: def.fx() };
}
