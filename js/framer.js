// Facial feature editor: shows over the photo what the AI detected
// (face outline, eyes, brows, nose, mouth) and lets you drag those points
// to correct them. Returns the adjusted features (feat), from which the
// sprite is built. On the right, a live preview of the result.
import { buildFighter } from './face.js';
import { t } from './i18n.js';

/**
 * @param {HTMLCanvasElement} src  full photo
 * @param {object|null} feat       detected features (or null if nothing was detected)
 * @returns {Promise<object|null>} edited feat, or null if cancelled
 */
export function openFramer(src, feat, hair = null) {
  return new Promise((resolve) => {
    // If nothing was detected, we generate default features centered on the photo
    const data = feat ? cloneFeat(feat) : defaultFeat(src);

    const dlg = document.createElement('dialog');
    dlg.className = 'framer';
    dlg.innerHTML = `
      <h2>${t('framer.title')}</h2>
      <p class="fhelp">${t('framer.help')}</p>
      <div class="fmain">
        <div class="fwrap">
          <canvas class="fphoto"></canvas>
          <canvas class="foverlay"></canvas>
        </div>
        <div class="fprevRow">
          <span class="fprevLbl">${t('framer.sprite')}</span>
          <canvas class="fprev" width="96" height="96"></canvas>
          <button class="fauto" type="button" title="${t('framer.autoTip')}">${t('framer.auto')}</button>
        </div>
      </div>
      <div class="fbtns">
        <button class="fcancel" type="button">${t('framer.cancel')}</button>
        <button class="fok" type="button">${t('framer.ok')}</button>
      </div>`;
    document.body.append(dlg);

    const photo = dlg.querySelector('.fphoto');
    const over = dlg.querySelector('.foverlay');
    const prev = dlg.querySelector('.fprev');
    const pctx = prev.getContext('2d');
    pctx.imageSmoothingEnabled = false;

    const MAXW = Math.min(380, Math.round(window.innerWidth * 0.6));
    const scale = Math.min(1, MAXW / src.width);
    const vw = Math.round(src.width * scale), vh = Math.round(src.height * scale);
    for (const c of [photo, over]) { c.width = vw; c.height = vh; }
    photo.getContext('2d').drawImage(src, 0, 0, vw, vh);
    const octx = over.getContext('2d');

    const V = (p) => ({ x: p.x * scale, y: p.y * scale });   // src -> view
    const S = (p) => ({ x: p.x / scale, y: p.y / scale });   // view -> src

    // --- editable handles: each one moves a point or a group ---
    // Outline: we take 8 representative vertices of the oval so as not to overcrowd.
    const ovalIdx = pickRing(data.faceOval.length, 10);
    const handles = [];
    ovalIdx.forEach((i) => handles.push({ kind: 'oval', idx: i, color: '#fff27a', r: 5 }));
    handles.push({ kind: 'pt', key: 'eyeRc', color: '#6df0ff', r: 6, label: t('framer.eye') });
    handles.push({ kind: 'pt', key: 'eyeLc', color: '#6df0ff', r: 6, label: t('framer.eye') });
    handles.push({ kind: 'pt', key: 'noseTip', color: '#ff8a3a', r: 6, label: t('framer.nose') });
    handles.push({ kind: 'brow', side: 'browR', color: '#b78cff', r: 5 });
    handles.push({ kind: 'brow', side: 'browL', color: '#b78cff', r: 5 });
    handles.push({ kind: 'mouth', color: '#ff6b7d', r: 6, label: t('framer.mouth') });

    const mouthC = () => centroid(data.lips);
    const browC = (side) => centroid(data[side]);
    const handlePos = (h) => {
      if (h.kind === 'oval') return data.faceOval[h.idx];
      if (h.kind === 'pt') return data[h.key];
      if (h.kind === 'brow') return browC(h.side);
      if (h.kind === 'mouth') return mouthC();
    };
    const moveHandle = (h, p) => {
      if (h.kind === 'oval') {
        // soft deformation: the moved point drags its neighbors along the ring
        const n = data.faceOval.length;
        const cur = data.faceOval[h.idx];
        const d = { x: p.x - cur.x, y: p.y - cur.y };
        const reach = 4; // number of neighbors affected on each side
        for (let k = -reach; k <= reach; k++) {
          const j = (h.idx + k + n) % n;
          const w = Math.exp(-(k * k) / (2 * (reach / 2) ** 2)); // Gaussian
          data.faceOval[j] = { x: data.faceOval[j].x + d.x * w, y: data.faceOval[j].y + d.y * w };
        }
      }
      else if (h.kind === 'pt') {
        const d = { x: p.x - data[h.key].x, y: p.y - data[h.key].y };
        data[h.key] = { x: p.x, y: p.y };
        // also move the eyelid polygon so the drawing lines up
        const poly = h.key === 'eyeRc' ? data.eyeR : h.key === 'eyeLc' ? data.eyeL : null;
        if (poly) for (const q of poly) { q.x += d.x; q.y += d.y; }
      } else if (h.kind === 'brow') {
        const c = browC(h.side), d = { x: p.x - c.x, y: p.y - c.y };
        for (const q of data[h.side]) { q.x += d.x; q.y += d.y; }
      } else if (h.kind === 'mouth') {
        const c = mouthC(), d = { x: p.x - c.x, y: p.y - c.y };
        for (const q of data.lips) { q.x += d.x; q.y += d.y; }
      }
    };

    let prevTimer = 0;
    const refreshPreview = () => {
      clearTimeout(prevTimer);
      prevTimer = setTimeout(() => {
        try {
          const fighter = buildFighter(src, data, { preview: true, hair });
          pctx.clearRect(0, 0, 96, 96);
          for (let y = 0; y < 96; y += 12) for (let x = 0; x < 96; x += 12) {
            pctx.fillStyle = ((x + y) / 12) % 2 ? '#2a1b3e' : '#1b1026';
            pctx.fillRect(x, y, 12, 12);
          }
          pctx.imageSmoothingEnabled = false;
          pctx.drawImage(fighter.stages[0], 0, 0, 96, 96);
        } catch (e) { /* during fast drags */ }
      }, 80);
    };

    function drawOverlay() {
      octx.clearRect(0, 0, vw, vh);
      // face outline as a smooth curve (closed cardinal spline)
      strokeSmooth(data.faceOval, 'rgba(255,242,122,0.95)', 2);
      // eyelids, brows and lips as thin polylines
      strokePoly(data.eyeR, '#6df0ff'); strokePoly(data.eyeL, '#6df0ff');
      strokePoly(data.browR, '#b78cff', false); strokePoly(data.browL, '#b78cff', false);
      strokePoly(data.lips, '#ff6b7d');
      // handles (drag points)
      for (const h of handles) {
        const v = V(handlePos(h));
        octx.fillStyle = h.color;
        octx.strokeStyle = '#1b1026'; octx.lineWidth = 2;
        octx.beginPath(); octx.arc(v.x, v.y, h.r, 0, 7); octx.fill(); octx.stroke();
      }
      refreshPreview();
    }
    function strokePoly(pts, color, close = true) {
      if (!pts || !pts.length) return;
      octx.strokeStyle = color; octx.lineWidth = 1.5;
      octx.beginPath();
      pts.forEach((p, i) => { const v = V(p); i ? octx.lineTo(v.x, v.y) : octx.moveTo(v.x, v.y); });
      if (close) octx.closePath();
      octx.stroke();
    }
    // Closed cardinal curve passing through all the points (smooth outline).
    function strokeSmooth(pts, color, lw) {
      if (!pts || pts.length < 3) return;
      const v = pts.map(V);
      const n = v.length;
      octx.strokeStyle = color; octx.lineWidth = lw;
      octx.beginPath();
      octx.moveTo(v[0].x, v[0].y);
      for (let i = 0; i < n; i++) {
        const p0 = v[(i - 1 + n) % n], p1 = v[i], p2 = v[(i + 1) % n], p3 = v[(i + 2) % n];
        // Catmull-Rom -> Bézier
        const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
        const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
        octx.bezierCurveTo(c1x, c1y, c2x, c2y, p2.x, p2.y);
      }
      octx.closePath();
      octx.stroke();
    }

    // --- interaction ---
    let dragging = null;
    const localPt = (e) => {
      const r = over.getBoundingClientRect();
      const t = e.touches ? e.touches[0] : e;
      return { x: ((t.clientX - r.left) / r.width) * vw, y: ((t.clientY - r.top) / r.height) * vh };
    };
    const pick = (pt) => {
      let best = null, bd = 16 * 16;
      for (const h of handles) {
        const v = V(handlePos(h));
        const dd = (v.x - pt.x) ** 2 + (v.y - pt.y) ** 2;
        if (dd < bd) { bd = dd; best = h; }
      }
      return best;
    };
    const down = (e) => { e.preventDefault(); dragging = pick(localPt(e)); };
    const move = (e) => {
      if (!dragging) return; e.preventDefault();
      moveHandle(dragging, S(localPt(e)));
      drawOverlay();
    };
    const up = () => { dragging = null; };

    over.addEventListener('mousedown', down);
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
    over.addEventListener('touchstart', down, { passive: false });
    over.addEventListener('touchmove', move, { passive: false });
    addEventListener('touchend', up);

    function cleanup(result) {
      clearTimeout(prevTimer);
      removeEventListener('mousemove', move);
      removeEventListener('mouseup', up);
      removeEventListener('touchend', up);
      dlg.close(); dlg.remove(); resolve(result);
    }
    dlg.querySelector('.fok').addEventListener('click', () => cleanup(data));
    dlg.querySelector('.fcancel').addEventListener('click', () => cleanup(null));
    dlg.querySelector('.fauto').addEventListener('click', () => {
      const fresh = feat ? cloneFeat(feat) : defaultFeat(src);
      Object.assign(data, fresh);
      drawOverlay();
    });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); cleanup(null); });

    dlg.showModal();
    drawOverlay();
  });
}

