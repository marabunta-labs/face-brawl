// OUTFITS (clothing layer) in pixel art, drawn over the rig's skeleton.
// Each outfit is a function draw(ctx, rig, dir, P, stage) that paints the garments
// anchored to the bones (torso, arms, legs, head) on top of the base body
// (skin) already drawn by body.js. P are shared helpers (capsules, discs...).
// stage 0..4 = damage level: 0 intact -> 4 in tatters; each outfit adds
// progressive wear overlays (tears, stains, cracks).
//
// Separate from the "body" (proportions/physics). A fighter has a bodyKey (how
// tall/wide) and an outfitKey (what clothes). So any body can wear any outfit.

const INK = '#1b1026';
const shade = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + a)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};
const tones = (hex) => ({ base: hex, dark: shade(hex, -40), light: shade(hex, 28) });

// deterministic pseudo-random by position (to scatter stable tears)
function hash(x, y, seed) {
  let h = (Math.imul((x | 0) + 1, 374761393) ^ Math.imul((y | 0) + 1, 668265263) ^ Math.imul(seed, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h >>> 0) / 4294967296;
}

// ---------- paint helpers over the rig (in "facing right" space) ----------
// Pieces are built with the same primitives as body.js so they match.
function limb(ctx, a, b, wA, wB, col) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 0.001, ang = Math.atan2(dy, dx);
  ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(ang);
  // outline + fill + lower shadow + upper highlight
  trap(ctx, 0, len, wA / 2 + 1, wB / 2 + 1, INK);
  disc(ctx, 0, 0, wA / 2 + 1, INK); disc(ctx, len, 0, wB / 2 + 1, INK);
  trap(ctx, 0, len, wA / 2, wB / 2, col.base);
  disc(ctx, 0, 0, wA / 2, col.base); disc(ctx, len, 0, wB / 2, col.base);
  ctx.fillStyle = col.dark; trap(ctx, 0, len, 0, 0, col.dark, wA / 2, wB / 2, wA * 0.14, wB * 0.14);
  ctx.fillStyle = col.light; ctx.fillRect(1, -wA / 2 + 0.5, len - 2, Math.max(1, wA * 0.16));
  ctx.restore();
}
function trap(ctx, x0, x1, hA, hB, color, loA, loB, hiA, hiB) {
  ctx.fillStyle = color; ctx.beginPath();
  if (loA === undefined) { ctx.moveTo(x0, -hA); ctx.lineTo(x1, -hB); ctx.lineTo(x1, hB); ctx.lineTo(x0, hA); }
  else { ctx.moveTo(x0, loA - hiA); ctx.lineTo(x1, loB - hiB); ctx.lineTo(x1, loB); ctx.lineTo(x0, loA); }
  ctx.closePath(); ctx.fill();
}
function disc(ctx, x, y, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }

// Torso panel following the rig's real silhouette (shoulders -> waist).
function torsoPath(ctx, rig, inset = 0) {
  const topY = Math.min(rig.shoulderF.y, rig.shoulderB.y) - 1 + inset;
  const botY = rig.hip.y + 3;
  const tw = rig.dims.torsoW - inset, hw = rig.dims.hipTorsoW - inset;
  ctx.beginPath();
  ctx.moveTo(-tw, topY + 2); ctx.lineTo(-tw + 2, topY);
  ctx.lineTo(tw - 2, topY); ctx.lineTo(tw, topY + 2);
  ctx.lineTo(hw, botY); ctx.lineTo(-hw, botY); ctx.closePath();
  return { topY, botY, tw, hw };
}
function fillTorso(ctx, rig, col, outline = true) {
  const g = torsoPath(ctx, rig);
  if (outline) { ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke(); torsoPath(ctx, rig); }
  ctx.fillStyle = col.base; ctx.fill();
  // back side shadow and front highlight
  ctx.fillStyle = col.dark; ctx.fillRect(-g.tw, g.topY + 2, 3, g.botY - g.topY - 2);
  ctx.fillStyle = col.light; ctx.fillRect(g.tw - 4, g.topY + 3, 2, g.botY - g.topY - 5);
  return g;
}

