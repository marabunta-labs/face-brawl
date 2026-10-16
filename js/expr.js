// Facial expressions: from a face sprite (one damage stage) and the landmarks,
// produces a variant with the expression applied by WARPING the real face (eyelids that
// close, a dropping jaw, rising mouth corners, lowering brows) and drawing on top what
// the photo lacks (mouth cavity with teeth and tongue, lashes, defined brows,
// tears). In pixel art the warps use "nearest neighbor" sampling (creating no
// new colors) and the drawings are 1 px lines; in HD, interpolation and smooth strokes.
//
// Expressions:
//   normal  · angry (punch/endure)  · shout (kick/super: shout)
//   hurt (hit) · ouch (hard hit)  · strain (blocking) · dazed (KO/stunned)
//   tired (low health) · happy (victory)
import { lmToPx, expandLandmarks } from './damage.js';

export const EXPRESSIONS = ['normal', 'angry', 'shout', 'hurt', 'ouch', 'strain', 'dazed', 'tired', 'happy'];

// cache: for each base canvas, an expr->canvas map (avoids regenerating every frame)
const cache = new WeakMap();
const INK = '#1b1026', MOUTH = '#32101c', TONGUE = '#c4505e', TEETH = '#f4efe6', TEAR = '#9ad8ff';

/**
 * Returns a canvas with the expression applied (cached per base canvas + expr).
 * @param {HTMLCanvasElement} src  face sprite (damage stage)
 * @param {object} lmN             the fighter's normalized landmarks (0..1)
 * @param {string} expr
 * @param {boolean} soft           HD face (smooth strokes) or pixel art (1 px lines)
 */
export function applyExpression(src, lmN, expr, soft = false) {
  if (expr === 'normal') return src;
  let m = cache.get(src);
  if (!m) { m = {}; cache.set(src, m); }
  return m[expr] || (m[expr] = renderExpression(src, lmN, expr, soft));
}

