// BOXER v2 — individual sprites generated with Pollo (gpt-image-2-5), each
// pose in its own PNG with a REAL TRANSPARENT BACKGROUND and the FULL body (headless).
// No need to cut sheets or remove backgrounds: each file = 1 clean pose.
//
// Since each file is 1 high-quality static pose, animations are built by
// combining poses: punches go guard(idle) -> pose -> guard, so the movement
// reads well and starts/ends at idle. idle/win/ko are held.

/** Loads an image from a same-origin URL (so its pixels can be read). */
function loadImage(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img); img.onerror = () => rej(new Error('could not load ' + url));
    img.src = url;
  });
}

// Crops the transparent bbox of a PNG and returns {canvas,w,h,neckX,neckY}.
// neckY = top row of the content (shoulders, where the face rests); neckX = torso
// axis (highest column of content in the middle band).
function trimToFrame(img) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  let minX = W, maxX = -1, minY = H, maxY = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 40) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  if (maxX < 0) return null;
  const fw = maxX - minX + 1, fh = maxY - minY + 1;
  const fc = document.createElement('canvas'); fc.width = fw; fc.height = fh;
  fc.getContext('2d').drawImage(c, minX, minY, fw, fh, 0, 0, fw, fh);
  const fd = fc.getContext('2d').getImageData(0, 0, fw, fh).data;
  const rowAt = (y) => { let a = fw, b = -1; for (let x = 0; x < fw; x++) if (fd[(y * fw + x) * 4 + 3] > 40) { if (x < a) a = x; if (x > b) b = x; } return b >= a ? [a, b] : null; };
  const rowCount = (y) => { let n = 0; for (let x = 0; x < fw; x++) if (fd[(y * fw + x) * 4 + 3] > 40) n++; return n; };

  // neckX = horizontal axis of the BODY = X centroid of the middle band (20-60%),
  // robust against arms extended to one side (uses the center of mass, not a peak).
  const yA = Math.floor(fh * 0.2), yB = Math.floor(fh * 0.6);
  let sumX = 0, cnt = 0;
  for (let y = yA; y < yB; y++) for (let x = 0; x < fw; x++) if (fd[(y * fw + x) * 4 + 3] > 40) { sumX += x; cnt++; }
  const neckX = cnt ? sumX / cnt : fw / 2;

  let torsoMaxW = 0; for (let y = yA; y < yB; y++) { const r = rowAt(y); if (r) torsoMaxW = Math.max(torsoMaxW, r[1] - r[0] + 1); }

  // neckY = base of the neck / SHOULDER line, found by going up the
  // central strip from the middle of the body. We start from a row with guaranteed body
  // (centroid at mid height) and go up while the central strip stays solid.
  // Where it breaks off is the neck. Gloves/arms RAISED to the sides or
  // above (uppercut, win, jump with high guard) fall OUTSIDE the central strip
  // and do not skew the anchor, so the face does not detach or float.
  // neckY = NECK = first row (from the TOP down) with SKIN in the
  // central strip (neckX axis). Since the head is NOT drawn, the first thing that appears on
  // the central axis is the neck/shoulders. We exclude red gloves so the high
  // guard does not count. This is stable across all poses: standing, punches, jump and win.
  const cxi = Math.round(neckX), half = Math.max(4, Math.round(fw * 0.09));
  const isGlove = (i) => fd[i] > 150 && fd[i + 1] < 95 && fd[i + 2] < 95;    // red glove
  const skinCount = (y) => { let n = 0; for (let x = cxi - half; x <= cxi + half; x++) { if (x < 0 || x >= fw) continue; const i = (y * fw + x) * 4; if (fd[i + 3] > 60 && !isGlove(i)) n++; } return n; };
  const need = Math.max(2, Math.round(half * 0.5));
  let neckTop = 2;
  for (let y = 0; y < Math.floor(fh * 0.6); y++) { if (skinCount(y) >= need) { neckTop = y; break; } }
  const neckY = Math.max(2, neckTop);
  const shoulderY = neckTop;

  // stable measure to scale groups (jump/block): HIP width (45-62% band),
  // pure body without extended arms.
  let hipW = torsoMaxW;
  { const ws = [], hA = Math.floor(fh * 0.45), hB = Math.floor(fh * 0.62); for (let y = hA; y <= hB && y < fh; y++) { const r = rowAt(y); if (r) ws.push(r[1] - r[0] + 1); } if (ws.length) { ws.sort((p, q) => p - q); hipW = ws[Math.floor(ws.length / 2)]; } }

  return { canvas: fc, w: fw, h: fh, neckX, neckY, shoulderY, hipW, torsoW: torsoMaxW, scale: 1, faceDrop: 0 };
}

