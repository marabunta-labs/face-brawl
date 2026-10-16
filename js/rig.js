// Fighter skeleton: computes joint positions from the state (idle, walk, jump,
// punch, super, kick, block, hurt, KO).
// Separates the POSE (this file) from the DRAWING (body.js). Coordinates in local space
// "facing right": origin at the feet, Y up is negative.
// Flipping (facing left) is applied by the drawing code with an X scale.

// ---------- BODY ARCHETYPES ----------
// Each archetype defines its proportions (logical px) and animation "feel".
// The head (photo) is placed by game.js using headSize. shoulderX is the half-width
// of the shoulders where the arms are anchored. 'bounce'/'weight' modulate the animation:
// bounce = how much it bobs when breathing/walking; weight = heaviness (more = slow and steady).
// Combat stats (speed/dmg/defense/jump) are read by game.js via bodyStats().
export const ARCHETYPES = {
  // Boxer: balanced. The already polished "classic" body (original values).
  boxer: {
    name: 'Boxer', hipY: -34, spine: 24, neck: 3, shoulderX: 13, hipW: 10,
    upperArm: 13, foreArm: 12, thigh: 17, shin: 16, headSize: 40,
    armW: [9, 7, 6], legW: [11, 9, 6], torsoW: 15, hipTorsoW: 10,
    bounce: 1, weight: 1, gloves: true,
    stats: { speed: 1, dmg: 1, defense: 1, jump: 1 },
  },
  // Bruiser: tall and wide, thick arms, head a bit small for the body.
  // Slow but hits hard and takes a beating. Shoulder pads and suspenders.
  heavy: {
    name: 'Heavyweight', hipY: -36, spine: 28, neck: 2, shoulderX: 18, hipW: 13,
    upperArm: 14, foreArm: 13, thigh: 17, shin: 16, headSize: 38,
    armW: [13, 10, 8], legW: [15, 12, 8], torsoW: 21, hipTorsoW: 15,
    bounce: 0.6, weight: 1.6, straps: true,
    stats: { speed: 0.82, dmg: 1.25, defense: 1.3, jump: 0.85 },
  },
  // Agile: short and slim, springy legs, head a bit big (chibi). Fast,
  // bounces a lot. Wears a fluttering scarf.
  agile: {
    name: 'Agile', hipY: -30, spine: 21, neck: 3, shoulderX: 11, hipW: 8,
    upperArm: 12, foreArm: 11, thigh: 16, shin: 15, headSize: 42,
    armW: [7, 5, 5], legW: [9, 7, 5], torsoW: 12, hipTorsoW: 8,
    bounce: 1.5, weight: 0.7, scarf: true,
    stats: { speed: 1.25, dmg: 0.85, defense: 0.85, jump: 1.1 },
  },
  // Karateka: slender and tall, long legs (kicks with reach), gi with belt.
  // Balanced-technical, high jump.
  karate: {
    name: 'Karateka', hipY: -38, spine: 25, neck: 3, shoulderX: 13, hipW: 10,
    upperArm: 13, foreArm: 13, thigh: 19, shin: 18, headSize: 40,
    armW: [9, 7, 6], legW: [11, 9, 6], torsoW: 14, hipTorsoW: 10,
    bounce: 1.1, weight: 0.95, gi: true,
    stats: { speed: 1.05, dmg: 1, defense: 0.95, jump: 1.15 },
  },
};
export const BODY_KEYS = Object.keys(ARCHETYPES);
export const bodyOf = (key) => ARCHETYPES[key] || ARCHETYPES.boxer;
/** Combat stats of the archetype (for game.js). */
export const bodyStats = (key) => bodyOf(key).stats;

// Compatibility: BODY still exists as the default archetype (boxer).
export const BODY = ARCHETYPES.boxer;

const lerp = (a, b, t) => a + (b - a) * t;
// attack progress 0..1 (startup -> active -> recover)
function atkExt(A) {
  if (!A) return 0;
  if (A.t <= A.startup) return A.t / A.startup;
  if (A.t <= A.startup + A.active) return 1;
  return Math.max(0, 1 - (A.t - A.startup - A.active) / A.recover);
}
// a point from an origin + angle + length (ang 0 = +X, goes up with -Y)
const seg = (o, ang, len) => ({ x: o.x + Math.cos(ang) * len, y: o.y + Math.sin(ang) * len });
const D2R = Math.PI / 180;

