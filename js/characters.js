// COMPLETE CHARACTERS (body + outfit merged) rendered with the real pixel art
// pipeline (pixelbody.js). Each character defines:
//   name, proportions (for the rig), draw(rig, dir, pal, stage) that rasterizes its
//   silhouette into the PIXEL buffers and shades it.
// A character = a complete look you identify with and pick with the arrows.
import { PIXEL } from './pixelbody.js';

const { ensureBuffers, clearBuffers, stroke, blob, poly, shadeAndBlit, hexToRgb } = PIXEL;

// --- materials (id -> color). id 0 reserved = empty ---
// Keep ids stable so the 'detail' paints over the right material.
const MAT = {
  skin: 1, shirt: 2, short: 3, glove: 4, belt: 5, hair: 6, shoe: 7, trim: 8, dark: 9,
  cuff: 10, gloveHi: 11,
};

// Boxer proportions in rig space (they match the 'boxer'
// archetype so the poses fit). We reuse the rig lengths; here we only
// define the THICKNESSES for the pixel silhouette.
const BOXER = {
  key: 'boxer', name: 'Boxeador', bodyKey: 'boxer', renderer: 'pixel',
  // thicknesses (radii) of the silhouette
  neckW: 4, torsoTopW: 11, torsoBotW: 9, upperArmW: 5, foreArmW: 4.5,
  thighW: 6, shinW: 5, gloveR: 6,
};

// Draws a REAL boxing glove (not a circle): glove shape with a rounded
// fist, separate thumb and WHITE WRIST WRAP, oriented along the forearm.
// The wrap + a light highlight make the glove stand out even if the torso
// is the same color. dep high so it always stays in front of its arm.
function boxingGlove(wrist, elbow, matId, dep) {
  const ang = Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x);
  const cx = wrist.x + Math.cos(ang) * 4, cy = wrist.y + Math.sin(ang) * 4;
  // white wrist wrap first (stays behind the fist, toward the forearm)
  const wx = wrist.x - Math.cos(ang) * 1.5, wy = wrist.y - Math.sin(ang) * 1.5;
  blob(wx, wy, 4.2, 3.6, MAT.cuff, dep + 0.4, ang);
  // glove body
  blob(cx, cy, 6.6, 5.6, matId, dep + 0.5, ang);
  // separate thumb
  const px = cx + Math.cos(ang - 1.25) * 4.2, py = cy + Math.sin(ang - 1.25) * 4.2;
  blob(px, py, 2.8, 2.4, matId, dep + 0.55, ang);
  // light round highlight on the fist (leather shine)
  const hx = cx + Math.cos(ang) * 2 + Math.cos(ang - 1.57) * 1.5;
  const hy = cy + Math.sin(ang) * 2 + Math.sin(ang - 1.57) * 1.5;
  blob(hx, hy, 2, 1.6, MAT.gloveHi, dep + 0.6, ang);
}

// Real human hand (fist): palm + 4 suggested knuckles.
function fist(wrist, elbow, dir, matId, dep) {
  const ang = Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x);
  const cx = wrist.x + Math.cos(ang) * 2.5, cy = wrist.y + Math.sin(ang) * 2.5;
  blob(cx, cy, 3.4, 3, matId, dep, ang);
  // knuckles: two little bumps at the front
  blob(cx + Math.cos(ang) * 2, cy + Math.sin(ang) * 2, 1.6, 2.4, matId, dep + 0.1, ang);
}