// ---- color harmony ----
// Each pose was generated separately and the blue trousers come out with different lightness and tone
// (from 0.30 to 0.46 lightness depending on the frame), so when animated it "flickers" in color.
// The average blue of each frame is measured and shifted (tone and lightness) to that of the idle.
const hslOf = (r, g, b) => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return [h, s, l];
};
const rgbOf = (h, s, l) => {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, f = (t) => { t = (t + 360) % 360 / 360; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 120) * 255, f(h) * 255, f(h - 120) * 255];
};
const isBlue = (h, s) => h > 195 && h < 255 && s > 0.35;
function blueStats(f) {
  const d = f.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, f.w, f.h).data;
  let n = 0, sh = 0, sl = 0;
  for (let k = 0; k < d.length; k += 4) { if (d[k + 3] < 40) continue; const [h, s, l] = hslOf(d[k], d[k + 1], d[k + 2]); if (isBlue(h, s)) { n++; sh += h; sl += l; } }
  return n > 200 ? { h: sh / n, l: sl / n } : null;
}
function harmonizeBlue(frames, ref) {
  if (!ref) return;
  for (const f of frames) {
    if (!f) continue;
    const st = blueStats(f); if (!st) continue;
    const dh = ref.h - st.h, dl = ref.l - st.l;
    if (Math.abs(dh) < 1 && Math.abs(dl) < 0.01) continue;
    const ctx = f.canvas.getContext('2d', { willReadFrequently: true }), img = ctx.getImageData(0, 0, f.w, f.h), d = img.data;
    for (let k = 0; k < d.length; k += 4) {
      if (d[k + 3] < 10) continue;
      const [h, s, l] = hslOf(d[k], d[k + 1], d[k + 2]);
      if (!isBlue(h, s)) continue;
      const [r, g, b] = rgbOf(h + dh, s, Math.max(0, Math.min(1, l + dl)));
      d[k] = r; d[k + 1] = g; d[k + 2] = b;
    }
    ctx.putImageData(img, 0, 0);
  }
}

// file of each pose
const POSES = ['idle', 'jab', 'cross', 'uppercut', 'kick', 'hit', 'ko', 'win'];

// Body sets, one folder of PNG frames each: 'boxer' = Boxer PRO (assets/sprites/boxer) and 'female' =
// female boxer (assets/sprites/female). The female frames were generated as sheets per animation (all
// frames of a sheet share one scale), so they are scaled per sheet and not per frame (see the `female`
// block below).
const SETS = { boxer: { dir: 'assets/sprites/boxer', sheets: false }, female: { dir: 'assets/sprites/female', sheets: true } };
/** Body key as saved by older versions ('boxer-sheet' / 'boxeadora-sheet') -> current key. */
export const normalizeBody = (k) => (k === 'boxer-sheet' ? 'boxer-sprite' : k === 'boxeadora-sheet' ? 'female-sprite' : k);
/** Sprite set of a charKey ('boxer-sprite' | 'female-sprite'); null if the body is not sprite based. */
export function spriteSetOf(charKey) { const k = normalizeBody(charKey); return k === 'boxer-sprite' ? 'boxer' : k === 'female-sprite' ? 'female' : null; }

const ANIMS_BY = {}, LOADING_BY = {};