// Generic damage overlay: dark tears + "skin" showing through according to stage.
// skinHex lets the tears show the fighter's skin color.
function tatters(ctx, rig, stage, seed, skinHex) {
  if (stage < 2) return;
  const g = torsoPath(ctx, rig); // defines the torso box (does not fill)
  const n = stage >= 4 ? 10 : stage >= 3 ? 6 : 3;
  for (let i = 0; i < n; i++) {
    const rx = -g.tw + hash(i, 1, seed) * g.tw * 2;
    const ry = g.topY + 4 + hash(i, 2, seed) * (g.botY - g.topY - 6);
    const w = 2 + Math.round(hash(i, 3, seed) * 3);
    // tear: dark hole with skin showing through
    ctx.fillStyle = INK; ctx.fillRect(Math.round(rx), Math.round(ry), w, 2);
    if (skinHex) { ctx.fillStyle = shade(skinHex, -10); ctx.fillRect(Math.round(rx) + 1, Math.round(ry), Math.max(1, w - 2), 1); }
  }
  // dirt stains (from stage 1 really, but reinforced here)
  if (stage >= 3) {
    for (let i = 0; i < 5; i++) {
      const sx = -g.tw + hash(i, 7, seed) * g.tw * 2, sy = g.topY + 3 + hash(i, 8, seed) * (g.botY - g.topY);
      ctx.fillStyle = 'rgba(40,24,20,0.5)'; ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
    }
  }
}
// light dirt stain (stage 1): dust on the torso
function grime(ctx, rig, stage, seed) {
  if (stage < 1) return;
  const g = torsoPath(ctx, rig);
  const n = stage;
  for (let i = 0; i < n * 2; i++) {
    const sx = -g.tw + hash(i, 11, seed) * g.tw * 2, sy = g.topY + 3 + hash(i, 12, seed) * (g.botY - g.topY);
    ctx.fillStyle = 'rgba(30,18,16,0.35)'; ctx.fillRect(Math.round(sx), Math.round(sy), 2, 1);
  }
}

const P = { limb, disc, torsoPath, fillTorso, tatters, grime, tones, shade, INK };

// ============================ OUTFITS ============================
// Signature: draw(ctx, rig, dir, pal, stage). pal = { skin, shirt, shorts } of the fighter.
// They return nothing; they paint on the ctx already translated and scaled (dir) by body.js.

// --- BOXING: tank top, shorts with champion belt, gloves ---
function boxing(ctx, rig, dir, pal, stage) {
  const shirt = tones(pal.shirt), shorts = tones(pal.shorts);
  const g = fillTorso(ctx, rig, shirt);
  // tank top neckline
  ctx.fillStyle = shirt.dark; ctx.fillRect(-6, g.topY, 12, 3);
  // golden champion belt
  ctx.fillStyle = INK; ctx.fillRect(-g.hw - 1, g.botY - 2, g.hw * 2 + 2, 5);
  ctx.fillStyle = '#f2c14a'; ctx.fillRect(-g.hw, g.botY - 1, g.hw * 2, 3);
  ctx.fillStyle = '#fff2a0'; ctx.fillRect(-2, g.botY - 1, 4, 3); // buckle
  grime(ctx, rig, stage, 11); tatters(ctx, rig, stage, 11, pal.skin);
  return { gloves: pal.shirt };
}