/**
 * Returns the rig: { hip, spineTop, neckTop, head, shoulderF/B, elbowF/B, handF/B,
 * hipF/B, kneeF/B, footF/B, headTilt }. All in "facing right" space.
 */
export function computeRig(f) {
  const A = f.atk;
  const air = !f.grounded;
  const dashing = f.dash > 0;
  const down = f.down || f.knocked > 0;              // knocked down by a sweep
  const sweeping = A && A.type === 'sweep';
  const aerial = A && (A.type === 'airpunch' || A.type === 'airkick');
  const firing = A && A.type === 'fireball';
  const grabbing = A && A.type === 'grab';
  const walking = f.grounded && Math.abs(f.vx) > 0.2 && !A && !dashing;
  const hurt = f.stun > 0 && !f.blocking;
  const ko = f.ko;
  const t = f.anim;
  const B = bodyOf(f.bodyKey);                 // fighter's archetype
  const breathe = (!A && !air && !walking && !hurt && !ko) ? Math.sin(t * 0.08) * 0.8 * B.bounce : 0;
  const walkPhase = Math.sin(t * 0.35);
  const e = atkExt(A);

  // hip: lowers when crouching (air), a lot on a sweep, flat on the ground when knocked down
  const crouch = down ? 26 : sweeping ? 16 : air ? 4 : 0;
  const hip = { x: 0, y: B.hipY + crouch + breathe * 0.5 };

  // spine: slight sway/lean
  let leanAng = -90 * D2R; // torso upward
  if (hurt) leanAng += 22 * D2R;         // bends backward when hit
  else if (A && (A.type === 'punch' || A.type === 'super')) leanAng -= 8 * D2R; // leans forward when punching
  else leanAng += walkPhase * 2 * D2R;
  const spineTop = seg(hip, leanAng, B.spine);
  const neckTop = seg(spineTop, leanAng, B.neck);
  // head anchor (center of the face): on top of the neck
  const head = { x: neckTop.x, y: neckTop.y - 2 + breathe };
  const headTilt = hurt ? -0.25 : ko ? 0.5 : 0;

  // shoulders and hips (limb anchors). shoulderX comes from the archetype:
  // bruisers have wider shoulders, agile ones narrower.
  const shoulderF = { x: spineTop.x + B.shoulderX, y: spineTop.y + 2 };
  const shoulderB = { x: spineTop.x - B.shoulderX, y: spineTop.y + 2 };
  const hipF = { x: hip.x + B.hipW * 0.5, y: hip.y };
  const hipB = { x: hip.x - B.hipW * 0.5, y: hip.y };

  // Convention: Y DOWN is positive (like the canvas). A limb that HANGS
  // uses angle ~ +90°. UP (guard) ~ -90°. FORWARD (+X) ~ 0°.

  // ---------- LEGS ----------
  let kneeF, footF, kneeB, footB;
  const stance = 6;
  if (down) {
    // knocked down: legs stretched forward, body low
    kneeF = seg(hipF, 20 * D2R, B.thigh);
    footF = seg(kneeF, 5 * D2R, B.shin);
    kneeB = seg(hipB, 15 * D2R, B.thigh);
    footB = seg(kneeB, 2 * D2R, B.shin);
  } else if (sweeping) {
    // sweep: crouched very low, front leg sweeps along the ground
    kneeF = seg(hipF, lerp(85, 2, e) * D2R, B.thigh);
    footF = seg(kneeF, lerp(90, -2, e) * D2R, B.shin + e * 8);
    kneeB = seg(hipB, 120 * D2R, B.thigh * 0.8);
    footB = seg(kneeB, 150 * D2R, B.shin * 0.8);
  } else if (aerial && A.type === 'airkick') {
    // air kick: front leg stretched down-forward
    kneeF = seg(hipF, lerp(40, 25, e) * D2R, B.thigh);
    footF = seg(kneeF, lerp(60, 20, e) * D2R, B.shin + e * 6);
    kneeB = seg(hipB, 95 * D2R, B.thigh);
    footB = seg(kneeB, 120 * D2R, B.shin);
  } else if (dashing) {
    // dash: legs in a fast stride
    kneeF = seg(hipF, 70 * D2R, B.thigh);
    footF = seg(kneeF, 55 * D2R, B.shin);
    kneeB = seg(hipB, 115 * D2R, B.thigh);
    footB = seg(kneeB, 130 * D2R, B.shin);
  } else if (A && A.type === 'kick') {
    // front kick: the front leg extends straight toward +X. In the active phase
    // the thigh rises to almost horizontal and the shin lines up with it
    // to give a long, straight leg with good reach.
    kneeF = seg(hipF, lerp(80, -8, e) * D2R, B.thigh);
    footF = seg(kneeF, lerp(95, -4, e) * D2R, B.shin + e * 10);
    // back leg firm (support), slightly bent backward
    kneeB = seg(hipB, 92 * D2R, B.thigh);
    footB = seg(kneeB, 96 * D2R, B.shin);
    footB.x -= 4;
  } else if (air) {
    // jump: both legs tucked toward the body (knees forward, feet
    // under the body). They used to spread like a split; now they stay together and
    // bent, with the front one a bit higher.
    kneeF = seg(hipF, 60 * D2R, B.thigh * 0.92);
    footF = seg(kneeF, 128 * D2R, B.shin * 0.9);
    kneeB = seg(hipB, 72 * D2R, B.thigh * 0.92);
    footB = seg(kneeB, 140 * D2R, B.shin * 0.9);
  } else {
    // standing / walking: alternating swing around the vertical (+90°)
    const sw = walking ? walkPhase * 16 * D2R : 0;
    kneeF = seg(hipF, 90 * D2R + sw, B.thigh);
    footF = seg(kneeF, 90 * D2R + sw * 0.6, B.shin);
    footF.x += stance * 0.4;
    kneeB = seg(hipB, 90 * D2R - sw, B.thigh);
    footB = seg(kneeB, 90 * D2R - sw * 0.6, B.shin);
    footB.x -= stance * 0.4;
  }

  // ---------- ARMS ----------
  let elbowF, handF, elbowB, handB;
  if (f.intro) {
    // presentation pose: salute with the front fist raised, back hand on the hip
    const wave = Math.sin(t * 0.15) * 8 * D2R;
    elbowF = seg(shoulderF, -55 * D2R + wave, B.upperArm);
    handF = seg(elbowF, -80 * D2R + wave * 1.5, B.foreArm);
    elbowB = seg(shoulderB, 120 * D2R, B.upperArm);
    handB = seg(elbowB, 170 * D2R, B.foreArm); // hand to the hip
  } else if (down) {
    // knocked down: arms hanging to the sides
    elbowF = seg(shoulderF, 30 * D2R, B.upperArm);
    handF = seg(elbowF, 10 * D2R, B.foreArm);
    elbowB = seg(shoulderB, 150 * D2R, B.upperArm);
    handB = seg(elbowB, 170 * D2R, B.foreArm);
  } else if (grabbing) {
    // grab: both arms extend forward to catch
    elbowF = seg(shoulderF, lerp(60, 5, e) * D2R, B.upperArm);
    handF = seg(elbowF, lerp(40, 0, e) * D2R, B.foreArm);
    elbowB = seg(shoulderB, lerp(70, 15, e) * D2R, B.upperArm);
    handB = seg(elbowB, lerp(50, 10, e) * D2R, B.foreArm);
  } else if (firing) {
    // projectile: both hands push forward (kamehameha pose)
    elbowF = seg(shoulderF, lerp(140, 10, e) * D2R, B.upperArm);
    handF = seg(elbowF, lerp(160, 0, e) * D2R, B.foreArm);
    elbowB = seg(shoulderB, lerp(130, 20, e) * D2R, B.upperArm);
    handB = seg(elbowB, lerp(150, 5, e) * D2R, B.foreArm);
  } else if (aerial && A.type === 'airpunch') {
    // diving air punch: front arm stretched down-forward
    elbowF = seg(shoulderF, lerp(120, 35, e) * D2R, B.upperArm);
    handF = seg(elbowF, lerp(150, 30, e) * D2R, B.foreArm + e * 6);
    elbowB = seg(shoulderB, -40 * D2R, B.upperArm);
    handB = seg(elbowB, -70 * D2R, B.foreArm);
  } else if (aerial) {
    // air kick: arms balancing (one up, one back)
    elbowF = seg(shoulderF, -30 * D2R, B.upperArm);
    handF = seg(elbowF, -55 * D2R, B.foreArm);
    elbowB = seg(shoulderB, 150 * D2R, B.upperArm);
    handB = seg(elbowB, 170 * D2R, B.foreArm);
  } else if (dashing) {
    // dash: arms tucked back from the speed
    elbowF = seg(shoulderF, 150 * D2R, B.upperArm);
    handF = seg(elbowF, 165 * D2R, B.foreArm);
    elbowB = seg(shoulderB, 155 * D2R, B.upperArm);
    handB = seg(elbowB, 170 * D2R, B.foreArm);
  } else if (sweeping) {
    // sweep: one hand on the ground for support, the other balancing
    elbowF = seg(shoulderF, 60 * D2R, B.upperArm);
    handF = seg(elbowF, 30 * D2R, B.foreArm);
    elbowB = seg(shoulderB, 140 * D2R, B.upperArm);
    handB = seg(elbowB, 150 * D2R, B.foreArm);
  } else if (f.win && f.grounded) {
    // victory: front arm up (fist to the sky), back arm on the hip
    const pump = Math.sin(t * 0.25) * 10 * D2R; // fist pumping
    elbowF = seg(shoulderF, -70 * D2R + pump, B.upperArm);
    handF = seg(elbowF, -90 * D2R + pump, B.foreArm);
    elbowB = seg(shoulderB, 70 * D2R, B.upperArm);
    handB = seg(elbowB, 60 * D2R, B.foreArm);
  } else if (f.blocking) {
    // closed high guard: elbows tucked in and forearms vertical in front of the
    // face forming a protective "X". Both fists rise to almost eye level
    // without crossing past the center.
    elbowF = seg(shoulderF, 125 * D2R, B.upperArm);
    handF = seg(elbowF, -78 * D2R, B.foreArm);
    elbowB = seg(shoulderB, 120 * D2R, B.upperArm);
    handB = seg(elbowB, -84 * D2R, B.foreArm);
  } else if (A && (A.type === 'punch' || A.type === 'super')) {
    // straight front punch (toward +X = 0°); back arm tucked in
    const reach = (A.reach || 30);
    const armLen = B.upperArm + B.foreArm;
    elbowF = seg(shoulderF, lerp(135, 2, e) * D2R, B.upperArm);
    handF = seg(elbowF, lerp(150, -2, e) * D2R, B.foreArm + e * (reach - armLen + 8));
    elbowB = seg(shoulderB, 120 * D2R, B.upperArm);
    handB = seg(elbowB, 150 * D2R, B.foreArm);
  } else {
    // rest: boxing guard. The front arm raises the forearm toward the
    // face/chest (fist up), the back one stays a bit lower covering the
    // torso. Elbows open outward so they don't cross the center line.
    const sw = walking ? walkPhase * 8 * D2R : 0;      // elbow sway when walking
    const bob = walking ? 0 : Math.sin(t * 0.08) * 3 * D2R; // guard breathing
    const droop = hurt ? 28 * D2R : 0;                  // when hit, the guard drops
    // front arm: elbow down-out, forearm up-forward (fist to the face)
    elbowF = seg(shoulderF, 105 * D2R + sw + droop, B.upperArm);
    handF = seg(elbowF, (hurt ? 70 : -52) * D2R + sw + bob, B.foreArm);
    // back arm: lower guard, covering the chest
    elbowB = seg(shoulderB, 112 * D2R - sw + droop, B.upperArm);
    handB = seg(elbowB, (hurt ? 80 : -30) * D2R - sw - bob, B.foreArm);
  }

  return {
    hip, spineTop, neckTop, head, headTilt,
    shoulderF, shoulderB, elbowF, elbowB, handF, handB,
    hipF, hipB, kneeF, kneeB, footF, footB,
    headSize: B.headSize,
    bodyKey: f.bodyKey || 'boxer',
    dims: B,                 // proportions/style of the archetype (used by body.js)
    walkPhase, t,
    flags: {
      air, walking, hurt, ko, down, dashing, sweeping, aerial, firing,
      blocking: f.blocking, atk: A ? A.type : null,
      superFx: A && A.super && A.t > A.startup,
      parryFx: f.parryFx > 0,
    },
  };
}