function renderExpression(src, lmN, expr, soft) {
  const N = src.width, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0);
  const L = expandLandmarks(lmToPx(lmN, N), N);
  const u = Math.hypot(L.eyeR.x - L.eyeL.x, L.eyeR.y - L.eyeL.y);
  const thick = soft ? Math.max(1.2, u * 0.035) : 1;
  const outward = (e) => (e === L.eyeL ? -1 : 1); // away from the face center
  const lipsX = L.lips.map((p) => p.x), lipsY = L.lips.map((p) => p.y);
  const mw = (Math.max(...lipsX) - Math.min(...lipsX)) / 2;       // half-width of the mouth
  const mTop = Math.min(...lipsY), mBot = Math.max(...lipsY), mMid = (mTop + mBot) / 2;

  // ---------- 1) warps on the face pixels ----------
  const img = ctx.getImageData(0, 0, N, N);
  /** The content of the zone (cx,cy,radius R) is shifted by (dx,dy) with smooth falloff. */
  const warp = (cx, cy, R, dx, dy) => {
    const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(N - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(N - 1, Math.ceil(cy + R));
    const prev = new Uint8ClampedArray(img.data), d = img.data;
    const at = (x, y, k) => prev[(Math.min(N - 1, Math.max(0, y)) * N + Math.min(N - 1, Math.max(0, x))) * 4 + k];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const r2 = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / (R * R);
      if (r2 >= 1) continue;
      const f = (1 - r2) * (1 - r2), sx = x + 0.5 - dx * f, sy = y + 0.5 - dy * f, i = (y * N + x) * 4;
      // only the color moves (the silhouette does not change) and color is never taken from outside the face
      if (!soft) { const qx = Math.floor(sx), qy = Math.floor(sy); if (d[i + 3] < 128 || at(qx, qy, 3) < 128) continue; for (let k = 0; k < 3; k++) d[i + k] = at(qx, qy, k); continue; } // pixel art: no color blending
      const ix = Math.floor(sx - 0.5), iy = Math.floor(sy - 0.5), fx = sx - 0.5 - ix, fy = sy - 0.5 - iy;
      if (d[i + 3] < 128 || (at(ix, iy, 3) + at(ix + 1, iy, 3) + at(ix, iy + 1, 3) + at(ix + 1, iy + 1, 3)) < 4 * 200) continue;
      for (let k = 0; k < 3; k++) d[i + k] = (at(ix, iy, k) * (1 - fx) + at(ix + 1, iy, k) * fx) * (1 - fy) + (at(ix, iy + 1, k) * (1 - fx) + at(ix + 1, iy + 1, k) * fx) * fy;
    }
  };
  /** Squints the eyes: the upper eyelid lowers and the lower one rises (k: 0..1). */
  const squint = (k) => {
    for (const e of [L.eyeL, L.eyeR]) {
      warp(e.x, e.y - u * 0.09, u * 0.3, 0, u * 0.08 * k);
      warp(e.x, e.y + u * 0.1, u * 0.26, 0, -u * 0.05 * k);
    }
  };
  /** Open jaw: the lower lip and chin drop. */
  const jaw = (k) => warp(L.mouth.x, mBot + u * 0.04, u * 0.38, 0, u * 0.11 * k);
  /** Mouth corners: dy<0 = smile, dy>0 = sad grimace. */
  const corners = (dy) => { warp(L.mouth.x - mw, mMid, u * 0.2, 0, dy); warp(L.mouth.x + mw, mMid, u * 0.2, 0, dy); };

  // ---------- 2) drawing on top ----------
  const line = (x0, y0, x1, y1, color = INK, w = thick, alpha = 1) => {
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.strokeStyle = color;
    if (soft) { ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
    else {
      let x = Math.round(x0), y = Math.round(y0); const X = Math.round(x1), Y = Math.round(y1);
      const dx = Math.abs(X - x), dy = -Math.abs(Y - y), sx = x < X ? 1 : -1, sy = y < Y ? 1 : -1;
      let err = dx + dy;
      for (;;) { ctx.fillRect(x, y, 1, 1); if (x === X && y === Y) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x += sx; } if (e2 <= dx) { err += dx; y += sy; } }
    }
    ctx.restore();
  };
  const blob = (cx, cy, rx, ry, color, alpha = 1) => {
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = color;
    if (soft) { ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); }
    else for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) ctx.fillRect(x, y, 1, 1);
    }
    ctx.restore();
  };
  /** Open mouth cavity: dark interior, teeth on top and tongue below. */
  const openMouth = (wFrac, hU, { teeth = true, tongue = true } = {}) => {
    const cx = L.mouth.x, cy = mMid + u * 0.03, rx = Math.max(1.4, mw * wFrac), ry = Math.max(1.2, u * hU);
    blob(cx, cy, rx + (soft ? 0 : 0.4), ry + (soft ? 0 : 0.4), INK);       // outline
    blob(cx, cy, rx, ry, MOUTH);
    if (teeth) blob(cx, cy - ry * 0.62, rx * 0.78, Math.max(0.7, ry * 0.3), TEETH, 0.95);
    if (tongue) blob(cx, cy + ry * 0.55, rx * 0.55, Math.max(0.7, ry * 0.38), TONGUE);
  };
  /** Real brows: the detected brow tilts (k>0 anger: inner end down and outer end up; k<0 pain: the opposite). */
  const browTilt = (k) => {
    for (const e of [L.eyeL, L.eyeR]) {
      const b = e === L.eyeL ? L.browL : L.browR, o = outward(e), r = u * 0.24;
      warp(b.x - o * u * 0.2, b.y, r, o * u * 0.04 * k, u * 0.17 * k);   // inner side
      warp(b.x + o * u * 0.2, b.y, r, -o * u * 0.03 * k, -u * 0.1 * k); // outer side
    }
  };
  /**
   * Clenched teeth: two rows (upper and lower) separated by the bite line,
   * shaped like the mouth (rounded, slightly darker ends), tooth tone taken
   * from the photo's skin and lip shadow around it.
   */
  const grit = (wFrac) => {
    const cx = L.mouth.x, cy = mMid + u * 0.01, hw = Math.max(3, mw * wFrac), hh = Math.max(1.5, u * 0.075);
    // tooth = off-white mixed with a bit of the photo's skin (not a "pasted-on" white)
    const sk = ctx.getImageData(Math.round(L.nose.x), Math.round(L.nose.y), 1, 1).data;
    const tooth = [0, 1, 2].map((k) => Math.round([244, 239, 230][k] * 0.86 + sk[k] * 0.14));
    const band = new Map(), key = (x, y) => y * 4096 + x;
    const x0 = Math.floor(cx - hw), x1 = Math.ceil(cx + hw);
    for (let x = x0; x <= x1; x++) {
      const sx = (x + 0.5 - cx) / hw; if (Math.abs(sx) >= 1) continue;
      const half = hh * Math.pow(1 - Math.pow(Math.abs(sx), 5), 0.6), curve = -sx * sx * hh * 0.7; // thinner, slightly raised ends
      for (let y = Math.floor(cy + curve - half); y <= Math.ceil(cy + curve + half); y++) if (Math.abs(y + 0.5 - cy - curve) <= half + 0.01) band.set(key(x, y), [x, y, sx, curve]);
    }
    ctx.save();
    // lip shadow/outline around the band
    for (const [, [x, y]] of band) for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!band.has(key(x + ox, y + oy))) { ctx.fillStyle = INK; ctx.globalAlpha = 0.8; ctx.fillRect(x + ox, y + oy, 1, 1); }
    ctx.globalAlpha = 1;
    for (const [, [x, y, sx, curve]] of band) {
      const dark = Math.abs(sx) ** 2 * 0.3, row = y + 0.5 - cy - curve;           // darker toward the mouth corners
      let c = tooth.map((v) => v * (1 - dark));
      const bite = Math.abs(row) < 0.5 && hh >= 1.5;                              // bite line
      const gap = Math.floor((x - x0) / Math.max(2, hw * 0.34) + (row < 0 ? 0 : 0.5)) !== Math.floor((x - 1 - x0) / Math.max(2, hw * 0.34) + (row < 0 ? 0 : 0.5)); // staggered gaps between teeth
      if (bite) c = c.map((v) => v * 0.62); else if (gap) c = c.map((v) => v * 0.8);
      if (row < -hh * 0.55) c = c.map((v) => v * 0.9);                              // shadow under the upper lip
      ctx.fillStyle = `rgb(${c.map(Math.round)})`; ctx.fillRect(x, y, 1, 1);
    }
    ctx.restore();
  };
  const brows = (angle, thickMul = 1.25) => { // angle>0: they draw together downward (anger)
    for (const e of [L.eyeL, L.eyeR]) {
      const o = outward(e), by = e.y - u * 0.2;
      line(e.x + o * u * 0.27, by - u * 0.1 * angle, e.x - o * u * 0.2, by + u * 0.09 * angle, INK, thick * thickMul);
    }
  };
  const lashes = (k = 1) => { // closed eye: curved line of lashes
    for (const e of [L.eyeL, L.eyeR]) {
      line(e.x - u * 0.2, e.y + u * 0.01, e.x, e.y + u * 0.05, INK, thick, k);
      line(e.x, e.y + u * 0.05, e.x + u * 0.2, e.y + u * 0.01, INK, thick, k);
    }
  };
  const tear = (e) => { const o = outward(e); blob(e.x + o * u * 0.24, e.y + u * 0.2, Math.max(0.8, u * 0.035), Math.max(1.1, u * 0.06), TEAR, 0.9); };

  switch (expr) {
    case 'angry': // anger: steeply tilted brows, drooping eyelids, clenched teeth
      squint(0.3); browTilt(1); ctx.putImageData(img, 0, 0); grit(0.62); break;
    case 'shout': // attack shout (kiai): mouth wide open and furious brows
      squint(0.35); browTilt(0.9); jaw(0.8); ctx.putImageData(img, 0, 0); openMouth(0.82, 0.14); break;
    case 'hurt': // hit: squeezed eyes, pained brows, open mouth
      squint(0.85); jaw(0.55); ctx.putImageData(img, 0, 0); lashes(0.85);
      for (const e of [L.eyeL, L.eyeR]) line(e.x - outward(e) * u * 0.1, e.y - u * 0.16, e.x + outward(e) * u * 0.2, e.y - u * 0.21, INK, thick, 0.8);
      corners(u * 0.04); openMouth(0.78, 0.1); break;
    case 'ouch': // hard hit: eyes shut tight, slack jaw and tears
      squint(1); jaw(1); corners(u * 0.03); ctx.putImageData(img, 0, 0); lashes(1);
      for (const e of [L.eyeL, L.eyeR]) { line(e.x - outward(e) * u * 0.12, e.y - u * 0.15, e.x + outward(e) * u * 0.22, e.y - u * 0.24, INK, thick, 0.9); tear(e); }
      openMouth(0.9, 0.16); break;
    case 'strain': // taking a hit: eyes almost shut and clenched teeth
      squint(0.7); browTilt(0.9); ctx.putImageData(img, 0, 0); lashes(0.8); grit(0.58); break;
    case 'dazed': // stunned: drooping eyelids, uneven eyes and tongue out
      squint(0.5); jaw(0.45); ctx.putImageData(img, 0, 0);
      line(L.eyeL.x - u * 0.2, L.eyeL.y - u * 0.04, L.eyeL.x + u * 0.2, L.eyeL.y - u * 0.01, INK, thick, 0.7);
      line(L.eyeR.x - u * 0.2, L.eyeR.y - u * 0.02, L.eyeR.x + u * 0.2, L.eyeR.y - u * 0.05, INK, thick, 0.7);
      openMouth(0.38, 0.06, { teeth: false, tongue: false });
      blob(L.mouth.x + mw * 0.15, mBot + u * 0.1, Math.max(1.3, mw * 0.28), Math.max(1.4, u * 0.1), TONGUE); break;
    case 'tired': // tired: half-closed eyelids and slightly open mouth
      squint(0.4); jaw(0.3); corners(u * 0.02); ctx.putImageData(img, 0, 0); openMouth(0.3, 0.045, { teeth: false, tongue: false }); break;
    case 'happy': // big smile: mouth corners up and cheeks raised
      corners(-u * 0.07);
      for (const e of [L.eyeL, L.eyeR]) warp(e.x, e.y + u * 0.14, u * 0.28, 0, -u * 0.05);
      ctx.putImageData(img, 0, 0);
      for (const e of [L.eyeL, L.eyeR]) blob(e.x + outward(e) * u * 0.1, e.y + u * 0.34, u * 0.14, u * 0.09, '#ffd2b4', 0.12);
      break;
    default: ctx.putImageData(img, 0, 0);
  }

  // clip to the face silhouette (nothing is painted outside; the dropping jaw does not enlarge it)
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  return c;
}
