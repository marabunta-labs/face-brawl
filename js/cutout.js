// Face cutout by the face-outline POLYGON (MediaPipe's FACE_OVAL).
// Fills the polygon as a mask and crops the photo inside it. The polygon arrives
// in grid coordinates (0..grid) and the cutout comes out at that same resolution.
//
// After cropping, the edge is "decontaminated": the outline pixels are repainted with the
// nearest interior skin color, so the background (flags, walls,
// hair...) does not leak into the face profile.

/**
 * @param {HTMLCanvasElement} src   full photo
 * @param {{x,y,w,h}} frame         square framing box (src px)
 * @param {{x,y}[]} ovalGrid        face outline polygon in grid coords
 * @param {number} grid             side length of the resulting cutout
 * @param {HTMLCanvasElement|null} hair  hair mask (canvas the size of the photo, alpha = hair)
 * @returns {HTMLCanvasElement} grid x grid canvas with the cropped face (alpha)
 */
export function cutoutFromOval(src, frame, ovalGrid, grid = 192, hair = null) {
  const WORK = grid;

  // 1) the photo cropped to the frame. It is downscaled in halving steps to avoid aliasing.
  let cur = src, sx = frame.x, sy = frame.y, sw = frame.w, sh = frame.h;
  while (sw / 2 >= WORK * 1.2) {
    const half = document.createElement('canvas');
    half.width = Math.round(sw / 2); half.height = Math.round(sh / 2);
    const h = half.getContext('2d'); h.imageSmoothingQuality = 'high';
    h.drawImage(cur, sx, sy, sw, sh, 0, 0, half.width, half.height);
    cur = half; sx = 0; sy = 0; sw = half.width; sh = half.height;
  }
  const photo = document.createElement('canvas');
  photo.width = photo.height = WORK;
  const pctx = photo.getContext('2d', { willReadFrequently: true });
  pctx.imageSmoothingQuality = 'high';
  pctx.drawImage(cur, sx, sy, sw, sh, 0, 0, WORK, WORK);

  // 2) mask: filled polygon with a soft edge
  const mask = document.createElement('canvas');
  mask.width = mask.height = WORK;
  const mctx = mask.getContext('2d', { willReadFrequently: true });
  mctx.fillStyle = '#fff';
  mctx.beginPath();
  ovalGrid.forEach((p, i) => (i ? mctx.lineTo(p.x, p.y) : mctx.moveTo(p.x, p.y)));
  mctx.closePath();
  mctx.fill();
  if (hair) {
    mctx.drawImage(hairInHeadArea(hair, frame, ovalGrid, WORK), 0, 0); // face ∪ hair union
    closeGaps(mask, Math.max(3, Math.round(WORK / 28)));                // fills the notches at the temples
  }
  feather(mask, 1);

  // 3) apply the mask and clean the edge color
  pctx.globalCompositeOperation = 'destination-in';
  pctx.drawImage(mask, 0, 0);
  pctx.globalCompositeOperation = 'source-over';
  decontaminate(photo, Math.max(2, Math.round(WORK / 64)));
  return photo;
}

/**
 * The segmented hair, cropped to the framing and limited to the head area: without this,
 * other hair in the photo would get in (another person behind, long hair over the shoulders).
 * The window is the enlarged face outline, cut off at jaw height.
 */
function hairInHeadArea(hair, frame, oval, W) {
  const c = document.createElement('canvas'); c.width = c.height = W;
  const x = c.getContext('2d');
  x.drawImage(hair, frame.x, frame.y, frame.w, frame.h, 0, 0, W, W);
  let cx = 0, cy = 0, minY = Infinity, maxY = -Infinity;
  for (const p of oval) { cx += p.x; cy += p.y; minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  cx /= oval.length; cy /= oval.length;
  const win = document.createElement('canvas'); win.width = win.height = W;
  const w = win.getContext('2d');
  w.fillStyle = '#fff'; w.beginPath();
  oval.forEach((p, i) => { const X = cx + (p.x - cx) * 1.9, Y = cy + (p.y - cy) * 1.85; i ? w.lineTo(X, Y) : w.moveTo(X, Y); });
  w.closePath(); w.fill();
  w.clearRect(0, maxY - (maxY - minY) * 0.12, W, W); // nothing below the jaw
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(win, 0, 0);
  return c;
}

/** Morphological closing of the alpha (dilate then erode r px): fills small gaps without changing the outline. */
function closeGaps(canvas, r) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width: w, height: h } = canvas, img = ctx.getImageData(0, 0, w, h), d = img.data;
  // separable box blur; whatever falls outside the canvas counts as empty (otherwise the dilation
  // at the edge is not eroded and a stump is left under the chin)
  const boxBlur = (src) => {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) s += src[y * w + xx]; } tmp[y * w + x] = s / n; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) s += tmp[yy * w + x]; } out[y * w + x] = s / n; }
    return out;
  };
  const a = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3] > 127 ? 1 : 0;
  const dil = boxBlur(a).map((v) => (v > 0.03 ? 1 : 0));   // dilate
  const ero = boxBlur(dil).map((v) => (v > 0.97 ? 1 : 0)); // erode
  for (let i = 0; i < w * h; i++) { const keep = Math.max(ero[i] * 255, d[i * 4 + 3]); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = keep; }
  ctx.putImageData(img, 0, 0);
}

/** Box blur of the alpha channel to soften the cutout edge. */
function feather(canvas, r) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const a = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3];
  const b = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      s += a[ny * w + nx]; n++;
    }
    b[y * w + x] = s / n;
  }
  for (let i = 0; i < w * h; i++) d[i * 4 + 3] = b[i];
  ctx.putImageData(img, 0, 0);
}

/**
 * Pixels within `band` px of the edge (or semi-transparent) take the average color
 * of the solid interior pixels nearby. Only the color changes, not the alpha.
 */
function decontaminate(canvas, band) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const A = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[(y * w + x) * 4 + 3]);
  // solid = high alpha and its whole neighborhood (radius band) as well
  const solid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (A(x, y) < 250) continue;
    let ok = 1;
    for (let dy = -band; dy <= band && ok; dy++) for (let dx = -band; dx <= band; dx++) if (A(x + dx, y + dy) < 250) { ok = 0; break; }
    solid[y * w + x] = ok;
  }
  const R = band * 3, out = new Uint8ClampedArray(d);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (d[i + 3] === 0 || solid[y * w + x]) continue;
    let r = 0, g = 0, b = 0, n = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || !solid[ny * w + nx]) continue;
      const wgt = 1 / (1 + dx * dx + dy * dy), j = (ny * w + nx) * 4;
      r += d[j] * wgt; g += d[j + 1] * wgt; b += d[j + 2] * wgt; n += wgt;
    }
    if (n) { out[i] = r / n; out[i + 1] = g / n; out[i + 2] = b / n; }
  }
  for (let i = 0; i < d.length; i++) d[i] = out[i];
  ctx.putImageData(img, 0, 0);
}
