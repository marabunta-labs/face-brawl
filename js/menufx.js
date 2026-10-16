// Animated menu background: pixel-art synthwave scene (striped sun, mountains, advancing
// perspective grid, stars, lightning and embers). It is drawn at low resolution and the CSS
// scales it without smoothing. It pauses itself when the menu is hidden (during a fight).
const RW = 256, RH = 144, HZ = 78; // internal resolution and horizon line

export function startMenuFx(canvas, setupEl) {
  canvas.width = RW; canvas.height = RH;
  const g = canvas.getContext('2d');
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const stars = Array.from({ length: 70 }, () => ({ x: rnd() * RW, y: rnd() * (HZ - 8), p: rnd() * 6.28, s: 0.5 + rnd() }));
  const embers = Array.from({ length: 36 }, () => ({ x: rnd() * RW, y: rnd() * RH, v: 0.12 + rnd() * 0.35, p: rnd() * 6.28, c: rnd() }));
  const ridge = (off, amp, step, seedK) => { const pts = []; for (let x = 0; x <= RW + step; x += step) pts.push(Math.sin(x * 0.045 + seedK) * amp + Math.sin(x * 0.11 + seedK * 2) * amp * 0.5 + off); return pts; };
  const far = ridge(HZ - 14, 9, 4, 1), near = ridge(HZ - 5, 6, 4, 5);
  let t = 0, bolt = 0, shoot = null, mx = 0, tmx = 0;
  addEventListener('pointermove', (e) => { tmx = e.clientX / innerWidth - 0.5; });

  const frame = () => {
    requestAnimationFrame(frame);
    if (setupEl.hidden || document.hidden) return;
    t += 1; mx += (tmx - mx) * 0.05;
    // banded sky
    const bands = ['#0d0420', '#160836', '#220a4a', '#340c5a', '#4c1066', '#6e1470', '#9a1c76', '#c4307a', '#ec5a70', '#ff8a5a'];
    for (let i = 0; i < bands.length; i++) { g.fillStyle = bands[i]; g.fillRect(0, Math.floor((i * HZ) / bands.length), RW, Math.ceil(HZ / bands.length) + 1); }
    // stars
    for (const s of stars) { g.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.03 * s.s + s.p)); g.fillStyle = '#fff'; g.fillRect(Math.round(s.x + mx * 4), Math.round(s.y), 1, 1); }
    g.globalAlpha = 1;
    if (!shoot && rnd() < 0.004) shoot = { x: rnd() * RW, y: rnd() * 30, l: 0 };
    if (shoot) { shoot.l++; for (let k = 0; k < 8; k++) { g.globalAlpha = 1 - k / 8; g.fillStyle = '#fff'; g.fillRect(Math.round(shoot.x + shoot.l * 3 - k * 2), Math.round(shoot.y + shoot.l * 1.2 - k * 0.8), 1, 1); } g.globalAlpha = 1; if (shoot.l > 40) shoot = null; }
    // sun with stripes that gradually close
    const sx = RW / 2 + mx * 10, sy = HZ - 6 + Math.sin(t * 0.02) * 1.5, R = 34;
    for (let y = -R; y <= R; y++) {
      const w = Math.sqrt(R * R - y * y), yy = Math.round(sy + y), frac = (y + R) / (2 * R);
      const slit = frac > 0.45 && ((yy + Math.floor(t * 0.15)) % Math.max(3, Math.round(8 - frac * 5)) === 0);
      if (slit || yy >= HZ) continue;
      g.fillStyle = frac < 0.35 ? '#fff4a8' : frac < 0.6 ? '#ffc94a' : frac < 0.8 ? '#ff7a4a' : '#ff3d8a';
      g.fillRect(Math.round(sx - w), yy, Math.round(w * 2), 1);
    }
    // mountains with parallax
    const ridgeDraw = (pts, col, k, edge) => {
      g.fillStyle = col;
      for (let i = 0; i < pts.length - 1; i++) { const x = Math.round(i * 4 + mx * k), y = Math.round(pts[i]); g.fillRect(x, y, 4, HZ - y + 1); }
      g.fillStyle = edge; for (let i = 0; i < pts.length - 1; i++) g.fillRect(Math.round(i * 4 + mx * k), Math.round(pts[i]), 4, 1);
    };
    ridgeDraw(far, '#2a0a50', 6, '#6a2a9a'); ridgeDraw(near, '#14042c', 12, '#ff3da6');
    // dark ground + perspective grid
    g.fillStyle = '#0a0218'; g.fillRect(0, HZ, RW, RH - HZ);
    const glow = 0.5 + 0.2 * Math.sin(t * 0.05);
    for (let i = -20; i <= 20; i++) { // converging verticals
      g.globalAlpha = 0.9; g.fillStyle = i % 2 ? '#d02a9a' : '#7a2ad0';
      for (let y = HZ + 1; y < RH; y++) { const k = (y - HZ) / (RH - HZ); const x = Math.round(RW / 2 + mx * 6 + i * (6 + k * 30)); if (x >= 0 && x < RW) g.fillRect(x, y, 1, 1); }
    }
    g.globalAlpha = 1;
    for (let j = 0; j < 12; j++) { // horizontals advancing toward you
      const k = ((j + (t * 0.012) % 1) / 12), y = Math.round(HZ + 1 + Math.pow(k, 2.2) * (RH - HZ));
      g.fillStyle = `rgba(61,242,255,${0.35 + k * 0.6})`; g.fillRect(0, y, RW, 1);
    }
    g.fillStyle = `rgba(255,61,166,${glow})`; g.fillRect(0, HZ, RW, 1);
    g.fillStyle = `rgba(255,140,200,${glow * 0.5})`; g.fillRect(0, HZ + 1, RW, 1);
    // rising embers
    for (const e of embers) {
      e.y -= e.v; e.x += Math.sin(t * 0.03 + e.p) * 0.15; if (e.y < -2) { e.y = RH + 2; e.x = rnd() * RW; }
      g.fillStyle = e.c < 0.5 ? '#ffb347' : e.c < 0.8 ? '#ff5a8a' : '#6df0ff'; g.globalAlpha = 0.4 + 0.5 * Math.abs(Math.sin(t * 0.07 + e.p));
      g.fillRect(Math.round(e.x), Math.round(e.y), 1, 1);
    }
    g.globalAlpha = 1;
    // occasional lightning
    if (bolt <= 0 && rnd() < 0.0025) bolt = 10;
    if (bolt > 0) { g.fillStyle = `rgba(190,210,255,${bolt / 22})`; g.fillRect(0, 0, RW, RH); bolt--; }
  };
  frame();
}