// --- SUIT: jacket with lapels, shirt, fluttering tie, trousers ---
function suit(ctx, rig, dir, pal, stage) {
  const jacket = tones('#2a2e42'), pant = tones('#23263a'), shirtw = tones('#eef0f6');
  const g = fillTorso(ctx, rig, jacket);
  // shirt (central triangle) + lapels
  ctx.fillStyle = shirtw.base;
  ctx.beginPath(); ctx.moveTo(-5, g.topY + 1); ctx.lineTo(0, g.botY - 4); ctx.lineTo(5, g.topY + 1); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = jacket.dark; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-6, g.topY); ctx.lineTo(-2, g.topY + 7); ctx.moveTo(6, g.topY); ctx.lineTo(2, g.topY + 7); ctx.stroke();
  // tie that flutters with the animation/hit
  const sway = Math.sin((rig.t || 0) * 0.18) * 2 + (rig.flags.atk ? 3 : 0);
  ctx.fillStyle = '#c0304a';
  ctx.beginPath();
  ctx.moveTo(-2, g.topY + 2); ctx.lineTo(2, g.topY + 2);
  ctx.lineTo(1.5 + sway, g.botY - 6); ctx.lineTo(-1.5 + sway, g.botY - 6); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8c1e34'; ctx.fillRect(-1 + sway * 0.6, g.botY - 8, 2, 2);
  // buttons
  ctx.fillStyle = '#f2c14a'; ctx.fillRect(0, g.topY + 9, 1, 1); ctx.fillRect(0, g.topY + 13, 1, 1);
  grime(ctx, rig, stage, 23); tatters(ctx, rig, stage, 23, pal.skin);
  return { pant: '#23263a' };
}

// --- BIKINI: two pieces, lots of skin (the base body is already skin), top + bottoms ---
function bikini(ctx, rig, dir, pal, stage) {
  const top = tones(pal.shirt), bot = tones(pal.shorts);
  // the torso is NOT fully covered: only the "top" (band on the chest) and the bottoms
  const topY = Math.min(rig.shoulderF.y, rig.shoulderB.y) - 1;
  const botY = rig.hip.y + 3;
  const tw = rig.dims.torsoW, hw = rig.dims.hipTorsoW;
  // top: band on the upper torso
  ctx.fillStyle = INK; ctx.fillRect(-tw, topY + 4, tw * 2, 5);
  ctx.fillStyle = top.base; ctx.fillRect(-tw + 1, topY + 5, tw * 2 - 2, 3);
  ctx.fillStyle = top.light; ctx.fillRect(-tw + 1, topY + 5, tw * 2 - 2, 1);
  // neck straps
  ctx.strokeStyle = top.base; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-tw + 3, topY + 5); ctx.lineTo(-2, topY); ctx.moveTo(tw - 3, topY + 5); ctx.lineTo(2, topY); ctx.stroke();
  // bottoms
  ctx.fillStyle = INK; ctx.fillRect(-hw - 1, botY - 2, hw * 2 + 2, 5);
  ctx.fillStyle = bot.base; ctx.fillRect(-hw, botY - 1, hw * 2, 3);
  ctx.fillStyle = bot.light; ctx.fillRect(-hw, botY - 1, hw * 2, 1);
  // side bows
  ctx.fillStyle = bot.dark; ctx.fillRect(-hw - 1, botY - 1, 1, 3); ctx.fillRect(hw, botY - 1, 1, 3);
  // damage: on the bikini the "damage" is scratches/bruises on the skin + frayed fabric
  if (stage >= 2) {
    const n = stage >= 4 ? 6 : stage >= 3 ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const sx = -tw + hash(i, 5, 44) * tw * 2, sy = topY + 10 + hash(i, 6, 44) * (botY - topY - 12);
      ctx.strokeStyle = 'rgba(170,30,50,0.8)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + 3, sy + 2); ctx.stroke();
    }
  }
  return {};
}

