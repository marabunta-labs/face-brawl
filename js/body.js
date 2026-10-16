// Drawing of the fighter's body from the skeleton (rig.js). No
// rectangles: limbs as capsules with thickness and shading, torso as a
// polygon with shoulders and waist, rounded hands/feet, clean outline and
// three tones per color (base, shadow, light) to give pixel art volume.
//
// Prepared for several bodies: this one is "drawBodyDefault". A new body would be
// another function with the same signature (ctx, rig, palette, dir) consuming the rig.

import { drawOutfitTorso, outfitWear } from './outfits.js';

const INK = '#1b1026';

// lightens/darkens a hex color
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + amt)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** 3-tone palette from a base color. */
function tones(hex) { return { base: hex, dark: shade(hex, -34), light: shade(hex, 26) }; }

/**
 * Capsule (limb) between two points: trapezoid of width wA->wB with
 * rounded ends, dark outline and a shadow band on the local lower
 * edge. Robust: everything in the segment's local space.
 */
function capsule(ctx, a, b, wA, wB, col) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 0.001;
  const ang = Math.atan2(dy, dx);
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(ang);
  // outline
  trapezoid(ctx, 0, len, wA / 2 + 1, wB / 2 + 1, INK);
  disc(ctx, 0, 0, wA / 2 + 1, INK); disc(ctx, len, 0, wB / 2 + 1, INK);
  // base fill
  trapezoid(ctx, 0, len, wA / 2, wB / 2, col.base);
  disc(ctx, 0, 0, wA / 2, col.base); disc(ctx, len, 0, wB / 2, col.base);
  // shadow band (lower half)
  trapezoid(ctx, 0, len, 0, 0, col.dark, wA / 2, wB / 2, wA * 0.12, wB * 0.12);
  // thin highlight on top
  ctx.fillStyle = col.light; ctx.fillRect(1, -wA / 2 + 0.5, len - 2, Math.max(1, wA * 0.14));
  ctx.restore();
}

// trapezoid along +X. If y0A..y1B are passed it draws a band between those offsets.
function trapezoid(ctx, x0, x1, hA, hB, color, loA, loB, hiA, hiB) {
  ctx.fillStyle = color;
  ctx.beginPath();
  if (loA === undefined) {
    ctx.moveTo(x0, -hA); ctx.lineTo(x1, -hB); ctx.lineTo(x1, hB); ctx.lineTo(x0, hA);
  } else {
    // lower band: between (lo) top and (hi from the bottom)
    ctx.moveTo(x0, loA - hiA); ctx.lineTo(x1, loB - hiB); ctx.lineTo(x1, loB); ctx.lineTo(x0, loA);
  }
  ctx.closePath(); ctx.fill();
}
function disc(ctx, x, y, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }

// shoe: flattened oval pointing forward (facing = +1 right)
function shoe3(ctx, p, col, facing) {
  const w = 8, h = 5, fx = facing * 2;
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.ellipse(p.x + fx, p.y, w / 2 + 1, h / 2 + 1, 0, 0, 7); ctx.fill();
  ctx.fillStyle = col.base;
  ctx.beginPath(); ctx.ellipse(p.x + fx, p.y, w / 2, h / 2, 0, 0, 7); ctx.fill();
  ctx.fillStyle = col.light;
  ctx.beginPath(); ctx.ellipse(p.x + fx - facing, p.y - 1, w / 3, h / 3, 0, 0, 7); ctx.fill();
}

// circle with outline (hand / foot / joint)
function joint(ctx, p, r, col) {
  ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(p.x, p.y, r + 1, 0, 7); ctx.fill();
  ctx.fillStyle = col.base; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
  ctx.fillStyle = col.light; ctx.beginPath(); ctx.arc(p.x - r * 0.3, p.y - r * 0.3, r * 0.45, 0, 7); ctx.fill();
}

// torso as a polygon fitted to the rig's REAL shoulders and hips, with
// back shading and front highlight. The width comes from the archetype (dims).
function torso(ctx, rig, shirt, shorts) {
  const topY = Math.min(rig.shoulderF.y, rig.shoulderB.y) - 1;
  const botY = rig.hip.y + 3;
  const tw = rig.dims.torsoW, hw = rig.dims.hipTorsoW;
  const sR = tw, sL = -tw, hR = hw, hL = -hw; // shoulders and hips (right/left) centered
  // silhouette: shoulders -> waist
  const pts = [
    { x: sL, y: topY + 2 }, { x: sL + 2, y: topY },
    { x: sR - 2, y: topY }, { x: sR, y: topY + 2 },
    { x: hR, y: botY }, { x: hL, y: botY },
  ];
  const path = () => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); };
  // thick outline
  ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = INK; path(); ctx.stroke();
  // shirt fill
  ctx.fillStyle = shirt.base; path(); ctx.fill();
  // back side shadow (left)
  ctx.fillStyle = shirt.dark;
  ctx.beginPath();
  ctx.moveTo(sL, topY + 2); ctx.lineTo(sL + 5, topY + 1);
  ctx.lineTo(hL + 4, botY); ctx.lineTo(hL, botY); ctx.closePath(); ctx.fill();
  // front chest highlight (right)
  ctx.fillStyle = shirt.light; ctx.fillRect(sR - 5, topY + 3, 2, (botY - topY) - 5);
  // shirt collar
  ctx.fillStyle = shirt.dark; ctx.fillRect(-5, topY, 10, 3);
  // belt / waist (shorts peeking out)
  ctx.fillStyle = INK; ctx.fillRect(hL - 1, botY - 2, (hR - hL) + 2, 5);
  ctx.fillStyle = shorts.base; ctx.fillRect(hL, botY - 1, hR - hL, 3);
}