// ---------------- BOXER ----------------
function drawBoxer(rig, dir, pal, stage) {
  ensureBuffers(); clearBuffers();
  const skin = hexToRgb(pal.skin);
  const shirt = hexToRgb(pal.shirt);
  const short = hexToRgb(pal.shorts);
  const B = BOXER;

  // Depths: back (-1), torso/legs (0), front (+1). Higher = in front.
  // ----- BACK LEG -----
  stroke(rig.hipB, rig.kneeB, B.thighW, B.thighW - 1, MAT.short, -1);
  stroke(rig.kneeB, rig.footB, B.shinW, B.shinW - 1.5, MAT.skin, -1);
  shoe(rig.footB, -1, MAT.shoe, -0.9);
  // ----- BACK ARM -----
  stroke(rig.shoulderB, rig.elbowB, B.upperArmW, B.foreArmW, MAT.skin, -0.8);
  stroke(rig.elbowB, rig.handB, B.foreArmW, B.foreArmW - 0.5, MAT.skin, -0.8);
  boxingGlove(rig.handB, rig.elbowB, MAT.glove, -0.6);

  // ----- TORSO (blended with neck and hips, continuous silhouette) -----
  // neck
  stroke(rig.neckTop, rig.spineTop, B.neckW, B.neckW + 1, MAT.skin, 0.2);
  // torso as a filled polygon shoulders->waist
  const topY = Math.min(rig.shoulderF.y, rig.shoulderB.y);
  const botY = rig.hip.y + 2;
  poly([
    { x: -B.torsoTopW, y: topY + 1 }, { x: -B.torsoTopW + 1, y: topY - 2 },
    { x: B.torsoTopW - 1, y: topY - 2 }, { x: B.torsoTopW, y: topY + 1 },
    { x: B.torsoBotW, y: botY }, { x: -B.torsoBotW, y: botY },
  ], MAT.shirt, 0.3);
  // suggested pec/abdomen with skin under the strap (lower part = shorts)
  poly([
    { x: -B.torsoBotW, y: botY - 3 }, { x: B.torsoBotW, y: botY - 3 },
    { x: B.torsoBotW + 1, y: botY + 3 }, { x: -B.torsoBotW - 1, y: botY + 3 },
  ], MAT.short, 0.35);

  // ----- FRONT LEG -----
  stroke(rig.hipF, rig.kneeF, B.thighW, B.thighW - 1, MAT.short, 0.6);
  stroke(rig.kneeF, rig.footF, B.shinW, B.shinW - 1.5, MAT.skin, 0.6);
  shoe(rig.footF, 1, MAT.shoe, 0.7);
  // ----- FRONT ARM -----
  stroke(rig.shoulderF, rig.elbowF, B.upperArmW, B.foreArmW, MAT.skin, 0.9);
  stroke(rig.elbowF, rig.handF, B.foreArmW, B.foreArmW - 0.5, MAT.skin, 0.9);
  boxingGlove(rig.handF, rig.elbowF, MAT.glove, 1.5);

  // materials with base color
  // the glove uses its own red, more intense than the shirt, to stand out
  const gloveRgb = [Math.min(255, shirt[0] + 20), Math.max(0, shirt[1] - 10), Math.max(0, shirt[2] - 10)];
  const mats = {
    [MAT.skin]: { rgb: skin },
    [MAT.shirt]: { rgb: shirt },
    [MAT.short]: { rgb: short },
    [MAT.glove]: { rgb: gloveRgb, hard: 1 },
    [MAT.cuff]: { rgb: [236, 230, 240], hard: 1 },
    [MAT.gloveHi]: { rgb: [255, 180, 180], hard: 1 },
    [MAT.belt]: { rgb: [242, 193, 74], hard: 1 },
    [MAT.shoe]: { rgb: [232, 224, 240] },
  };

  // detail: champion belt (golden band at the waist), tank top straps,
  // logo, and outfit wear according to stage.
  const detail = (x, y, i, matId, shade, set) => {
    const ry = y - PIXEL.ORIGIN_Y; // y in rig coords
    // golden belt just below the torso
    if (matId === MAT.short && Math.abs(ry - (botY)) < 1.4) set([242, 193, 74]);
    // damage: stains/tears on the shirt
    if (stage >= 2 && matId === MAT.shirt && ((x * 7 + y * 13 + stage) % (stage >= 4 ? 7 : 13) === 0)) set([40, 24, 32]);
    if (stage >= 3 && matId === MAT.skin && ((x * 5 + y * 11) % 17 === 0)) set([150, 60, 60]); // bruises on the skin
  };

  shadeAndBlit(mats, '#140b1c', detail);
  return PIXEL.buf;
}

// real little boot: sole + instep
function shoe(foot, facing, matId, dep) {
  const fx = facing * 2.5;
  blob(foot.x + fx, foot.y - 1, 5, 3, matId, dep);
  blob(foot.x + fx * 1.4, foot.y + 0.5, 4, 2, matId, dep + 0.05);
}

export const CHARACTERS = { boxer: { ...BOXER, draw: drawBoxer } };
export const CHAR_KEYS = Object.keys(CHARACTERS);
export const charOf = (key) => CHARACTERS[key] || CHARACTERS.boxer;
