// REAL PIXEL ART (Option A). Renders the fighter's body into a
// low-resolution buffer and scales it with nearest-neighbor, for an authentic
// pixelated look. Unlike the vector render (capsules with visible joins),
// here we build ONE continuous silhouette of the whole body and then shade
// INSIDE that silhouette with directional light + depth, so no
// seams between joints show. Hands/gloves are real shapes, not circles.
//
// Flow:
//   1) paint each bone as a thick "stroke" in a material INDEX layer
//      (which part it is: skin, cloth, glove, hair...), with a DEPTH channel
//      (back parts sunk lower) for ordering and shading.
//   2) walk the buffer: for each pixel with material, compute the material's base
//      color + shadow/light according to depth and a light from the top-right, with
//      a bit of dither for a pixel art gradient.
//   3) outer outline (silhouette edge) in dark ink.
//   4) nearest blit to the game canvas.
//
// The character uses this render if its definition has renderer:'pixel'.

const SCALE = 2;              // the buffer is 1 logical px; we draw at SCALE for internal antialiasing and then downscale
// We work in a buffer centered on the feet. Rig coordinates: feet at y=0,
// body toward negative y. We map to the buffer with an offset.
const BW = 72, BH = 104;      // buffer size (logical px)
const ORIGIN_X = BW / 2;      // x of the center (feet)
const ORIGIN_Y = BH - 6;      // y of the feet in the buffer

// light palette: given a base color [r,g,b] and a level -3..+3 returns the tone.
function ramp(base, lv) {
  const k = lv * 18;
  return [clamp(base[0] + k), clamp(base[1] + k), clamp(base[2] + k)];
}
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const hexToRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// Materials: each with a base color and shading "hardness".
// They are defined per character; here we leave the helpers.

// Reusable buffers (avoids realloc per frame)
let MAT, DEP, OCC, buf, bctx;
function ensureBuffers() {
  if (MAT) return;
  MAT = new Int16Array(BW * BH);    // material id per pixel (0 = empty)
  DEP = new Float32Array(BW * BH);  // depth (higher = more in front)
  OCC = new Uint8Array(BW * BH);    // occupancy (silhouette)
  buf = document.createElement('canvas'); buf.width = BW; buf.height = BH;
  bctx = buf.getContext('2d');
}

// --- rasterization of thick "bones" directly into the arrays ---
// Paints a capsule (segment with thickness) of material `mat` at depth `dep`.
// wA/wB = radii at the ends. Fills MAT/DEP/OCC if dep exceeds what is there.
function stroke(a, b, wA, wB, mat, dep) {
  const ax = ORIGIN_X + a.x, ay = ORIGIN_Y + a.y;
  const bx = ORIGIN_X + b.x, by = ORIGIN_Y + b.y;
  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - Math.max(wA, wB) - 1));
  const maxX = Math.min(BW - 1, Math.ceil(Math.max(ax, bx) + Math.max(wA, wB) + 1));
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - Math.max(wA, wB) - 1));
  const maxY = Math.min(BH - 1, Math.ceil(Math.max(ay, by) + Math.max(wA, wB) + 1));
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1e-6;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      // projection of the point onto the segment -> t in [0,1]
      let t = ((x - ax) * dx + (y - ay) * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + dx * t, py = ay + dy * t;
      const d = Math.hypot(x - px, y - py);
      const w = wA + (wB - wA) * t;
      if (d <= w) {
        const i = y * BW + x;
        if (dep >= DEP[i] || OCC[i] === 0) { MAT[i] = mat; DEP[i] = dep; OCC[i] = 1; }
      }
    }
  }
}

// Paints a solid ellipse (muscle head, hand, base glove).
function blob(cx, cy, rx, ry, mat, dep, rot = 0) {
  const ox = ORIGIN_X + cx, oy = ORIGIN_Y + cy;
  const cosr = Math.cos(-rot), sinr = Math.sin(-rot);
  const R = Math.max(rx, ry);
  for (let y = Math.floor(oy - R - 1); y <= Math.ceil(oy + R + 1); y++) {
    for (let x = Math.floor(ox - R - 1); x <= Math.ceil(ox + R + 1); x++) {
      if (x < 0 || y < 0 || x >= BW || y >= BH) continue;
      const lx = (x - ox) * cosr - (y - oy) * sinr;
      const ly = (x - ox) * sinr + (y - oy) * cosr;
      if ((lx / rx) ** 2 + (ly / ry) ** 2 <= 1) {
        const i = y * BW + x;
        if (dep >= DEP[i] || OCC[i] === 0) { MAT[i] = mat; DEP[i] = dep; OCC[i] = 1; }
      }
    }
  }
}