// --- ASTRONAUT: white suit with tubes, helmet with visor, backpack ---
function astronaut(ctx, rig, dir, pal, stage) {
  const suitw = tones('#e8ecf2'), accent = tones(pal.shirt);
  const g = fillTorso(ctx, rig, suitw);
  // chest panel/controls with lights
  ctx.fillStyle = '#2a2e42'; ctx.fillRect(-5, g.topY + 6, 10, 7);
  for (const [cx, cc] of [[-3, '#5ad65a'], [0, '#f2d03a'], [3, '#e0384a']]) { ctx.fillStyle = cc; ctx.fillRect(cx, g.topY + 8, 1, 1); }
  ctx.fillStyle = '#9ad8ff'; ctx.fillRect(-3, g.topY + 11, 6, 1);
  // flag stripe (player color)
  ctx.fillStyle = accent.base; ctx.fillRect(g.tw - 3, g.topY + 3, 2, 6);
  // rings on the limbs (drawn at the elbows/knees via rig)
  ctx.fillStyle = accent.base;
  for (const j of [rig.elbowF, rig.kneeF]) { ctx.fillRect(Math.round(j.x) - 3, Math.round(j.y) - 1, 6, 2); }
  // tube connecting chest to the backpack, sways a little
  const sway = Math.sin((rig.t || 0) * 0.12) * 1.5;
  ctx.strokeStyle = '#b8c0cc'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-4, g.topY + 9); ctx.quadraticCurveTo(-g.tw - 4 + sway, g.topY + 14, -g.tw, g.topY + 18); ctx.stroke();
  grime(ctx, rig, stage, 71);
  // damage: cracks + scorching on the suit
  if (stage >= 2) {
    const n = stage >= 4 ? 8 : stage >= 3 ? 5 : 3;
    for (let i = 0; i < n; i++) {
      const rx = -g.tw + hash(i, 9, 71) * g.tw * 2, ry = g.topY + 4 + hash(i, 10, 71) * (g.botY - g.topY - 6);
      ctx.fillStyle = i % 2 ? '#3a2a2a' : INK; ctx.fillRect(Math.round(rx), Math.round(ry), 2, 2);
    }
  }
  return { helmet: true, accent: pal.shirt };
}

// --- MILITARY: camouflage shirt, tactical vest, belt, beret ---
function military(ctx, rig, dir, pal, stage) {
  const camoA = tones('#4a5a32'), camoB = '#38461f', camoC = '#6a7a46';
  const g = fillTorso(ctx, rig, camoA);
  // camouflage patches
  for (let i = 0; i < 10; i++) {
    const mx = -g.tw + hash(i, 1, 55) * g.tw * 2, my = g.topY + 2 + hash(i, 2, 55) * (g.botY - g.topY);
    ctx.fillStyle = i % 2 ? camoB : camoC; ctx.fillRect(Math.round(mx), Math.round(my), 2 + (i % 2), 2);
  }
  // tactical vest (darker central panel with pockets)
  ctx.fillStyle = '#2e3524'; ctx.fillRect(-g.tw + 3, g.topY + 3, g.tw * 2 - 6, g.botY - g.topY - 4);
  ctx.fillStyle = '#20261a'; ctx.fillRect(-5, g.topY + 6, 4, 4); ctx.fillRect(1, g.topY + 6, 4, 4); // pockets
  // belt
  ctx.fillStyle = INK; ctx.fillRect(-g.hw - 1, g.botY - 2, g.hw * 2 + 2, 4);
  ctx.fillStyle = '#8a7a3a'; ctx.fillRect(-1, g.botY - 2, 3, 4);
  grime(ctx, rig, stage, 55); tatters(ctx, rig, stage, 55, pal.skin);
  return { beret: true };
}