export async function loadBodySprites(set = 'boxer') {
  if (ANIMS_BY[set]) return ANIMS_BY[set];
  if (LOADING_BY[set]) return LOADING_BY[set];
  const { dir, sheets: female } = SETS[set];
  const todo = (LOADING_BY[set] = (async () => {
    const F = {};
    for (const name of POSES) {
      if (female && !['idle', 'hit', 'ko', 'win'].includes(name)) continue; // the female boxer's punches/kick come as sequences
      try { const img = await loadImage(`${dir}/${name}.png`); F[name] = trimToFrame(img); } catch (e) { console.warn('[boxerV2] failed to load', name, e); }
    }
    // extra multi-pose frames (sequences cropped from spritesheets): jump and block
    const loadSeq = async (base, n) => {
      const out = [];
      for (let k = 1; k <= n; k++) {
        try { out.push(trimToFrame(await loadImage(`${dir}/${base}${k}.png`))); } catch (e) { console.warn('[boxerV2] failed to load', base + k, e); }
      }
      return out.filter(Boolean);
    };
    const jumpSeq = await loadSeq('jump', 4);   // crouch -> takeoff -> air -> landing
    const blockSeq = await loadSeq('block', 2);  // raise guard -> full cover
    // punch (3f) and walk (4f) sequences generated as real frames
    const jabSeq = await loadSeq('jab', 3);      // guard -> middle -> extended
    const crossSeq = await loadSeq('cross', 3);  // guard -> wind-up -> cross
    const uppercutSeq = await loadSeq('uppercut', 3); // down -> rising -> up
    const kickSeq = await loadSeq('kick', 2);    // pull knee in -> extended kick (cropped kick2 removed)
    const walkSeq = await loadSeq('walk', 4);    // step cycle
    const idle = F.idle;
    harmonizeBlue([...Object.values(F), ...jumpSeq, ...blockSeq, ...jabSeq, ...crossSeq, ...uppercutSeq, ...kickSeq, ...walkSeq].filter((f) => f && f !== idle), idle && blueStats(idle));

    // ---- CONSISTENT SCALE PER FRAME ----
    // The individual poses (idle/punches/win/ko) come from full-screen PNGs:
    // they are already at the SAME scale -> scale = 1 (left untouched).
    // jump/block come from spritesheets (several characters per image -> smaller):
    // they are scaled by their HIP width relative to the idle, with a scale COMMON to the
    // group so they don't "breathe" in size between frames. f.scale is consumed by
    // drawSheet/editor: world_size = (TARGET_H/idle.h) * f.h * f.scale.
    // The common scale of each group (coming from a spritesheet) is computed so that the
    // SHOULDER WIDTH of the most neutral frame (guard, limbs not extended) matches
    // the idle's. Shoulder width in guard is stable across poses, unlike
    // the hip (which was measured badly). Result: the character is the SAME size in all
    // animations, no giant/tiny bodies.
    const shoulderWidth = (f) => {
      // max content width in the shoulder band (just under the neck),
      // excluding nothing (in guard the arms are tucked against the body).
      const cv = f.canvas, w = f.w, h = f.h; const g = cv.getContext('2d');
      const d = g.getImageData(0, 0, w, h).data;
      let maxw = 0; const yA = Math.max(0, (f.neckY || 2)) + Math.floor(h * 0.03), yB = Math.floor(h * 0.28);
      for (let y = yA; y <= yB && y < h; y++) { let a = w, b = -1; for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 40) { if (x < a) a = x; if (x > b) b = x; } if (b >= a) maxw = Math.max(maxw, b - a + 1); }
      return maxw || f.torsoW || f.w;
    };
    const refShoulder = idle ? shoulderWidth(idle) : 360;
    const refH0 = idle ? idle.h : 845;
    // Scale per group. For STANDING poses (punches, walk, block) the most
    // direct and stable measure of the character's size is the bbox HEIGHT of the
    // neutral frame (feet to shoulders): we scale to match the idle's height. For
    // TUCKED poses (jump) height doesn't work, so we use the shoulder width.
    const groupScaleByHeight = (frames, neutralIdx = 0) => {
      const fs = frames.filter(Boolean); if (!fs.length) return;
      const neutral = fs[Math.min(neutralIdx, fs.length - 1)];
      const sc = Math.max(0.6, Math.min(2.2, refH0 / Math.max(1, neutral.h)));
      for (const f of fs) f.scale = sc;
    };
    const groupScaleByShoulder = (frames, neutralIdx = 0) => {
      const fs = frames.filter(Boolean); if (!fs.length) return;
      const neutral = fs[Math.min(neutralIdx, fs.length - 1)];
      const sc = Math.max(0.6, Math.min(2.2, refShoulder / Math.max(1, shoulderWidth(neutral))));
      for (const f of fs) f.scale = sc;
    };
    if (female) {
      // Each sheet was generated whole at a common scale: a single factor per sheet, computed with its
      // guard frame, so frames don't "breathe" in size (crouch, high kick...).
      const sheetScale = (neutral, frames) => { if (!neutral) return; const sc = Math.max(0.5, Math.min(2.6, refH0 / Math.max(1, neutral.h))); for (const f of frames) if (f) f.scale = sc; };
      groupScaleByShoulder(jumpSeq);                                  // jump: by shoulders (crouch), like the PRO
      sheetScale(blockSeq[0], blockSeq);                               // block sheet
      // hit/ko/win came from another 1K sheet (its guard was 983 px tall): own common scale
      for (const f of [F.hit, F.ko, F.win]) if (f) f.scale = Math.max(0.5, Math.min(2.6, refH0 / 983));
      sheetScale(jabSeq[0], [...jabSeq, ...crossSeq, ...uppercutSeq]); // punches sheet (jab1 = standing guard)
      sheetScale(walkSeq[0], walkSeq);                                // walk sheet
      sheetScale(kickSeq[0], kickSeq);                                // kick sheet (another image, another scale)
      // the win was drawn with a smaller body than the guard: matched by hip width
      if (F.win && idle) F.win.scale = Math.max(0.6, Math.min(2.2, (idle.hipW * (idle.scale || 1)) / Math.max(1, F.win.hipW)));
    } else {
    groupScaleByShoulder(jumpSeq);            // tucked -> by shoulders (crouch)
    groupScaleByHeight(blockSeq);             // standing -> by height
    groupScaleByHeight(jabSeq); groupScaleByHeight(crossSeq); groupScaleByHeight(uppercutSeq, 0); groupScaleByHeight(kickSeq);
    groupScaleByHeight(walkSeq);              // standing -> by height (fixes "giant")
    }

    // Face in the jump: left UP, anchored to the neck like the other poses, at
    // normal size (not shrunk). It is not lowered (faceDrop 0) so it doesn't overlap
    // the high-guard gloves.
    for (const f of jumpSeq) if (f) f.faceDrop = 0;
    // jump height per frame (fraction of the body height) so the EDITOR
    // shows the boxer rising off the ground (in the game the height comes from physics).
    // crouch(ground) -> takeoff(rises) -> peak(up) -> landing(down).
    const jumpYs = [0.0, 0.45, 0.9, 0.3];
    jumpSeq.forEach((f, i) => { if (f) f.jumpY = jumpYs[i] || 0; });

    // Face anchor adjustments for problematic frames:
    // - uppercut: the face is anchored to its real neck (neckY). The front FIST is
    //   redrawn in front (see drawSheet) so it covers the face, as the
    //   design asked. No extra faceDrop.
    // - hit (flinching): the neck detector fails in this foreshortened pose; we fix
    //   the face axis to the REAL neck (measured by skin: ~29% of the width) and
    //   lower it a bit so it sits over the shoulders.
    if (female) {
      // Female boxer: the neck is drawn as a flat skin stump. It is measured in each delicate pose:
      // 'top' = highest skin row; 'left' = left end (lying KO, head toward the left).
      const stump = (f, mode, lo = 0, hi = 1) => { // lo..hi: horizontal band (fraction of the width) to search in; with arms raised there is skin higher up than the neck
        const d = f.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, f.w, f.h).data;
        const skin = (i) => d[i + 3] > 200 && d[i] > 170 && d[i] > d[i + 1] + 25 && d[i + 1] > d[i + 2] + 15 && d[i + 1] > 100 && d[i + 2] > 60;
        if (mode === 'left') {
          for (let x = 0; x < f.w; x++) { let sy = 0, n = 0; for (let y = 0; y < f.h; y++) if (skin((y * f.w + x) * 4)) { sy += y; n++; } if (n > 6) return { x: x + 6, y: sy / n }; }
        } else {
          // first row with enough skin = top edge of the stump; its center = longest continuous run of skin
          // (a few rows below, so as not to depend on a stray pixel). This way it doesn't mix with shoulders or arms.
          const run = (yy) => { let best = null, st = -1; for (let x = Math.floor(f.w * lo); x <= f.w * hi; x++) { const on = x < f.w * hi && skin((yy * f.w + x) * 4); if (on && st < 0) st = x; if (!on && st >= 0) { if (!best || x - st > best[1] - best[0]) best = [st, x - 1]; st = -1; } } return best; };
          for (let y = 0; y < f.h; y++) { const r0 = run(y); if (r0 && r0[1] - r0[0] > 8) { const r = run(Math.min(f.h - 1, y + 2)) || r0; return { x: (r[0] + r[1]) / 2, y }; } }
        }
        return null;
      };
      const put = (f, mode, drop, lo, hi) => { if (!f) return; const t = stump(f, mode, lo, hi); if (t) { f.neckX = t.x; f.neckY = Math.round(t.y); } f.faceDrop = drop; };
      put(F.hit, 'top', 0.1); put(F.win, 'top', 0, 0.3, 0.7); put(F.ko, 'left', 0.05);
      // KO: the head lies toward the end of the neck (rotation in fractions of HEAD, see drawSheet)
      if (F.ko) F.ko.headPose = { rot: -Math.PI / 2, dx: 0.12, dy: 0 };      // in line with the body, chin tucked into the neck
      if (F.win) F.win.headShift = { dx: 0.1, dy: 0.14 };                   // lowers the face toward the neck (so the stump doesn't show)
      for (const f of kickSeq) put(f, 'top', 0);
      // arms IN FRONT of the face: drawSheet redraws that top strip (fraction of the height) over the face,
      // as in the uppercut. When covering: gloves and forearms; in the win: arms and shoulders.
      for (const f of blockSeq) if (f) { f.front = 0.34; f.faceDrop = 0.06; }
      if (F.win) F.win.front = Math.max(0, F.win.neckY / F.win.h - 0.02); // only what is above the neck (raised gloves): shoulders and neck stay BEHIND the face
    }
    if (!female && F.hit) { F.hit.neckX = F.hit.w * 0.29; F.hit.neckY = Math.round(F.hit.h * 0.04); F.hit.faceDrop = 0.18; }
    // - ko: LYING body (horizontal bbox). The drawing's head ends up toward one
    //   upper end; we anchor there and without lowering, so the face falls over the
    //   neck of the fallen body.
    if (!female && F.ko) { F.ko.neckX = F.ko.w * 0.44; F.ko.neckY = Math.round(F.ko.h * 0.06); F.ko.faceDrop = 0.1; }
    // - kick: the body foreshortens when kicking and the real neck ends up to the left of the
    //   detected center. We fix the axis to the real neck (measured by skin).
    if (!female && kickSeq[0]) { kickSeq[0].neckX = kickSeq[0].w * 0.41; }
    if (!female && kickSeq[1]) { kickSeq[1].neckX = kickSeq[1].w * 0.20; }

    // mk(frames, fps, loop, hold, combat?) — combat marks the actions that start and
    // end at idle (so the editor plays them once and rests at idle).
    const mk = (frames, fps, loop, hold, combat) => ({ frames: frames.filter(Boolean), fps, loop, hold, combat: !!combat });
    const anims = {};
    // idle: breathing (the game's slight bob provides the sway)
    anims.idle = mk([idle], 6, true);
    // block: idle (prep) -> raise guard -> full cover (held while blocking)
    anims.block = blockSeq.length ? mk([idle, idle, ...blockSeq], 14, false, true, true) : mk([idle], 6, true);
    // walk: real 4-step cycle in a loop (if there are no frames, falls back to idle)
    anims.walk = walkSeq.length ? mk(walkSeq, 9, true) : mk([idle], 8, true);
    // crouch: idle -> tucked guard (held) -> idle on release
    anims.crouch = mk([idle, blockSeq[0] || idle], 10, false, true, true);
    // jump: idle(anticipation) -> sequence crouch->takeoff->air->landing
    anims.jump = jumpSeq.length ? mk([idle, ...jumpSeq], 11, false, true, true) : mk([idle], 8, false, true);
    // punches: REAL sequence idle (preparation) -> frames -> idle (recovery).
    const strike = (frames, fps) => mk([idle, ...frames, idle].filter(Boolean), fps, false, false, true);
    // low fps so the punch can be APPRECIATED.
    anims.jab = jabSeq.length ? strike(jabSeq, 12) : strike([F.jab], 12);
    // CROSS: the sheet generated an incoherent wind-up frame (it looks like it winds up with the other
    // arm). We use guard -> start of the cross -> extension (skipping the intermediate
    // wind-up frame) so it reads as a coherent cross from the same arm.
    anims.cross = crossSeq.length >= 3 ? strike([crossSeq[0], crossSeq[2]], 11) : strike(crossSeq.length ? crossSeq : [F.cross], 11);
    anims.uppercut = uppercutSeq.length ? strike(uppercutSeq, 10) : strike([F.uppercut], 10);
    anims.hook = anims.uppercut;
    anims.kick = kickSeq.length ? strike(kickSeq, 10) : strike([F.kick], 10);
    // reaction to the hit: idle -> flinch -> idle (starts and ends at idle).
    anims.hit = mk([idle, F.hit || idle, F.hit || idle, idle], 10, false, false, true);
    anims.hitHigh = anims.hit;
    anims.hitLow = anims.hit;
    // KO: from idle, falls and STAYS on the ground (once, no loop in the game).
    // The editor plays it in a loop on its own so it can be reviewed.
    anims.ko = mk([idle, F.hit || idle, F.ko || idle, F.ko || idle, F.ko || idle], 7, false, false, true);
    // temporary KNOCKDOWN (sweep/grab): hit (receives) -> ko on the ground (no rotation,
    // the sprite is already fallen) -> hit (gets up) -> idle (standing). It reads as
    // "thrown to the ground and gets up". The player syncs it with the knockdown
    // time (see spriteFrame): ground most of the time, gets up at the end.
    anims.knockdown = mk([F.hit || idle, F.ko || idle, F.ko || idle, F.hit || idle, idle], 8, false, false);
    // WIN: from idle to the celebration and STAYS there (once, no loop in the game).
    // The editor plays it in a loop on its own.
    anims.win = mk([idle, F.win || idle, F.win || idle, F.win || idle], 6, false, false, true);
    anims._refH = idle ? idle.h : 820; anims._refScale = idle ? idle.scale : 1;
    ANIMS_BY[set] = anims;
    return anims;
  })());
  return todo;
}

