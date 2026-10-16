// Accessories for the evil clone (mustache, glasses or eye patch): drawn over each
// damage stage of the face, so they later deform with the expressions and sit under the
// wounds just like the face itself. Pixel art: 1 px; HD: soft strokes.
import { lmToPx, expandLandmarks } from './damage.js';

export const ACCESSORIES = ['mustache', 'glasses', 'patch'];
const INK = '#16101c', LENS = '#9ad8ff';

function draw(src, lmN, kind, soft, side) {
  const N = src.width, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0);
  const L = expandLandmarks(lmToPx(lmN, N), N);
  const u = Math.hypot(L.eyeR.x - L.eyeL.x, L.eyeR.y - L.eyeL.y);
  const th = soft ? Math.max(1.6, u * 0.05) : 1;
  const out = (e) => (e === L.eyeL ? -1 : 1);
  const px = (X, Y) => x.fillRect(Math.floor(X), Math.floor(Y), 1, 1);

  const ellipse = (cx, cy, rx, ry, color, { ring = 0, alpha = 1 } = {}) => {
    x.save(); x.fillStyle = x.strokeStyle = color; x.globalAlpha = alpha;
    if (soft) {
      x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      if (ring) { x.lineWidth = ring; x.stroke(); } else x.fill();
    } else {
      for (let Y = Math.floor(cy - ry - 1); Y <= Math.ceil(cy + ry + 1); Y++) for (let X = Math.floor(cx - rx - 1); X <= Math.ceil(cx + rx + 1); X++) {
        const d = ((X + 0.5 - cx) / rx) ** 2 + ((Y + 0.5 - cy) / ry) ** 2;
        const inner = ring ? ((X + 0.5 - cx) / (rx - ring)) ** 2 + ((Y + 0.5 - cy) / (ry - ring)) ** 2 : -1;
        if (d <= 1 && (!ring || inner > 1)) px(X, Y);
      }
    }
    x.restore();
  };
  const line = (x0, y0, x1, y1, color = INK, w = th) => {
    x.save(); x.fillStyle = x.strokeStyle = color;
    if (soft) { x.lineWidth = w; x.lineCap = 'round'; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke(); }
    else {
      let X = Math.round(x0), Y = Math.round(y0); const X1 = Math.round(x1), Y1 = Math.round(y1);
      const dx = Math.abs(X1 - X), dy = -Math.abs(Y1 - Y), sx = X < X1 ? 1 : -1, sy = Y < Y1 ? 1 : -1; let err = dx + dy;
      for (;;) { px(X, Y); if (X === X1 && Y === Y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; X += sx; } if (e2 <= dx) { err += dx; Y += sy; } }
    }
    x.restore();
  };

  if (kind === 'mustache') {
    const top = Math.min(...L.lips.map((p) => p.y)), my = L.nose.y + (top - L.nose.y) * 0.55;
    const mw = (Math.max(...L.lips.map((p) => p.x)) - Math.min(...L.lips.map((p) => p.x))) / 2;
    const rx = Math.max(2, mw * 0.62), ry = Math.max(1.2, u * 0.1);
    for (const s of [-1, 1]) { // two lobes that droop toward the corners of the mouth
      ellipse(L.mouth.x + s * rx * 0.78, my + ry * 0.35, rx, ry, INK);
      ellipse(L.mouth.x + s * rx * 1.45, my + ry * 1.2, rx * 0.5, ry * 0.8, INK);
    }
    ellipse(L.mouth.x, my - ry * 0.1, rx * 0.5, ry * 0.9, INK);
  } else if (kind === 'glasses') {
    const r = u * 0.27;
    for (const e of [L.eyeL, L.eyeR]) {
      ellipse(e.x, e.y, r, r * 0.82, LENS, { alpha: 0.2 });
      ellipse(e.x, e.y, r, r * 0.82, INK, { ring: soft ? th : 1.05 });
      line(e.x + out(e) * r, e.y - r * 0.2, e.x + out(e) * (r + u * 0.28), e.y - r * 0.3); // sideburn
    }
    line(L.eyeL.x + r, L.eyeL.y - r * 0.15, L.eyeR.x - r, L.eyeR.y - r * 0.15); // bridge
  } else if (kind === 'patch') {
    const e = side ? L.eyeR : L.eyeL, o = out(e);
    // strap: crosses the forehead diagonally to the opposite side
    line(e.x - o * u * 0.1, e.y - u * 0.15, e.x - o * u * 1.1, e.y - u * 0.75, INK, th * 1.3);
    line(e.x + o * u * 0.12, e.y - u * 0.12, e.x + o * u * 0.9, e.y - u * 0.55, INK, th * 1.3);
    ellipse(e.x, e.y + u * 0.01, u * 0.26, u * 0.22, INK);
    ellipse(e.x - o * u * 0.07, e.y - u * 0.06, u * 0.07, u * 0.05, '#4a3f58', { alpha: 0.8 }); // highlight
  }
  x.globalCompositeOperation = 'destination-in'; x.drawImage(src, 0, 0); // nothing outside the silhouette
  return c;
}

/** Returns the fighter with the accessory applied to all its stages (the canvases are replaced). */
export function addAccessory(fighter, kind) {
  if (!fighter?.stages || !fighter.lmN || !kind) return fighter;
  const side = Math.random() < 0.5 ? 0 : 1;
  fighter.stages = fighter.stages.map((s) => draw(s, fighter.lmN, kind, !!fighter.soft, side));
  if (fighter.alt) fighter.alt = fighter.alt.map?.((s) => draw(s, fighter.lmN, kind, !!fighter.soft, side)) ?? fighter.alt;
  fighter.accessory = kind;
  return fighter;
}
/** Accessories that suit a body: the Female Boxer does not wear a mustache. */
export const accessoriesFor = (body) => (body === 'female-sprite' || body === 'female') ? ACCESSORIES.filter((k) => k !== 'mustache') : ACCESSORIES;
export const randomAccessory = (body) => { const l = accessoriesFor(body); return l[Math.floor(Math.random() * l.length)]; };