// ---------- utilities ----------
const centroid = (pts) => { let x = 0, y = 0; for (const p of pts) { x += p.x; y += p.y; } return { x: x / pts.length, y: y / pts.length }; };

/** Deep-clones the feat arrays/points we are going to edit. */
function cloneFeat(feat) {
  const cp = (a) => a.map((p) => ({ x: p.x, y: p.y }));
  const cpt = (p) => ({ x: p.x, y: p.y });
  return {
    all: feat.all,
    faceOval: cp(feat.faceOval),
    eyeR: cp(feat.eyeR), eyeL: cp(feat.eyeL),
    eyeRc: cpt(feat.eyeRc), eyeLc: cpt(feat.eyeLc),
    browR: cp(feat.browR), browL: cp(feat.browL),
    lips: cp(feat.lips),
    noseBridge: cp(feat.noseBridge), noseBase: cp(feat.noseBase),
    noseTip: cpt(feat.noseTip), chin: cpt(feat.chin),
    foreheadTop: cpt(feat.foreheadTop), betweenEyes: cpt(feat.betweenEyes),
  };
}

/** Default features if the AI detected nothing: oval + centered features. */
function defaultFeat(src) {
  const w = src.width, h = src.height;
  const cx = w / 2, cy = h * 0.46, rx = Math.min(w, h) * 0.28, ry = Math.min(w, h) * 0.36;
  const oval = [];
  for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2 - Math.PI / 2; oval.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry }); }
  const eyeDy = ry * 0.1, eyeDx = rx * 0.42;
  const ring = (c, r) => Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2; return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r * 0.5 }; });
  const eyeRc = { x: cx - eyeDx, y: cy - eyeDy }, eyeLc = { x: cx + eyeDx, y: cy - eyeDy };
  const noseTip = { x: cx, y: cy + ry * 0.28 };
  const mouthC = { x: cx, y: cy + ry * 0.62 };
  const lips = Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return { x: mouthC.x + Math.cos(a) * rx * 0.4, y: mouthC.y + Math.sin(a) * ry * 0.12 }; });
  const brow = (c) => Array.from({ length: 5 }, (_, i) => ({ x: c.x - eyeDx * 0.5 + (i / 4) * eyeDx, y: c.y - ry * 0.22 }));
  return {
    all: [], faceOval: oval,
    eyeR: ring(eyeRc, eyeDx * 0.6), eyeL: ring(eyeLc, eyeDx * 0.6),
    eyeRc, eyeLc, browR: brow(eyeRc), browL: brow(eyeLc),
    lips, noseBridge: [], noseBase: [],
    noseTip, chin: { x: cx, y: cy + ry }, foreheadTop: { x: cx, y: cy - ry }, betweenEyes: { x: cx, y: cy - eyeDy },
  };
}

/** Picks n indices spread around a ring of length len. */
function pickRing(len, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(Math.round((i * len) / n) % len);
  return out;
}