export function bodySpritesReady(set = 'boxer') { return !!ANIMS_BY[set]; }
export function getBodySprites(set = 'boxer') { return ANIMS_BY[set] || null; }

// ---- body of another color (rival with the same face as you) ----
// Rotates the hue only of the blue trousers and the red gloves/boots; skin, golden belt
// and outlines don't change. Result cached per frame and hue (computed once).
const tintCache = new WeakMap();
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
// sprite skin (hue 8-36°, saturated, neither red glove nor golden belt) and its typical lightness/saturation
const hueOk = (h, s) => (h >= 11 && h <= 37) || (h >= 8 && h < 11 && s < 0.55);
const isSkin = (h, s, l) => s >= 0.25 && l > 0.09 && l < 0.92 && hueOk(h, s); // clearly skin
const isShine = (h, s, l) => s >= 0.1 && l >= 0.7 && ((h >= 8 && h <= 50) || h < 8 && s < 0.55); // pale highlight: skin only if it sits inside skin (white tape, laces and stripes do not)
const SKIN_L = 0.6, SKIN_S = 0.85;
/** Rotates the hue of a skin color '#rrggbb' (rival clone: its body takes the same color as its face). */
export function shiftSkin(hex, hue) {
  const [h, s, l] = hslOf(...hexRgb(hex));
  const [r, g, b] = rgbOf(h + hue, Math.max(s, 0.45), l);
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}
/**
 * Body of another color. hue: rotates the blue trousers and red gloves (rival clone).
 * skin: '#rrggbb' = target skin tone; the sprite's skin is remapped keeping its shading
 * (relative lightness), so the body matches the face of whoever is playing.
 */