/**
 * Draws the body. Must be called with ctx already translated to the
 * fighter's origin; dir (+1/-1) flips on X. The head (photo) is drawn by game.js separately.
 * The archetype (rig.bodyKey + rig.dims) controls proportions, thicknesses and the
 * distinctive details (gloves, shoulder pads, scarf, gi/belt).
 */
export function drawBody(ctx, rig, palette, dir, outfitKey = 'boxing', stage = 0) {
  const D = rig.dims;
  const skin = tones(palette.skin);
  const shoe = tones('#e8e0f0');
  const [aU, aF, aH] = D.armW;   // thicknesses: upper arm / forearm / hand
  const [lU, lF, lS] = D.legW;   // thigh / shin / foot (radius)
  const wear = outfitWear(outfitKey, palette); // what the outfit covers

  // tone of a garment (or skin if null), with a darker back variant
  const garment = (hex, back = false) => hex ? tones(back ? shade(hex, -22) : hex) : (back
    ? { base: shade(palette.skin, -26), dark: shade(palette.skin, -52), light: shade(palette.skin, -6) }
    : skin);

  ctx.save();
  ctx.scale(dir, 1); // we always work "facing right"

  // --- back layers (back arm and leg, darker) ---
  // back leg: thigh with pant leg, shin with pant leg or skin
  capsule(ctx, rig.hipB, rig.kneeB, lU, lF, garment(wear.thigh, true), dir);
  capsule(ctx, rig.kneeB, rig.footB, lF, lS, garment(wear.shin, true), dir);
  shoe3(ctx, rig.footB, shade2(shoe, -20), -1);
  // back arm: sleeve or skin
  capsule(ctx, rig.shoulderB, rig.elbowB, aU - 1, aF - 1, garment(wear.arm, true), dir);
  capsule(ctx, rig.elbowB, rig.handB, aF - 1, aH - 1, garment(wear.forearm, true), dir);
  handOrGlove(ctx, rig.handB, aH, garment(wear.forearm, true), wear, palette, 'back');

  // --- torso: painted by the OUTFIT (with its damage according to stage) ---
  drawOutfitTorso(ctx, rig, dir, palette, stage, outfitKey);

  // --- front layers (front leg and arm) ---
  capsule(ctx, rig.hipF, rig.kneeF, lU, lF, garment(wear.thigh), dir);
  capsule(ctx, rig.kneeF, rig.footF, lF, lS, garment(wear.shin), dir);
  shoe3(ctx, rig.footF, shoe, 1);
  // front arm (can be a colored fist if punching)
  capsule(ctx, rig.shoulderF, rig.elbowF, aU, aF, garment(wear.arm), dir);
  capsule(ctx, rig.elbowF, rig.handF, aF, aH, garment(wear.forearm), dir);
  const atk = rig.flags.atk;
  const fistCol = (atk === 'super' || atk === 'fireball') ? tones('#fff27a')
    : (atk === 'punch' || atk === 'airpunch') ? tones('#d63440') : null;
  handOrGlove(ctx, rig.handF, aH, garment(wear.forearm), wear, palette, 'front', fistCol, atk);

  // super flash / projectile charge
  if (rig.flags.superFx || rig.flags.firing) {
    ctx.fillStyle = rig.flags.firing ? 'rgba(255,180,70,0.5)' : 'rgba(255,242,122,0.5)';
    ctx.beginPath(); ctx.arc(rig.handF.x, rig.handF.y, 10, 0, 7); ctx.fill();
  }
  // parry flash: cyan aura around the torso
  if (rig.flags.parryFx) {
    ctx.strokeStyle = 'rgba(154,255,216,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, -40, 22, 0, 7); ctx.stroke();
  }

  ctx.restore();
}

// Hand according to the outfit: boxing glove (shirt color), white glove (astronaut),
// fist with wraps (wrap), or bare hand. Colored fist when punching.
function handOrGlove(ctx, p, r, baseCol, wear, palette, layer, fistCol, atk) {
  const hand = wear.hand;
  if (hand === 'glove' || hand === 'glove-white') {
    const col = hand === 'glove-white' ? '#e8ecf2' : palette.shirt;
    const g = tones(layer === 'back' ? shade(col, -24) : col);
    const rad = r + 2;
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(p.x, p.y, rad + 1, 0, 7); ctx.fill();
    ctx.fillStyle = g.base; ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, 7); ctx.fill();
    ctx.fillStyle = g.light; ctx.beginPath(); ctx.arc(p.x - rad * 0.3, p.y - rad * 0.3, rad * 0.4, 0, 7); ctx.fill();
    if (fistCol && layer === 'front') { ctx.fillStyle = fistCol.base; ctx.beginPath(); ctx.arc(p.x, p.y, rad * 0.6, 0, 7); ctx.fill(); }
    return;
  }
  const col = (fistCol && layer === 'front') ? fistCol : baseCol;
  joint(ctx, p, (atk === 'super' || atk === 'fireball') ? r + 1 : r, col);
  if (hand === 'wrap') { // martial artist wraps
    ctx.strokeStyle = '#e8e0f0'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(p.x - r, p.y); ctx.lineTo(p.x + r, p.y); ctx.stroke();
  }
}

// small tone variation for an already built {base,dark,light} object
function shade2(t, amt) { return { base: shade(rgbHex(t.base), amt), dark: shade(rgbHex(t.dark), amt), light: shade(rgbHex(t.light), amt) }; }
// converts 'rgb(r,g,b)' or '#rrggbb' to '#rrggbb'
function rgbHex(c) {
  if (c[0] === '#') return c;
  const m = c.match(/\d+/g); if (!m) return '#808080';
  return '#' + m.slice(0, 3).map((v) => (+v).toString(16).padStart(2, '0')).join('');
}