// Paints a polygon (list of points in rig coords) of material mat.
function poly(pts, mat, dep) {
  let minX = BW, maxX = 0, minY = BH, maxY = 0;
  const P = pts.map((p) => ({ x: ORIGIN_X + p.x, y: ORIGIN_Y + p.y }));
  for (const p of P) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  minX = Math.max(0, Math.floor(minX)); maxX = Math.min(BW - 1, Math.ceil(maxX));
  minY = Math.max(0, Math.floor(minY)); maxY = Math.min(BH - 1, Math.ceil(maxY));
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    if (pointInPoly(x + 0.5, y + 0.5, P)) { const i = y * BW + x; if (dep >= DEP[i] || OCC[i] === 0) { MAT[i] = mat; DEP[i] = dep; OCC[i] = 1; } }
  }
}
function pointInPoly(x, y, P) {
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    if ((P[i].y > y) !== (P[j].y > y) && x < (P[j].x - P[i].x) * (y - P[i].y) / (P[j].y - P[i].y) + P[i].x) inside = !inside;
  }
  return inside;
}

// Clears the buffers.
function clearBuffers() { MAT.fill(0); DEP.fill(-999); OCC.fill(0); }

/**
 * Shades the silhouette and writes the result to bctx. mats = { [id]: {rgb,hard} }.
 * Directional light from the top-right. Depth pushes toward shadow
 * (back parts darker). Ordered dither for pixel art gradients.
 * Optional `detail(x,y,i,mat,shade)` lets the character paint extra pixels
 * (folds, logos, knuckles) with access to the computed light level.
 */
function shadeAndBlit(mats, ink, detail) {
  const img = bctx.createImageData(BW, BH);
  const D = img.data;
  // approximate normal: we use the occupancy gradient to light edges.
  const bayer = [0, 2, 3, 1]; // 2x2 ordered dither
  for (let y = 0; y < BH; y++) {
    for (let x = 0; x < BW; x++) {
      const i = y * BW + x;
      if (!OCC[i]) continue;
      const m = mats[MAT[i]]; if (!m) continue;
      // light: top/right edge lighter, bottom/left darker.
      // We estimate using how many empty neighbors there are up-right vs down-left.
      const upR = (!occ(x + 1, y) ? 1 : 0) + (!occ(x, y - 1) ? 1 : 0) + (!occ(x + 1, y - 1) ? 1 : 0);
      const dnL = (!occ(x - 1, y) ? 1 : 0) + (!occ(x, y + 1) ? 1 : 0) + (!occ(x - 1, y + 1) ? 1 : 0);
      let lv = 0;
      if (upR > dnL) lv = 1;            // lit face
      else if (dnL > upR) lv = -1;      // face in shadow
      // depth: the rearmost (low dep) goes 1 level darker
      if (DEP[i] < -0.5) lv -= 1;
      // soft vertical gradient: slightly lighter on top
      if (y < BH * 0.4) lv += 0.0;
      // dither for transition: at half level, alternate
      const bo = bayer[(x & 1) + (y & 1) * 2] / 4; // 0..0.75
      let shade = Math.round(lv + (bo - 0.375) * (m.hard ? 0 : 1));
      shade = shade < -3 ? -3 : shade > 2 ? 2 : shade;
      const c = ramp(m.rgb, shade * (m.hard ? 1.2 : 1));
      const o = i * 4; D[o] = c[0]; D[o + 1] = c[1]; D[o + 2] = c[2]; D[o + 3] = 255;
      if (detail) detail(x, y, i, MAT[i], shade, (col) => { D[o] = col[0]; D[o + 1] = col[1]; D[o + 2] = col[2]; });
    }
  }
  // outer outline (1px): any empty pixel adjacent to an occupied one -> ink
  const inkc = hexToRgb(ink);
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
    const i = y * BW + x;
    if (OCC[i]) continue;
    if (occ(x - 1, y) || occ(x + 1, y) || occ(x, y - 1) || occ(x, y + 1)) {
      const o = i * 4; D[o] = inkc[0]; D[o + 1] = inkc[1]; D[o + 2] = inkc[2]; D[o + 3] = 255;
    }
  }
  bctx.putImageData(img, 0, 0);
}
function occ(x, y) { return x >= 0 && y >= 0 && x < BW && y < BH && OCC[y * BW + x]; }

export const PIXEL = { ensureBuffers, clearBuffers, stroke, blob, poly, shadeAndBlit, hexToRgb, ramp, BW, BH, ORIGIN_X, ORIGIN_Y, get buf() { return buf; } };