// Garment config per outfit: which colors arms/legs wear (null = bare
// skin), head accessories, and whether the hands are gloves. body.js uses this to
// paint the limbs to match the torso.
// wear(pal) -> { arm, forearm, thigh, shin, hand, head }
//   arm/forearm: sleeve color (or null = skin) · thigh/shin: pant leg color
//   hand: 'glove'|'wrap'|null · head: 'helmet'|'beret'|null
export const OUTFITS = {
  boxing: {
    name: 'Boxing', draw: boxing,
    wear: (p) => ({ arm: null, forearm: null, thigh: p.shorts, shin: null, hand: 'glove', head: null }),
  },
  suit: {
    name: 'Suit', draw: suit,
    wear: () => ({ arm: '#2a2e42', forearm: '#2a2e42', thigh: '#23263a', shin: '#23263a', hand: null, head: null }),
  },
  bikini: {
    name: 'Bikini', draw: bikini,
    wear: () => ({ arm: null, forearm: null, thigh: null, shin: null, hand: null, head: null }),
  },
  astronaut: {
    name: 'Astronaut', draw: astronaut,
    wear: () => ({ arm: '#e8ecf2', forearm: '#e8ecf2', thigh: '#e8ecf2', shin: '#e8ecf2', hand: 'glove-white', head: 'helmet' }),
  },
  military: {
    name: 'Military', draw: military,
    wear: () => ({ arm: '#4a5a32', forearm: '#4a5a32', thigh: '#38461f', shin: '#38461f', hand: null, head: 'beret' }),
  },
};
export const OUTFIT_KEYS = Object.keys(OUTFITS);
export const outfitOf = (key) => OUTFITS[key] || OUTFITS.boxing;
export const outfitWear = (key, pal) => outfitOf(key).wear(pal);

/** Draws the outfit over the torso. Returns metadata. */
export function drawOutfitTorso(ctx, rig, dir, pal, stage, outfitKey) {
  return outfitOf(outfitKey).draw(ctx, rig, dir, pal, stage) || {};
}

/**
 * Draws a head accessory (astronaut helmet, military beret) around
 * the face. Called from game.js, in the already translated head space:
 * (0,0) = chin anchor, the face occupies [-HEAD/2,-HEAD]..[HEAD/2,0].
 * stage scales the deterioration (cracked visor, torn beret).
 */
export function drawHeadGear(ctx, outfitKey, HEAD, stage, pal) {
  const head = outfitOf(outfitKey).wear(pal).head;
  if (head === 'helmet') {
    const cx = 0, cy = -HEAD * 0.5, r = HEAD * 0.62;
    // helmet bubble (ring), semi-transparent to see the face
    ctx.strokeStyle = '#cfd6e0'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(180,210,255,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, r - 2, 0, 7); ctx.stroke();
    // reflection on the visor
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx - r * 0.3, cy - r * 0.3, r * 0.5, Math.PI * 1.1, Math.PI * 1.5); ctx.stroke();
    // helmet collar
    ctx.fillStyle = '#b8c0cc'; ctx.fillRect(-r * 0.7, -2, r * 1.4, 3);
    // cracks if damaged
    if (stage >= 2) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1;
      const n = stage >= 4 ? 4 : stage >= 3 ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const a = hash(i, 1, 71) * 6.28;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3);
        ctx.lineTo(cx + Math.cos(a + 0.3) * r, cy + Math.sin(a + 0.3) * r); ctx.stroke();
      }
    }
  } else if (head === 'beret') {
    const cx = 0, cy = -HEAD * 0.92, w = HEAD * 0.5;
    ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(cx, cy, w, w * 0.5, -0.15, 0, 7); ctx.fill();
    ctx.fillStyle = stage >= 3 ? '#3a4420' : '#4a5a32'; ctx.beginPath(); ctx.ellipse(cx - 1, cy - 1, w - 1, w * 0.45, -0.15, 0, 7); ctx.fill();
    ctx.fillStyle = '#6a7a46'; ctx.beginPath(); ctx.ellipse(cx - w * 0.3, cy - 2, w * 0.3, w * 0.2, -0.15, 0, 7); ctx.fill();
    // badge
    ctx.fillStyle = '#f2c14a'; ctx.fillRect(Math.round(cx + w * 0.4), Math.round(cy - 2), 2, 2);
    // torn beret
    if (stage >= 3) { ctx.fillStyle = INK; ctx.fillRect(Math.round(cx - w * 0.2), Math.round(cy - w * 0.4), 2, 2); }
  }
}

export { P as OUTFIT_HELPERS };