export function tintBody(canvas, hue, skin) {
  if (!hue && !skin) return canvas;
  const key = (hue || 0) + '|' + (skin || '');
  let m = tintCache.get(canvas); if (!m) { m = new Map(); tintCache.set(canvas, m); }
  let t = m.get(key); if (t) return t;
  const w = canvas.width, h = canvas.height;
  t = document.createElement('canvas'); t.width = w; t.height = h;
  const x = t.getContext('2d', { willReadFrequently: true }); x.drawImage(canvas, 0, 0);
  const img = x.getImageData(0, 0, w, h), d = img.data;
  const T = skin ? hslOf(...hexRgb(skin)) : null;
  // Each pose was generated separately and has its own base skin tone, so the skin is normalised per frame:
  // the frame's median skin lightness / saturation maps to the target tone (a punch frame must not look
  // lighter than the idle one).
  let medL = SKIN_L, medS = SKIN_S, medH = 22;
  if (T) {
    const ls = [], ss = [], hs = [];
    for (let k = 0; k < d.length; k += 4) { if (d[k + 3] < 10) continue; const [hh, s, l] = hslOf(d[k], d[k + 1], d[k + 2]); if (isSkin(hh, s, l)) { ls.push(l); ss.push(s); hs.push(hh); } }
    if (ls.length > 40) { ls.sort((p, q) => p - q); ss.sort((p, q) => p - q); hs.sort((p, q) => p - q); medL = ls[ls.length >> 1]; medS = ss[ss.length >> 1]; medH = hs[hs.length >> 1]; }
  }
  // skin mask: strict skin plus pale highlights that are surrounded by skin
  const W = w, mask = new Uint8Array(w * h);
  if (T) {
    for (let k = 0, px = 0; k < d.length; k += 4, px++) { if (d[k + 3] >= 10) { const [hh, s, l] = hslOf(d[k], d[k + 1], d[k + 2]); if (isSkin(hh, s, l)) mask[px] = 1; } }
    // lone skin-coloured pixels (antialiasing between white stripes and blue shorts...) are not skin
    for (let y = 1; y < h - 1; y++) for (let xx = 1; xx < w - 1; xx++) {
      const px = y * W + xx; if (!mask[px]) continue;
      let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n += mask[px + dy * W + dx];
      if (n < 4) mask[px] = 2; // 2 = dropped (kept out of the neighbour counts below)
    }
    for (let k = 0; k < mask.length; k++) if (mask[k] === 2) mask[k] = 0;
    const strict = mask.slice();
    for (let y = 1; y < h - 1; y++) for (let xx = 1; xx < w - 1; xx++) {
      const px = y * W + xx; if (strict[px] || d[px * 4 + 3] < 10) continue;
      const [hh, s, l] = hslOf(d[px * 4], d[px * 4 + 1], d[px * 4 + 2]); if (!isShine(hh, s, l)) continue;
      let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n += strict[px + dy * W + dx];
      if (n >= 3) mask[px] = 1;
    }
    // pale halo left by the background removal along the silhouette next to skin: turn it into outline
    for (let y = 1; y < h - 1; y++) for (let xx = 1; xx < w - 1; xx++) {
      const px = y * W + xx; if (mask[px] || d[px * 4 + 3] < 200) continue;
      if (d[(px - 1) * 4 + 3] >= 10 && d[(px + 1) * 4 + 3] >= 10 && d[(px - W) * 4 + 3] >= 10 && d[(px + W) * 4 + 3] >= 10) continue; // not on the edge
      const [hh, s, l] = hslOf(d[px * 4], d[px * 4 + 1], d[px * 4 + 2]);
      if (l < 0.6 || s > 0.4 || s < 0.04 || hh > 60) continue;
      let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n += strict[px + dy * W + dx];
      if (n >= 2) { d[px * 4] = 38; d[px * 4 + 1] = 22; d[px * 4 + 2] = 26; }
    }
  }
  for (let k = 0; k < d.length; k += 4) {
    if (d[k + 3] < 10) continue;
    const [hh, s, l] = hslOf(d[k], d[k + 1], d[k + 2]);
    if (T && mask[k >> 2]) {
      const q = l / medL; // relative lightness: proportional shadows; highlights rise more on dark tones so the volume isn't flattened
      const nl = Math.max(0.05, Math.min(0.96, q <= 1 ? T[2] * Math.pow(q, 0.8) : T[2] * (1 + Math.pow(Math.min(q, 2.4) - 1, 0.9) * 0.5))); // shadows proportional; highlights rise gently so shine does not look like pale blotches on dark skin
      const ns = Math.max(0, Math.min(1, T[1] * Math.max(0.9, Math.min(1.15, s / medS)))); // keeps shadows and highlights from going grey
      const [r, g, b] = rgbOf(T[0] + (hh - medH) * 0.3, ns, nl); d[k] = r; d[k + 1] = g; d[k + 2] = b;
    } else if (hue && (isBlue(hh, s) || (s > 0.55 && (hh < 11 || hh > 348) && l < 0.7))) {
      const [r, g, b] = rgbOf(hh + hue, s, l); d[k] = r; d[k + 1] = g; d[k + 2] = b;
    }
  }
  x.putImageData(img, 0, 0); m.set(key, t); return t;
}
/** Computes all frames with that hue right away (so there are no stutters during combat). */
export function warmTint(hue, set = 'boxer', skin) {
  const ANIMS = ANIMS_BY[set];
  if (!ANIMS || (!hue && !skin)) return;
  const seen = new Set();
  for (const a of Object.values(ANIMS)) for (const f of a?.frames || []) if (f && !seen.has(f.canvas)) { seen.add(f.canvas); tintBody(f.canvas, hue, skin); }
}
