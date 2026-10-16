// Faces for the menu bodies that have no photo yet (title screen and mode cards): the sample faces in assets/menu-faces,
// or cartoon faces drawn by code as a fallback, plus the "?" head that marks where your own face goes.
const OUT = '#1b1026';
const LOOKS = [ // skin, shade, hair, hairStyle, beard, mouth
  { skin: '#f1c7a1', shade: '#d9a37b', hair: '#6b3f1d', style: 'short', beard: false, mouth: 'smile' },
  { skin: '#8a5a3a', shade: '#6d4328', hair: '#1c1410', style: 'bald', beard: true, mouth: 'smirk' },
  { skin: '#e3a97c', shade: '#c88a5e', hair: '#b8552a', style: 'long', beard: false, mouth: 'open' },
];
const faces = [];

function drawFace(look, S = 48) {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), cx = S / 2, cy = 26, rx = 15, ry = 19;
  const px = (X, Y, col, w = 1, h = 1) => { x.fillStyle = col; x.fillRect(X, Y, w, h); };
  const inOval = (X, Y, k = 1) => ((X + 0.5 - cx) / (rx * k)) ** 2 + ((Y + 0.5 - cy) / (ry * k)) ** 2 <= 1;
  if (look.style === 'long') for (let Y = 12; Y < 44; Y++) for (let X = 5; X < S - 5; X++) if (inOval(X, Y, 1.22) && !inOval(X, Y, 0.97)) px(X, Y, look.hair);
  for (let Y = 0; Y < S; Y++) for (let X = 0; X < S; X++) if (inOval(X, Y)) px(X, Y, X > cx + 5 ? look.shade : look.skin);
  if (look.style !== 'bald') for (let Y = 0; Y < S; Y++) for (let X = 0; X < S; X++) if (inOval(X, Y, 1.04) && Y < 17 + Math.abs(X - cx) * 0.18) px(X, Y, look.hair);
  else for (let Y = 6; Y < 16; Y++) for (let X = 0; X < S; X++) if (inOval(X, Y) && Y < 13) px(X, Y, look.shade);
  if (look.beard) for (let Y = 33; Y < 46; Y++) for (let X = 0; X < S; X++) if (inOval(X, Y) && Y > 38 - Math.abs(X - cx) * 0.25) px(X, Y, '#1c1410');
  const eyeY = 24; // eyes, brows, nose
  for (const ex of [17, 28]) { px(ex, eyeY, '#ffffff', 4, 3); px(ex + 1, eyeY, OUT, 2, 3); px(ex - 1, eyeY - 4, look.style === 'bald' ? '#1c1410' : look.hair, 6, 1); }
  px(23, 28, look.shade, 2, 4); px(22, 32, look.shade, 4, 1);
  const my = 37;
  if (look.mouth === 'smile') { px(18, my - 1, OUT); px(29, my - 1, OUT); px(19, my, OUT, 10, 1); px(21, my + 1, '#ffffff', 6, 1); }
  else if (look.mouth === 'smirk') { px(19, my, OUT, 8, 1); px(27, my - 1, OUT, 3, 1); }
  else { px(20, my - 1, OUT, 8, 4); px(21, my, '#ffffff', 6, 1); px(22, my + 1, '#d9607a', 4, 1); }
  px(11, 29, '#e58a7a', 3, 2); px(34, 29, '#e58a7a', 3, 2); // cheeks
  return outline(c);
}

/**
 * Builds the faces for the menu bodies: the pixelated sample faces in assets/menu-faces when present, otherwise the
 * cartoon faces above (so the game still works if you delete that folder).
 */
export async function loadMenuFaces() {
  if (faces.length) return faces;
  try {
    const meta = await (await fetch('assets/menu-faces/faces.json')).json();
    await Promise.all(meta.map((m) => new Promise((res) => {
      const img = new Image(); img.onload = () => { img.dataset.body = m.body || 'boxer'; faces.push(img); res(); }; img.onerror = res; img.src = 'assets/menu-faces/' + m.file;
    })));
  } catch { /* no sample faces */ }
  if (!faces.length) for (const l of LOOKS) faces.push(drawFace(l));
  return faces;
}
let order = null;
/** Face number i of this visit: the faces are shuffled once per page load, so every visit shows a different cast. */
export function mascotFace(i = 0) {
  if (!faces.length) return questionHead();
  if (!order || order.length !== faces.length) { order = faces.map((_, k) => k); for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; } }
  return faces[order[Math.abs(Math.round(i)) % faces.length]];
}

const skinCache = new WeakMap();
/** Skin colour of a face image ('#rrggbb'), sampled around the nose, so the body can be tinted to match it. */
export function mascotSkin(face) {
  if (skinCache.has(face)) return skinCache.get(face);
  const S = face.width, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(face, 0, 0);
  const d = x.getImageData(Math.round(S * 0.36), Math.round(S * 0.52), Math.round(S * 0.28), Math.round(S * 0.2)).data, px = [];
  for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 200 && d[k] > d[k + 2]) px.push([d[k], d[k + 1], d[k + 2]]);
  px.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
  const m = px[px.length >> 1] || [224, 168, 120], hex = '#' + m.map((v) => v.toString(16).padStart(2, '0')).join('');
  skinCache.set(face, hex); return hex;
}

function outline(a) { // 1 px outline around what was drawn
  const S = a.width, b = document.createElement('canvas'); b.width = b.height = S;
  const sil = document.createElement('canvas'); sil.width = sil.height = S;
  const sx = sil.getContext('2d'); sx.drawImage(a, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = OUT; sx.fillRect(0, 0, S, S);
  const bx = b.getContext('2d');
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) bx.drawImage(sil, dx, dy);
  bx.drawImage(a, 0, 0); return b;
}

export function questionHead(S = 40) {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), cx = S / 2, cy = S * 0.55, rx = S * 0.36, ry = S * 0.43;
  x.fillStyle = '#3b2560';
  for (let Y = 0; Y < S; Y++) for (let X = 0; X < S; X++) if (((X + 0.5 - cx) / rx) ** 2 + ((Y + 0.5 - cy) / ry) ** 2 <= 1) x.fillRect(X, Y, 1, 1);
  x.fillStyle = '#fff27a'; x.font = `bold ${Math.round(S * 0.55)}px "Press Start 2P", monospace`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('?', cx, cy + 1);
  return outline(c);
}
