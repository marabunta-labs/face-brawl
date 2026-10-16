// FACE BRAWL: 2D pixel-art fighting engine (384x264), fixed 60 Hz step.
import { KEYMAP } from './keys.js';
import { computeRig, bodyStats } from './rig.js';
import { drawBody } from './body.js';
import { drawHeadGear } from './outfits.js';
import { charOf, CHARACTERS } from './characters.js';
import { PIXEL } from './pixelbody.js';
import { tintBody, warmTint, loadBodySprites, getBodySprites, bodySpritesReady, spriteSetOf } from './sprite_bodies.js';
import { applyExpression } from './expr.js';
import { Music } from './music.js';
import { t as tr } from './i18n.js';
import { HEAD_PX } from './face.js'; // default size; each fighter brings its own headPx (with hair, larger)
// stages.js imports W/H/GROUND/drawFloor from this module: it is a module cycle,
// but makeStage is only used at runtime (constructor), so it is safe.
import { makeStage } from './stages.js';

// single background music instance, shared by the menu and the match
export const music = new Music();

// 384x252 screen: more headroom so jumps don't hit the ceiling. Feet
// stand on GROUND, midway down the floor: HORIZON is where the floor meets the background (perspective).
export const W = 384, H = 264, GROUND = 240, HORIZON = 204;
// super barrage hits: loose ones (3 damage each) and the final uppercut, which knocks the opponent down and launches them
const RUSH = {
  hits: 6, gap: 13, lastGap: 22, dashMax: 16, speed: 6.2, // ticks between punches (60 per second); the last one waits a little longer, like a wind-up
  mid: { type: 'punch', dmg: 2.4, stun: 12, kb: 0.2, stop: 5, reach: 0, labels: ['', '', ''], super: true },
  last: { type: 'uppercut', dmg: 11, stun: 30, kb: 6, stop: 14, reach: 0, labels: ['K.O. PUNCH!', 'HYPER!!', 'ULTRA!!!'], super: true, knockdown: true, launch: true },
};
const G = 0.42, SPEED = 1.6, TICK = 1000 / 60;
const INK = '#1b1026';

const ATTACKS = {
  punch: { startup: 7, active: 4, recover: 15, dmg: 6, reach: 30, y1: -68, y2: -42, stun: 14, kb: 2.2, stop: 5, labels: ['POW!', 'BAM!', 'WHAM!'], cancel: true },
  // punch chain: jab -> cross -> (if the cross connects) uppercut. Forward + punch = cross straight away
  cross: { startup: 9, active: 4, recover: 17, dmg: 7, reach: 34, y1: -70, y2: -44, stun: 16, kb: 1.4, stop: 6, labels: ['CROSS!', 'SMACK!', 'CRUNCH!'], cancel: true },
  uppercut: { startup: 10, active: 4, recover: 22, dmg: 8, reach: 34, y1: -76, y2: -30, stun: 26, kb: 4.5, stop: 9, labels: ['UPPER!', 'LIFT!', 'SKY HIGH!'], knockdown: true },
  // SUPER "barrage": charges up, rushes the opponent and, if it reaches them, traps them in a flurry of hits ending in an uppercut.
  // It can be blocked (cuts the barrage) or dodged with a dash; if it misses, the user is left exposed. It cannot be parried.
  super: { rush: true, charge: 24, startup: 24, active: 0, recover: 0, dmg: 4, reach: 0, y1: -70, y2: -20, stun: 16, kb: 0.6, stop: 6, labels: ['HYPER!', 'ULTRA!', 'K.O. PUNCH!'], super: true },
  kick: { startup: 11, active: 5, recover: 20, dmg: 10, reach: 40, y1: -46, y2: -8, stun: 20, kb: 3.6, stop: 8, labels: ['KICK!', 'CRACK!', 'SMASH!'], cancel: true },
  // sweep: low, knocks the opponent down (sends them to the floor). Down + kick.
  sweep: { startup: 6, active: 5, recover: 16, dmg: 8, reach: 42, y1: -14, y2: 2, stun: 26, kb: 2.4, stop: 7, labels: ['TRIP!', 'DOWN!', 'SWEEP!'], knockdown: true },
  // aerials: different arcs, hit downward-forward
  airpunch: { startup: 3, active: 6, recover: 6, dmg: 7, reach: 30, y1: -78, y2: -40, stun: 16, kb: 2.6, stop: 5, labels: ['AIR!', 'DIVE!', 'CRASH!'], air: true, cancel: true },
  airkick: { startup: 4, active: 7, recover: 8, dmg: 11, reach: 38, y1: -70, y2: -24, stun: 22, kb: 3.4, stop: 7, labels: ['STOMP!', 'SLAM!', 'METEOR!'], air: true },
  // grab: short range, ignores blocking and throws the opponent (knockdown)
  grab: { startup: 3, active: 3, recover: 14, dmg: 12, reach: 22, y1: -70, y2: -30, stun: 20, kb: 4.2, stop: 8, labels: ['GRAB!', 'THROW!', 'SLAM!'], grab: true, knockdown: true },
};
// dash: speed and i-frames; parry: counter window
const DASH = { speed: 5.2, dur: 10, cd: 24, iframes: 7 };
const PARRY = { window: 7, cd: 20, stun: 24 }; // frames after pressing block in which a hit is "parried"
// aggr: base aggressiveness · block: chance to defend · parry/dodge: fraction of
// those defenses that are parry or dodge (higher = more technical) · mul: reaction
// factor (high = slower/clumsier).
const DIFFS = {
  easy: { aggr: 0.32, block: 0.25, parry: 0.0, dodge: 0.05, mul: 1.7 },
  normal: { aggr: 0.52, block: 0.5, parry: 0.12, dodge: 0.12, mul: 1 },
  hard: { aggr: 0.74, block: 0.8, parry: 0.4, dodge: 0.25, mul: 0.62 },
};

// ---------- audio ----------
let actx = null, sfxOff = false;
/** Mutes sound effects (used by the lab, anim-editor.html). */
export function setSfxMuted(v) { sfxOff = !!v; }
function audio() {
  if (sfxOff) return null;
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* no audio */ } }
  if (actx && actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'square', vol = 0.06, slide = 0, delay = 0) {
  const a = audio(); if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur);
}
function noise(dur, vol = 0.08) {
  const a = audio(); if (!a) return;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = a.createBufferSource(), g = a.createGain();
  s.buffer = buf; g.gain.value = vol; s.connect(g).connect(a.destination); s.start();
}
const sfx = {
  swing: () => tone(300, 0.08, 'triangle', 0.04, -180),
  punch: () => { noise(0.08, 0.1); tone(160, 0.1, 'square', 0.07, -100); },
  kick: () => { noise(0.14, 0.14); tone(110, 0.16, 'square', 0.09, -80); },
  super: () => { [200, 300, 450, 700].forEach((f, i) => tone(f, 0.12, 'sawtooth', 0.07, 60, i * 0.05)); },
  block: () => tone(420, 0.06, 'triangle', 0.06, -60),
  parry: () => { tone(880, 0.08, 'square', 0.07, 220); tone(1320, 0.1, 'sine', 0.05, 0, 0.03); },
  fire: () => { tone(520, 0.12, 'sawtooth', 0.06, -200); noise(0.06, 0.05); },
  dash: () => tone(240, 0.07, 'triangle', 0.05, 180),
  stage: () => [520, 390, 260].forEach((f, i) => tone(f, 0.1, 'sawtooth', 0.06, -40, i * 0.07)),
  ko: () => { noise(0.4, 0.14); tone(400, 0.7, 'sawtooth', 0.09, -360); },
  bell: () => { tone(880, 0.5, 'sine', 0.07); tone(1320, 0.5, 'sine', 0.04); },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'square', 0.05, 0, i * 0.12)),
};

// ---------- utilities ----------
const overlap = (ax, ay, aw, ah, bx, by, bw, bh) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
const rnd = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;

function text(ctx, s, x, y, { size = 8, color = '#fff', align = 'center' } = {}) {
  ctx.font = `${size}px "Press Start 2P", monospace`;
  ctx.textAlign = align; ctx.textBaseline = 'top';
  ctx.fillStyle = INK;
  for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) ctx.fillText(s, Math.round(x) + ox, Math.round(y) + oy);
  ctx.fillStyle = color;
  ctx.fillText(s, Math.round(x), Math.round(y));
}

const whiteCache = new WeakMap();
function whiteOf(c) {
  let w = whiteCache.get(c);
  if (!w) {
    w = document.createElement('canvas'); w.width = c.width; w.height = c.height;
    const x = w.getContext('2d'); x.drawImage(c, 0, 0);
    x.globalCompositeOperation = 'source-in'; x.fillStyle = '#fff'; x.fillRect(0, 0, w.width, w.height);
    whiteCache.set(c, w);
  }
  return w;
}

/**
 * Draws the head (resting on the neck, at the origin) with the tilt hm.tilt.
 * HD: normal rotation. Pixel art: tilt by "shearing" rows shifted by a whole number
 * of pixels, so nothing is interpolated and no broken pixels appear (rotating pixel art with
 * nearest neighbor gives jagged edges).
 */
let tiltCv = null;
/** Reusable work canvas for the tilted head (resized only when needed). */
function tiltScratch(w, h) { if (!tiltCv) tiltCv = document.createElement('canvas'); if (tiltCv.width !== w || tiltCv.height !== h) { tiltCv.width = w; tiltCv.height = h; } return tiltCv; }
function drawHead(ctx, face, HEAD, yOff, hm, soft) {
  const top = -HEAD + yOff;
  if (hm.rot) { // head lying down (KO/knockdown): exact 90° turn, no pixels lost
    ctx.save(); ctx.translate(Math.round(hm.dx), Math.round(hm.dy)); ctx.rotate(hm.rot); ctx.scale(0.9, 0.9);
    ctx.drawImage(face, Math.round(-HEAD / 2), Math.round(top), HEAD, HEAD);
    ctx.restore();
    return;
  }
  if (soft) {
    ctx.save(); ctx.translate(hm.dx, hm.dy); ctx.rotate(hm.tilt);
    ctx.drawImage(face, -HEAD / 2, top, HEAD, HEAD);
    ctx.restore();
    return;
  }
  const x0 = Math.round(-HEAD / 2 + hm.dx), y0 = Math.round(top + hm.dy);
  if (Math.abs(hm.tilt) < 0.02) { ctx.drawImage(face, x0, y0, HEAD, HEAD); return; }
  // Tilted head: sheared row by row on a separate canvas and pasted in one go. Drawing the 1 px strips
  // directly under the fractional breathing scale left them at half a pixel and the face turned
  // intermittently semi-transparent (the background showed through).
  const pad = Math.ceil(Math.abs(hm.tilt) * HEAD * 0.95 * 0.85) + 2, sw = HEAD + pad * 2;
  const sc = tiltScratch(sw, HEAD), sx = sc.getContext('2d');
  sx.clearRect(0, 0, sw, HEAD); sx.imageSmoothingEnabled = false;
  for (let r = 0; r < HEAD; r++) { // row r: shifted more the farther from the neck (pivot = chin)
    const shift = Math.round(hm.tilt * (HEAD * 0.95 - r) * 0.85);
    sx.drawImage(face, 0, r, face.width, 1, pad + shift, r, HEAD, 1);
  }
  ctx.drawImage(sc, x0 - pad, y0);
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + amt)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// ---------- background ----------
function makeBackground() {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  let seed = 42; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bands = ['#1a1033', '#2a1450', '#44206a', '#6a2a78', '#9a3a78', '#c85878', '#e8806c'];
  bands.forEach((col, i) => { x.fillStyle = col; x.fillRect(0, (i * HORIZON) / bands.length, W, HORIZON / bands.length + 1); });
  x.fillStyle = '#fff2c4'; x.beginPath(); x.arc(290, 110, 26, 0, 7); x.fill();
  x.fillStyle = '#ffd98a'; x.beginPath(); x.arc(290, 110, 20, 0, 7); x.fill();
  for (let i = 0; i < 40; i++) { x.fillStyle = '#ffffff'; x.globalAlpha = r() * 0.8; x.fillRect(Math.floor(r() * W), Math.floor(r() * 70), 1, 1); }
  x.globalAlpha = 1;
  for (const [col, hMin, hMax] of [['#2b1848', 60, 110], ['#1a0f30', 40, 90]]) {
    let bx = -10;
    while (bx < W) {
      const bw = 24 + Math.floor(r() * 28), bh = hMin + Math.floor(r() * (hMax - hMin));
      x.fillStyle = col; x.fillRect(bx, HORIZON - bh, bw, bh);
      if (col === '#1a0f30') {
        for (let wy = HORIZON - bh + 6; wy < HORIZON - 8; wy += 9) for (let wx = bx + 4; wx < bx + bw - 4; wx += 7) {
          if (r() < 0.45) { x.fillStyle = r() < 0.5 ? '#ffd98a' : '#ff8fb0'; x.fillRect(wx, wy, 3, 4); }
        }
      }
      bx += bw + 2;
    }
  }
  drawFloor(x);
  return c;
}

/**
 * Perspective floor: starts at HORIZON (junction with the background) and goes down to the edge of the
 * screen; fighters stand on GROUND, inside the floor, so they don't float at the edge.
 * Lines converge to a vanishing point and rows widen downward; each type
 * has its own material (asphalt, planks, concrete with puddles, ring canvas).
 */
const FLOORS = {
  city:    { top: '#3a2a52', bot: '#1c1228', line: '#2a1c3c', edge: '#8a6ab0', cols: 9, rows: 5, kind: 'slab' },
  dojo:    { top: '#7a4a2a', bot: '#3e2216', line: '#2e1a10', edge: '#d8a060', cols: 14, rows: 0, kind: 'plank' },
  rooftop: { top: '#34465e', bot: '#141e30', line: '#1e2c42', edge: '#7aa0c8', cols: 7, rows: 4, kind: 'slab', puddles: true },
  ring:    { top: '#3b4a82', bot: '#1c2448', line: '#2c386a', edge: '#e0e0e8', cols: 0, rows: 0, kind: 'mat' },
  alley:   { top: '#2a1a44', bot: '#120a24', line: '#3a2460', edge: '#ff6ac8', cols: 8, rows: 4, kind: 'slab' },
  gym:     { top: '#4a3a40', bot: '#1e1618', line: '#2e2226', edge: '#d8844a', cols: 10, rows: 4, kind: 'slab' },
  photo:   { top: '#3a2a4a', bot: '#1c1228', line: '#2a1c3c', edge: '#8a6ab0', cols: 9, rows: 5, kind: 'slab' },
};
export function drawFloor(x, kind = 'city') {
  const F = typeof kind === 'object' ? kind : FLOORS[kind] || FLOORS.city, hz = HORIZON, h = H - hz, vx = W / 2;
  const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const A = hex(F.top), B = hex(F.bot);
  for (let y = hz; y < H; y++) { // gradient in 3 px bands (pixel art, no smooth gradient)
    const k = Math.min(1, Math.floor((y - hz) / 3) * 3 / h);
    x.fillStyle = `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k))})`; x.fillRect(0, y, W, 1);
  }
  x.fillStyle = F.line;
  // lines converging to the vanishing point (above the horizon)
  const fuga = 70, cols = F.cols;
  for (let i = -cols * 2; i <= cols * 2; i++) {
    if (!cols) break;
    const x0 = vx + i * (W / cols) * 0.55; // position on the horizon
    for (let y = hz; y < H; y++) { const t = (y - hz + fuga) / fuga; const px = Math.round(vx + (x0 - vx) * t); if (px >= 0 && px < W) x.fillRect(px, y, 1, 1); }
  }
  // rows: spacing increasing downward
  for (let k = 1; k <= F.rows; k++) { const y = hz + Math.round(h * Math.pow(k / (F.rows + 0.6), 1.7)); x.fillRect(0, y, W, 1); }
  if (F.kind === 'mat') { // canvas: ring edge strip and rope shadow
    x.fillStyle = '#2a3260'; x.fillRect(0, hz, W, 5);
    x.fillStyle = '#e8e4d8'; x.fillRect(0, hz + h - 12, W, 1); x.fillStyle = '#c83a4a'; x.fillRect(0, hz + h - 11, W, 1);
    for (let i = 0; i < W; i += 6) { x.fillStyle = '#34408a'; x.fillRect(i, hz + 8 + (i * 7) % 11, 3, 1); }
  }
  if (F.puddles) { // puddles reflecting the sky
    for (const [px, py, pw] of [[60, 18, 44], [210, 30, 60], [330, 14, 34]]) {
      x.fillStyle = '#4a6c94'; x.fillRect(px, hz + py, pw, 3); x.fillStyle = '#7aa4cc'; x.fillRect(px + 4, hz + py + 1, pw - 12, 1);
    }
  }
  x.fillStyle = F.edge; x.fillRect(0, hz, W, 1);              // edge where the floor meets the background
  x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, hz + 1, W, 3); // shadow at the foot of the background
}

// ---------- fighter ----------
class Fighter {
  constructor(cfg) {
    Object.assign(this, cfg); // name, stages, skin, shirt, shorts, side, input, bodyKey
    this.bodyKey = this.bodyKey || 'boxer';
    this.stats = bodyStats(this.bodyKey); // { speed, dmg, defense, jump }
    this.wins = 0;
    this.prev = {};
    this.reset();
  }
  reset() {
    this.x = this.side === 0 ? 120 : W - 120;
    this.y = GROUND; this.vx = 0; this.vy = 0;
    this.dir = this.side === 0 ? 1 : -1;
    this.hp = 100; this.stun = 0; this.atk = null; this.blocking = false;
    this.meter = 0; this.tookPunch = 0; this.tookKick = 0;
    this.ko = false; this.koT = 0; this.anim = 0; this.combo = 0; this.comboT = 0; this.flash = 0; this.hurtT = 0;
    this.win = false;
    // new moves
    this.dash = 0; this.dashDir = 1; this.dashCd = 0; this.iframes = 0; // dodge
    this.parryT = 0; this.parryCd = 0; this.parryFx = 0;                // parry/counter
    this.down = false; this.knocked = 0;                                // knockdown (sweep)
    this.tapL = 0; this.tapR = 0;                                       // double-tap windows
    this.intro = false;                                                // intro pose
    this.anmName = 'idle'; this.anmFrame = 0; this.anmT = 0;           // sprite player
  }

  /** Decides which sprite animation to play based on the current state. */
  spriteAnimName() {
    if (this.ko) return 'ko';
    if (this.win && this.grounded) return 'win';
    if (this.knocked > 0) return 'knockdown';   // temporary knockdown: falls and gets back up
    if (this.stun > 0 && !this.blocking) return 'hitHigh';
    if (this.atk) {
      const t = this.atk.type;
      if (t === 'kick' || t === 'airkick' || t === 'sweep') return 'kick';
      if (this.atk.anim) return this.atk.anim;   // the super barrage picks the hit for each moment
      if (t === 'super' || t === 'uppercut') return 'uppercut';
      if (t === 'grab' || t === 'hook') return 'hook';
      if (t === 'airpunch' || t === 'cross') return 'cross';
      return 'jab';                         // normal ground punch -> jab (formerly cross)
    }
    if (this.blocking) return 'block';
    if (!this.grounded) return 'jump';
    if (Math.abs(this.vx) > 0.2) return 'walk';
    return 'idle';
  }

  /** Advances the v2 sprite player and returns the current frame. */
  spriteFrame(sheet) {
    const want = this.spriteAnimName();
    // counters advance once per game tick (60 Hz), not per painted frame:
    // on 120/144 Hz monitors animations ran 2x faster, and they kept going during hitstop
    const n = Math.max(0, Math.min(30, this.anim - (this.animSeen ?? this.anim))); this.animSeen = this.anim; // ticks since last time
    if (want !== this.anmName) { this.anmName = want; this.anmFrame = 0; this.anmT = 0; }
    const a = sheet[want] || sheet.idle;
    if (!a) return null;
    const list = a.frames;
    // JUMP: the frame is chosen by the PHYSICAL PHASE of the jump (not by timer),
    // so the pose matches the real height. list = [idle, crouch, takeoff, air,
    // landing]; in the air we use the 4 jump frames (indices 1..4).
    if (want === 'jump' && list.length >= 5 && !this.grounded) {
      const vy = this.vy;
      let idx;
      if (this.anmT < 3) idx = 1;              // brief anticipation/push on takeoff (crouch)
      else if (vy < -3.5) idx = 2;             // rising fast: stretched takeoff
      else if (vy < 2.5) idx = 3;              // near the peak: tucked in the air
      else idx = 4;                            // falling: preparing to land
      this.anmT += n;
      return list[Math.min(idx, list.length - 1)];
    }
    // KNOCKDOWN: syncs the frame with the time left on the floor (this.knocked
    // goes from 34 to 0): mostly lying down and GETS UP at the end (ko -> hit -> idle).
    if (want === 'knockdown' && this.knocked > 0 && list.length >= 2) {
      const KN = 34, p = 1 - this.knocked / KN;   // 0 just knocked down .. 1 about to get up
      const idx = Math.min(list.length - 1, Math.floor(p * list.length));
      return list[idx];
    }
    // HITS: the frame is synced to the attack PROGRESS (A.t/duration), not
    // to a fixed fps. This way the full sequence (guard -> extension -> recovery)
    // is ALWAYS played within the hit's duration and can be SEEN, without being cut off.
    if (this.atk && a.combat && list.length >= 3) {
      const A = this.atk, tot = Math.max(1, A.startup + A.active + A.recover);
      const p = A.pv ?? Math.min(0.999, A.t / tot);     // 0..1 hit progress (the barrage sets it by hand)
      // split: startup -> first frames (anticipation), impact -> extended frame,
      // recover -> back to idle. list = [idle, f1, f2, f3, idle].
      const idx = Math.floor(p * list.length);
      return list[Math.min(idx, list.length - 1)];
    }
    const hold = Math.max(1, Math.round(60 / (a.fps || 10))); // game frames per sprite frame
    for (let k = 0; k < n; k++) {
      if (++this.anmT >= hold) {
        this.anmT = 0;
        if (this.anmFrame < list.length - 1) this.anmFrame++;
        else if (a.loop) this.anmFrame = 0;
        // if it is not loop and not hold, it stays on the last one (the game state takes it out)
      }
    }
    // walking backward (away from the opponent): the step cycle plays in reverse
    if (want === 'walk' && this.vx * this.dir < -0.2) return list[Math.max(0, list.length - 1 - this.anmFrame)];
    return list[Math.min(this.anmFrame, list.length - 1)];
  }
  stage() {
    if (this.ko || this.hp <= 15) return 4;
    return this.hp > 80 ? 0 : this.hp > 60 ? 1 : this.hp > 40 ? 2 : 3;
  }
  /** With more kicks received the face bleeds; with more punches it bruises. */
  faceFor(st, expr = null) {
    const base = this.alt && st >= 2 && this.tookKick > this.tookPunch ? this.alt[st] : this.stages[st];
    const e = expr || this.expression();
    return this.lmN ? applyExpression(base, this.lmN, e, this.soft) : base;
  }
  /** Decides the facial expression based on the fighter's current state. */
  expression() {
    if (this.ko) return 'dazed';
    if (this.win || this.intro) return 'happy';
    if (this.stun > 0 && !this.blocking) {
      // heavy hit (kick, sweep, super) = maximum pain grimace; if already badly hurt, ends up dazed
      if (this.stage() >= 3 && this.stun < (this.stunMax || 18) * 0.4) return 'dazed';
      return (this.stunMax || 0) >= 24 ? 'ouch' : 'hurt';
    }
    if (this.atk) {
      // attack shout on kicks, super, grab and projectile; punches with gritted teeth
      const t = this.atk.type, A = this.atk;
      if (A.t > A.startup + A.active + 6) return 'angry';
      return /kick|super|grab|sweep|uppercut|hook/.test(t) ? 'shout' : 'angry';
    }
    if (this.parryFx > 0) return 'angry';
    if (this.blocking && this.grounded) return 'angry'; // same face as when hitting (the bracing one wasn't convincing)
    if (this.stage() >= 3 && !this.atk) return 'tired';
    return 'normal';
  }

  /**
   * Head movement relative to the neck: tilt in radians (+ = forward, in the
   * local space facing right), dx/dy in px. Whiplash backward when hit,
   * lunges forward when attacking, tucks in when blocking and bobs when dazed.
   */
  headMotion() {
    let tilt = 0, dx = 0, dy = 0;
    if (this.ko) { tilt = Math.sin(this.anim * 0.2) * 0.08; }
    else if (this.stun > 0 && !this.blocking) {
      const k = Math.min(1, this.stun / (this.stunMax || 18));
      tilt = -0.2 * k + Math.sin(this.anim * 1.1) * 0.03 * k; // whiplash backward + tremor
      dx = -2 * k;
      if (this.stage() >= 3) tilt += Math.sin(this.anim * 0.18) * 0.1 * (1 - k); // dazed: head bob
    } else if (this.atk) {
      const A = this.atk, tot = A.startup + A.active + A.recover, p = A.t / tot, sp = A.startup / tot;
      const thrust = A.rush ? (A.phase === 'charge' ? -0.5 : A.phase === 'end' ? 0 : 0.7 * Math.sin((A.bt || A.pt || 0) / 3)) : p < sp ? -0.5 * (p / sp) : Math.sin(Math.min(1, (p - sp) / (1 - sp)) * Math.PI); // tucks in and lunges
      tilt = 0.1 * thrust; dx = 1.5 * thrust;
    } else if (this.blocking && this.grounded) { tilt = 0.08; dy = 1.5; }
    else if (this.stage() >= 3) tilt = Math.sin(this.anim * 0.1) * 0.05; // tired wobble
    return { tilt, dx, dy };
  }
  get grounded() { return this.y >= GROUND; }
  /** A KO'd fighter or one lying down after a knockdown cannot be hit (avoids the infinite sweep lock). */
  vulnerable() { return !this.ko && this.knocked <= 0; }

  physics() {
    const wasAir = !this.grounded;
    if (!this.grounded || this.vy < 0) this.vy += G;
    this.y += this.vy;
    if (this.y >= GROUND) { this.y = GROUND; if (wasAir && this.vy > 2) this.landT = 7; this.vy = 0; } // landing: squash
    this.x = Math.max(16, Math.min(W - 16, this.x + this.vx));
  }

  /** Launches an attack by creating the state from the ATTACKS template. */
  startAtk(key, type, g) {
    this.atk = { ...ATTACKS[key], type, t: 0, hit: false };
    if (ATTACKS[key].rush) { Object.assign(this.atk, { phase: 'charge', fx: 0 }); sfx.super(); this.flash = 10; }
    else sfx.swing();
  }

  /** Super "barrage": charge -> rush -> (if it reaches) flurry of hits + uppercut -> recovery. */
  stepRush(o, g) {
    const A = this.atk, D = this.dir;
    A.t++;
    const end = (frames) => { A.phase = 'end'; A.endT = A.endMax = frames; this.vx = 0; };
    if (A.phase === 'charge') {
      this.vx = 0; A.anim = 'jab'; A.pv = 0.12; A.fx = Math.min(1, A.fx + 0.08);
      if (A.t >= A.charge) { A.phase = 'dash'; A.pt = 0; sfx.swing(); g.label('SUPER!', this.x, this.y - 112); }
    } else if (A.phase === 'dash') {
      A.pt++; this.vx = D * RUSH.speed; A.anim = 'cross'; A.pv = 0.45; A.fx = Math.min(1, A.fx + 0.08);
      if (o.vulnerable() && Math.abs(o.x - this.x) < 27 && Math.abs(o.y - this.y) < 30) {
        o.receive(this, A, g); // first hit: the opponent takes it or blocks it
        if (o.blocking && o.grounded) end(18);                      // blocked: the barrage is cut off
        else if (o.stun > 0) { A.phase = 'barrage'; A.n = 0; A.bt = 0; this.vx = 0; } // reached: traps the opponent
      }
      if (A.phase === 'dash' && A.pt >= RUSH.dashMax) end(26);     // missed or was dodged: left exposed
    } else if (A.phase === 'barrage') {
      this.vx = 0; A.fx = Math.min(1, A.fx + 0.08);
      if (o.ko) return end(10);
      o.stun = Math.max(o.stun, 6); o.vx = 0; o.blocking = false; o.x += (this.x + D * 24 - o.x) * 0.4; // the opponent can't escape
      A.bt++; A.pv = 0.3 + 0.4 * Math.min(1, A.bt / 6);
      if (A.bt >= (A.n === RUSH.hits - 1 ? RUSH.lastGap : RUSH.gap)) {
        A.bt = 0; A.n++;
        const last = A.n >= RUSH.hits;
        A.anim = last ? 'uppercut' : A.n % 2 ? 'jab' : 'cross';
        o.receive(this, last ? RUSH.last : RUSH.mid, g);
        if (last) end(28);
      }
    } else { // 'end'
      this.vx = 0; A.fx = Math.max(0, A.fx - 0.1);
      A.pv = Math.min(0.99, 0.7 + 0.29 * (1 - A.endT / A.endMax));
      if (--A.endT <= 0) this.atk = null;
    }
  }

  step(o, g) {
    const i = this.input;
    const e = {
      punch: i.punch && !this.prev.punch, kick: i.kick && !this.prev.kick,
      jump: i.jump && !this.prev.jump, special: i.special && !this.prev.special,
      block: i.block && !this.prev.block, left: i.left && !this.prev.left, right: i.right && !this.prev.right,
    };
    this.prev = { ...i };
    this.anim++;
    if (this.comboT > 0 && --this.comboT === 0) this.combo = 0;
    if (this.flash > 0) this.flash--;
    if (this.hurtT > 0) this.hurtT--;
    if (this.landT > 0) this.landT--;
    // timers for the new moves
    if (this.dashCd > 0) this.dashCd--;
    if (this.parryCd > 0) this.parryCd--;
    if (this.parryT > 0) this.parryT--;
    if (this.parryFx > 0) this.parryFx--;
    if (this.iframes > 0) this.iframes--;
    if (this.tapL > 0) this.tapL--;
    if (this.tapR > 0) this.tapR--;

    if (this.ko) { this.koT++; this.vx *= 0.93; this.physics(); return; }

    // sweep knockdown: lies down for a few frames, gets up on their own
    if (this.knocked > 0) {
      this.knocked--; this.down = true; this.vx *= 0.88; this.physics();
      if (this.knocked === 0) this.down = false;
      return;
    }

    if (this.stun > 0) { this.stun--; this.vx *= 0.86; this.physics(); return; }

    // dash in progress: fast movement with i-frames, ignores other actions
    if (this.dash > 0) {
      this.dash--; this.vx = this.dashDir * DASH.speed * (this.dash / DASH.dur + 0.3);
      this.physics();
      if (this.dash === 0) this.dashCd = DASH.cd;
      return;
    }

    this.blocking = false;
    if (!this.atk && this.grounded) this.dir = o.x >= this.x ? 1 : -1;

    if (this.atk?.rush) {
      this.stepRush(o, g);
    } else if (this.atk) {
      const A = this.atk; A.t++;
      if (this.grounded && !A.air) this.vx = 0;
      // hit by hitbox
      if (A.t > A.startup && A.t <= A.startup + A.active && !A.hit) {
        const x1 = this.x + this.dir * 6, x2 = this.x + this.dir * (6 + A.reach);
        if (o.vulnerable() && overlap(Math.min(x1, x2), this.y + A.y1, Math.abs(x2 - x1), A.y2 - A.y1, o.x - 11, o.y - 84, 22, 84)) {
          A.hit = true; o.receive(this, A, g);
        }
      }
      // CANCEL: during the active frames of a hit that connected, it is possible
      // to chain into another hit to make combos (punch->kick->super).
      // The press is stored for a few ticks (buffer): if pressed slightly before the hit connects, the chain still comes out.
      if (e.punch) this.bufP = 14; if (e.kick) this.bufK = 14;
      if (this.bufP > 0) this.bufP--; if (this.bufK > 0) this.bufK--;
      // jab -> cross also comes out when the jab misses (so a quick double tap always shows the cross); the finisher
      // uppercut and the kick follow-up still need the previous punch to land.
      if (A.cancel && (A.hit || A.type === 'punch') && A.t > A.startup && A.t <= A.startup + A.active + 8) {
        const wp = this.bufP > 0, wk = this.bufK > 0 && A.hit;
        if (e.special && this.meter >= 100 && A.hit) { this.meter = 0; this.startAtk('super', 'super', g); this.combo++; }
        else if (wp && A.type === 'punch') { this.bufP = 0; this.startAtk('cross', 'cross', g); this.combo++; }      // jab -> cross
        else if (wp && A.type === 'cross' && A.hit) { this.bufP = 0; this.startAtk('uppercut', 'uppercut', g); this.combo++; } // cross -> uppercut
        else if (wk && (A.type === 'punch' || A.type === 'cross')) { this.startAtk(this.grounded ? 'kick' : 'airkick', this.grounded ? 'kick' : 'airkick', g); this.combo++; }
      }
      if (A.t >= A.startup + A.active + A.recover) { this.atk = null; this.bufP = this.bufK = 0; }
    } else if (!this.grounded) {
      // ----- IN THE AIR -----
      const mv = (i.right ? 1 : 0) - (i.left ? 1 : 0);
      if (mv) this.vx += mv * 0.22, this.vx = Math.max(-SPEED * 1.3, Math.min(SPEED * 1.3, this.vx));
      if (e.special && this.meter >= 100) { this.meter = 0; this.startAtk('super', 'super', g); }
      else if (e.punch) this.startAtk('airpunch', 'airpunch', g);
      else if (e.kick) this.startAtk('airkick', 'airkick', g);
    } else {
      // ----- ON THE GROUND -----
      this.blocking = !!i.block;
      // PARRY: right when block is pressed a counter window opens
      if (e.block && this.parryCd === 0) { this.parryT = PARRY.window; this.parryCd = PARRY.cd; }
      // DASH by double-tapping a direction
      if (this.dashCd === 0 && !this.blocking) {
        if (e.right) { if (this.tapR > 0) { this.dash = DASH.dur; this.dashDir = 1; this.iframes = DASH.iframes; sfx.swing(); } this.tapR = 12; }
        if (e.left) { if (this.tapL > 0) { this.dash = DASH.dur; this.dashDir = -1; this.iframes = DASH.iframes; sfx.swing(); } this.tapL = 12; }
      }
      const spd = SPEED * this.stats.speed;
      const mv = this.blocking ? 0 : (i.right ? 1 : 0) - (i.left ? 1 : 0);
      this.vx = mv * spd * (mv === this.dir ? 1 : 0.75);
      if (e.jump && !this.blocking) { this.vy = -7.4 * this.stats.jump; this.vx = mv * spd; }

      if (e.special && this.meter >= 100) { this.meter = 0; this.startAtk('super', 'super', g); }
      else if (e.punch && i.block) { this.startAtk('grab', 'grab', g); }   // grab = block + punch
      else if (e.kick && i.block) { this.startAtk('sweep', 'sweep', g); }  // sweep = block + kick
      else if (e.punch && (o.x >= this.x ? i.right : i.left)) this.startAtk('cross', 'cross', g); // forward + punch = cross
      else if (e.punch) this.startAtk('punch', 'punch', g);
      else if (e.kick) this.startAtk('kick', 'kick', g);
    }
    this.physics();
  }

  receive(att, A, g) {
    const push = this.x >= att.x ? 1 : -1;
    // DODGE: during a dash's i-frames, the hit doesn't connect
    if (this.iframes > 0) { g.label('MISS', this.x, this.y - 100); return; }
    // PARRY: if the hit lands within the parry window, it is nullified and the
    // attacker is stunned (counter). Doesn't work against the super.
    if (this.parryT > 0 && this.grounded && !A.super) {
      this.parryT = 0; this.parryFx = 14; this.meter = Math.min(100, this.meter + 14);
      att.stun = PARRY.stun; att.atk = null; att.vx = -push * 1.5;
      g.burst(this.x + this.dir * 10, this.y - 56, 10, ['#9affd8', '#ffffff', '#6df0ff'], 3.2);
      g.label('PARRY!', this.x, this.y - 100); g.hitstop = 8; g.shake = Math.max(g.shake, 4);
      sfx.parry();
      return;
    }
    const before = this.stage();
    att.combo = att.comboT > 0 ? att.combo + 1 : 1;
    att.comboT = 70;
    // damage rises with the attacker's power and drops with the receiver's defense
    let dmg = A.dmg * g.dmgMul * (1 + Math.min(att.combo - 1, 4) * 0.12)
      * (att.stats?.dmg || 1) / (this.stats?.defense || 1);
    att.meter = Math.min(100, att.meter + (this.blocking ? 3 : 9));
    this.meter = Math.min(100, this.meter + (this.blocking ? 2 : dmg * 0.9));
    if (!(this.blocking && this.grounded)) { if (/^(punch|cross|hook|uppercut)$/.test(A.type)) this.tookPunch++; else this.tookKick++; }
    const hx = this.x - push * 10, hy = this.y - (A.type === 'kick' ? 40 : 62);

    if (this.blocking && this.grounded && !A.grab) { // the grab ignores blocking
      dmg *= A.super ? 0.4 : 0.15; this.stun = A.super ? 16 : 8; this.vx = push * 1.4;
      g.burst(hx, hy, 6, ['#9ad8ff', '#ffffff'], 2);
      sfx.block(); g.hitstop = 3;
    } else {
      this.blocking = false; // the grab/aerial hit breaks the guard (otherwise the block pose was visible)
      this.stun = this.stunMax = A.stun; this.vx = push * A.kb * (1 + (1 - this.hp / 100) * 0.4) / (this.stats?.defense || 1);
      if (!this.grounded) this.vy = -2;
      // sweep: knocks down (knockdown) instead of stunning standing
      if (A.knockdown && this.grounded) { this.knocked = 34; this.stun = 0; this.vx = push * (A.launch ? 3.2 : 2.2); if (A.launch) this.vy = -5.2; }
      this.hurtT = 12;
      g.onHit?.(g.f.indexOf(this), dmg);
      const sev = this.stage() >= 3 ? 2 : this.stage() >= 1 ? 1 : 0;
      // juice color depending on the hit type
      const JUICE = {
        punch: { spark: '#ffd27a', flash: '255,120,80', fl: 0.22 },
        airpunch: { spark: '#ffd27a', flash: '255,120,80', fl: 0.24 },
        kick: { spark: '#ffb347', flash: '255,160,60', fl: 0.26 },
        airkick: { spark: '#ffb347', flash: '255,160,60', fl: 0.3 },
        sweep: { spark: '#c8f07a', flash: '160,220,90', fl: 0.22 },
        grab: { spark: '#ff8ad8', flash: '220,100,200', fl: 0.26 },
        cross: { spark: '#ffd27a', flash: '255,120,80', fl: 0.26 },
        uppercut: { spark: '#fff27a', flash: '255,242,122', fl: 0.5 },
        super: { spark: '#fff27a', flash: '255,242,122', fl: 0.5 },
      };
      const j = JUICE[A.type] || JUICE.punch;
      g.burst(hx, hy, 8 + Math.round(dmg), ['#fff27a', '#ffffff', '#ffb347'], 3.4);
      if (this.stage() >= 1) g.burst(hx, hy, 4 + this.stage() * 3, ['#d63440', '#8c142c'], 3);
      g.hitspark(hx, hy, j.spark, 1 + dmg / 14);               // impact star
      g.screenFlash(j.flash, j.fl);                            // color flash
      g.label(A.labels[Math.min(sev + (att.combo > 2 ? 1 : 0), 2)], hx, hy - 18);
      if (att.combo >= 2) g.label(`${att.combo} HITS`, this.x, this.y - 118); // combo counter
      g.hitstop = A.stop; g.shakeDir(/kick|sweep|grab|super|uppercut|hook/.test(A.type) || A.super ? 5 : 3, push); // directional shake
      (/punch|cross|hook|uppercut|air|grab/.test(A.type) ? sfx.punch : sfx.kick)();
    }
    this.hp = Math.max(0, this.hp - dmg);
    if (this.hp <= 0) {
      this.ko = true; this.koT = 0; this.vy = -4.5; this.vx = push * 3.4;
      g.shake = 8; g.flash = 1; sfx.ko();
      g.burst(hx, hy, 24, ['#fff27a', '#d63440', '#ffffff'], 5);
    } else if (this.stage() > before) {
      this.flash = 14; g.flash = 0.5; g.shake = Math.max(g.shake, 6); sfx.stage();
      g.label(['', 'OUCH!', 'AUCH!!', 'NOOO!!!'][Math.min(3, this.stage())] || '', this.x, this.y - 110);
      g.burst(this.x, this.y - 70, 14, ['#d63440', '#8c142c', '#ffffff'], 4);
    }
  }

  /** Draws the frame (v2 system) with STABLE SCALE + face anchored to the neck. */
  drawSheet(ctx, d, st) {
    const sheet = getBodySprites(spriteSetOf(this.charKey));
    const f = this.spriteFrame(sheet);
    if (!f) return;
    const TARGET_H = 108;                       // height of the standing BODY in the world (idle)
    const refH = sheet._refH || f.h;            // idle height (reference)
    // base idle scale, corrected by the ANATOMICAL size of each frame (f.scale,
    // normalized to the idle's shoulder width). This way the character is the same size in all
    // frames and the jump does NOT get tiny even if its bbox is shorter.
    const base = TARGET_H / refH;
    const s = base * (f.scale || 1);            // consistent size per frame
    const dw = f.w * s, dh = f.h * s;
    ctx.imageSmoothingEnabled = false;

    // ---- JUICE in code: body impulse on hits ----
    // Hits now have REAL FRAMES (the arm/leg already extends in the
    // sprite), so the juice is subtle: a small forward push of the body
    // on impact and a slight anticipation. No strong stretch that distorts the
    // actual drawing.
    let lungeX = 0, stretchX = 1, stretchY = 1, breatheY = 0;
    // Idle BREATHING: slight sinusoidal bob/squash when standing still in guard.
    const idleish = !this.atk && this.grounded && Math.abs(this.vx) < 0.2 && !this.ko && !this.win && this.stun <= 0;
    if (idleish) {
      const br = Math.sin((this.anim || 0) * 0.09);
      stretchY = 1 + 0.012 * br;                 // chest rises/falls slightly
      stretchX = 1 - 0.008 * br;
      breatheY = -0.8 * (br * 0.5 + 0.5);         // very slight upward bob
    }
    // landing: the body squashes for an instant (weight)
    if (this.landT > 0) { const k = this.landT / 7; stretchY = 1 - 0.1 * k; stretchX = 1 + 0.07 * k; }
    // hit: the body leans back (tilts from the feet) and recovers
    let lean = 0;
    if (this.stun > 0 && !this.blocking && !this.ko && this.knocked <= 0) {
      const k = Math.min(1, this.stun / (this.stunMax || 18));
      lean = -d * 0.16 * Math.sin(Math.min(1, k * 1.2) * Math.PI * 0.5 + 0.3) * k;
      lungeX -= 1.5 * k;
    }
    const A = this.atk;
    if (A && this.grounded) {
      const tot = A.startup + A.active + A.recover;
      const p = A.pv ?? Math.min(1, A.t / Math.max(1, tot));  // 0..1 hit progress
      const sp = A.startup / Math.max(1, tot);                // end of startup (0..1)
      const reach = A.rush ? 0 : /kick|sweep/.test(A.type) ? 5 : 3.5;       // subtle push (real frames)
      if (p < sp) {                                           // ANTICIPATION: pulls back slightly
        const k = p / Math.max(0.001, sp);
        lungeX = -1.3 * k;
      } else {                                               // LUNGE + recovery
        const k = (p - sp) / Math.max(0.001, 1 - sp);          // 0 at impact .. 1 at the end
        const punch = Math.sin(Math.min(1, k * 1.3) * Math.PI);// impulse peak on hitting
        lungeX = reach * punch;
        stretchX = 1 + 0.04 * punch; stretchY = 1 - 0.03 * punch; // goes along with it, without distorting
      }
    }

    // neck in world coords (origin = feet at 0,0). The frame rests on its feet.
    const neckWX = (f.neckX - f.w / 2) * s;
    const neckWY = -dh + f.neckY * s;
    // wrapper with the JUICE: forward displacement (in direction d) and
    // squash/stretch anchored at the feet (y=0). Affects body AND face equally
    // so the head doesn't come off the neck.
    ctx.save();
    ctx.translate(Math.round(d * lungeX), Math.round(breatheY));
    if (lean) ctx.rotate(lean);
    if (stretchX !== 1 || stretchY !== 1) ctx.scale(stretchX, stretchY);

    ctx.save();
    ctx.scale(d, 1);
    const bx = Math.round(-f.w / 2 * s), by = Math.round(-dh), bw = Math.round(dw), bh = Math.round(dh);
    const bodyImg = tintBody(f.canvas, this.bodyHue, this.bodySkin);
    ctx.drawImage(bodyImg, bx, by, bw, bh);
    ctx.restore();
    if (this.flash > 0 && this.flash % 4 < 2) {
      ctx.save(); ctx.scale(d, 1); ctx.globalAlpha = 0.7;
      ctx.drawImage(whiteOf(f.canvas), bx, by, bw, bh); ctx.globalAlpha = 1; ctx.restore();
    }
    // face anchored to the neck. The head is the player's PHOTO: practically
    // CONSTANT size in the world (42% of the target height), not growing with the frame's
    // scale. So it doesn't enlarge on the jump (f.scale~1.85) or in other enlarged poses.
    const face = this.faceFor(st);
    // HEAD_PX = side of the pixel-art face sprite: drawn 1:1 (1 face px = 1 game
    // px), with no irregular rescaling. The chin (chinN) rests on the neck.
    const HEAD = this.headPx || HEAD_PX;
    ctx.save();
    const hs = f.headShift; // fine head adjustment in this frame (fractions of HEAD; dx forward)
    ctx.translate(Math.round(d * (neckWX + (hs ? hs.dx * HEAD : 0))), Math.round(neckWY + (hs ? hs.dy * HEAD : 0)));
    if (d < 0) ctx.scale(-1, 1);
    if (this.soft) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; } // unpixelated face
    // the face sprite has the chin at chinN*HEAD from the top; it sinks a bit into
    // the shoulders (the body has no neck drawn) so there is no gap
    const chinN = this.chinN || 0.95;
    const chin = Math.round(HEAD * (1 - chinN) + HEAD * 0.1);
    let drop = Math.round(HEAD * (f.faceDrop || 0)); // lowers the face in tucked poses
    // CEILING: on the jump the body rises and the face could go out the top of the
    // frame. The top edge of the face in the world is this.y + neckWY - HEAD +
    // chin + drop. If it ends up above an upper margin, we increase drop so
    // the face moves down and doesn't get cut off by the ceiling.
    const TOP_MARGIN = 6;
    const faceTopWorld = this.y + neckWY - HEAD + chin + drop;
    if (faceTopWorld < TOP_MARGIN) drop += (TOP_MARGIN - faceTopWorld);
    const hm = this.headMotion();
    // lying down: the head falls backward and rests on the floor next to the neck (not standing over the body)
    const lyingSprite = (this.anmName === 'ko' && this.anmFrame >= 2) || (this.anmName === 'knockdown' && (this.anmFrame === 1 || this.anmFrame === 2));
    if (lyingSprite && this.grounded) {
      const hp = f.headPose; // the sprite can request its own rotation/position for the lying head (fractions of HEAD)
      hm.rot = hp ? hp.rot : -0.32;            // almost straight, only tilted backward, above the neck
      hm.dx = hp ? Math.round(HEAD * hp.dx) : -Math.round(HEAD * 0.1);
      hm.dy = hp ? Math.round(HEAD * hp.dy) : -Math.round(HEAD * 0.15);  // higher: over the neck/shoulder, not over the torso
    }
    drawHead(ctx, face, HEAD, chin + drop, hm, this.soft);
    if (this.flash > 0 && this.flash % 4 < 2) { ctx.globalAlpha = 0.85; drawHead(ctx, whiteOf(face), HEAD, chin + drop, hm, this.soft); ctx.globalAlpha = 1; }
    ctx.restore();

    // UPPERCUT / HOOK: the fist rises to face height. To keep it IN FRONT
    // (covering the face), we redraw the TOP STRIP of the sprite (where the glove is)
    // over the already painted face. Narrow strip (~28%): covers the high glove, the
    // rest of the face stays visible. (hook uses the uppercut animation.)
    const frontBand = (this.anmName === 'uppercut' || this.anmName === 'hook') ? 0.28 : (f.front || 0); // f.front: frames that request arms in front (block, victory)
    if (frontBand) {
      const bandSrc = Math.round(f.h * frontBand);
      ctx.save(); ctx.scale(d, 1);
      ctx.drawImage(tintBody(f.canvas, this.bodyHue, this.bodySkin), 0, 0, f.w, bandSrc, bx, by, bw, Math.round(bandSrc * s));
      ctx.restore();
    }

    ctx.restore();
  }

  // --- drawing ---
  draw(ctx) {
    const d = this.dir, st = this.stage();
    const lying = this.ko && this.grounded && this.koT > 8;
    // The v2 boxer (PRO sprite) already has its own fallen KO drawing, so it is NOT
    // rotated (rotating it would lay it down twice and misplace the face). Rotation is only
    // for the old pixel body, which is drawn standing and must be laid down.
    const spriteV2 = !!spriteSetOf(this.charKey) && bodySpritesReady(spriteSetOf(this.charKey));
    ctx.save();
    ctx.translate(Math.round(this.x), Math.round(this.y));
    if (!spriteV2) {
      if (lying) { ctx.translate(0, -16); ctx.rotate(-d * Math.PI / 2); }
      else if (this.ko) ctx.rotate(-d * (Math.PI / 4) * Math.min(1, this.koT / 18));
    }

    // ---- PRE-DRAWN SPRITE (Option B): boxer via spritesheet ----
    if (spriteSetOf(this.charKey) && bodySpritesReady(spriteSetOf(this.charKey))) {
      this.drawSheet(ctx, d, st);
      ctx.restore();
      // dizzy stars (reuses the logic below by exiting early)
      if ((this.stun > 4 && st >= 3) || (this.ko && !lying)) {
        const tt = this.anim * 0.18;
        for (let k = 0; k < 3; k++) { const a = tt + (k * Math.PI * 2) / 3; ctx.fillStyle = '#fff27a'; ctx.fillRect(Math.round(this.x + Math.cos(a) * 16), Math.round(this.y - 96 + Math.sin(a) * 4), 3, 3); }
      }
      return;
    }

    // ---- skeleton + body ----
    const rig = computeRig(this);
    const char = CHARACTERS[this.charKey];
    if (char && char.renderer === 'pixel') {
      // real pixel art: rasterize into a buffer and blit with nearest.
      const b = char.draw(rig, d, { skin: this.skin, shirt: this.shirt, shorts: this.shorts }, st);
      ctx.imageSmoothingEnabled = false;
      ctx.save();
      ctx.scale(d, 1); // faces right; d flips
      ctx.drawImage(b, -PIXEL.ORIGIN_X, -PIXEL.ORIGIN_Y);
      ctx.restore();
    } else {
      drawBody(ctx, rig, { skin: this.skin, shirt: this.shirt, shorts: this.shorts }, d, this.outfitKey || 'boxing', st);
    }

    // ================= HEAD (large photo, anchored to the neck, mirrored on the left) =================
    ctx.imageSmoothingEnabled = !!this.soft;
    const face = this.faceFor(st);
    const HEAD = rig.headSize * (this.headPx || HEAD_PX) / HEAD_PX, chinGap = Math.round(HEAD * (1 - (this.chinN || 0.95))); // chin on head.y
    // head position in "facing right" space, flips with d
    const hcx = d * rig.head.x, hcy = rig.head.y;
    ctx.save();
    ctx.translate(hcx, hcy);
    if (d < 0) ctx.scale(-1, 1);              // face mirror
    if (rig.headTilt) ctx.rotate(rig.headTilt);
    ctx.drawImage(face, -HEAD / 2, -HEAD + chinGap, HEAD, HEAD); // the chin rests on head.y
    if (this.flash > 0 && this.flash % 4 < 2) {
      ctx.globalAlpha = 0.85;
      ctx.drawImage(whiteOf(face), -HEAD / 2, -HEAD + chinGap, HEAD, HEAD);
      ctx.globalAlpha = 1;
    }
    // suit head accessory (astronaut helmet, military beret)
    drawHeadGear(ctx, this.outfitKey || 'boxing', HEAD, st, { skin: this.skin, shirt: this.shirt, shorts: this.shorts });
    ctx.restore();
    ctx.restore();

    // dizzy stars
    if ((this.stun > 4 && st >= 3) || (this.ko && !lying)) {
      const t = this.anim * 0.18;
      for (let k = 0; k < 3; k++) {
        const a = t + (k * Math.PI * 2) / 3;
        ctx.fillStyle = '#fff27a';
        ctx.fillRect(Math.round(this.x + Math.cos(a) * 16), Math.round(this.y - 96 + Math.sin(a) * 4), 3, 3);
      }
    }
  }
}

// ---------- AI ----------
// The AI reads the distance (zones), the opponent's state (attacking, in recovery, in
// the air) and its own health to decide. It punishes whiffs, does short combos,
// defends with parry/dash and raises aggressiveness when losing.
function ai(f, o, g) {
  const a = f.ai, i = f.input;
  const clear = () => Object.assign(i, { left: 0, right: 0, jump: 0, block: 0, punch: 0, kick: 0, special: 0 });
  clear();
  if (f.ko || g.phase !== 'fight') return;
  // if busy (attacking / stunned / knocked down / dashing), it doesn't decide
  if (f.atk || f.stun > 0 || f.knocked > 0 || f.dash > 0) {
    // chain the 2nd hit of the combo only within the cancel window
    const A = f.atk;
    if (A?.cancel && A.hit && A.t > A.startup && A.t <= A.startup + A.active + 3 && (a.queue?.[0] === 'kick' || a.queue?.[0] === 'punch')) { i[a.queue.shift()] = 1; }
    else { a.combo = 0; a.queue = []; a.dashTap = 0; }
    return;
  }
  // double tap for dash: press, release, press (the engine only counts rising edges)
  if (a.dashTap > 0) {
    if (a.dashTap % 2 === 0) { if (a.wantDash > 0) i.right = 1; else i.left = 1; }
    a.dashTap--;
    return;
  }

  const dist = Math.abs(o.x - f.x), dir = Math.sign(o.x - f.x) || f.dir;
  const step = (d) => { if (d > 0) i.right = 1; else i.left = 1; };
  const cfg = a.cfg;
  // dynamic aggressiveness: more aggressive when its own health is low
  const hpAggr = Math.min(1, cfg.aggr + (1 - f.hp / 100) * 0.3);
  // reaction: high cfg.mul (easy) => reacts slower
  const react = () => Math.random() < 1 / cfg.mul;

  // --- reading the opponent ---
  const oAtk = o.atk;                                  // the opponent is attacking
  const oStartup = oAtk && oAtk.t <= oAtk.startup;     // hit in startup (I can block/dodge)
  const oRecover = oAtk && oAtk.t > oAtk.startup + oAtk.active; // whiff/recovery: punish
  const oAir = !o.grounded;                            // opponent in the air -> anti-air
  const inPunch = dist < 40, inKick = dist < 52, inGrab = dist < 26;

  // decision timer: avoids changing its mind every frame
  if (a.t > 0) a.t--;

  // 1) REACTIVE DEFENSE against an incoming hit that is going to connect
  if (oAtk && oStartup && dist < 60 && !oAir) {
    const r = Math.random();
    // parry (advanced) on hard, normal block, or dodge with dash
    if (r < cfg.parry) { i.block = 1; return; }                        // parry/block attempt
    if (r < cfg.parry + cfg.dodge && f.dashCd === 0) {                 // backward dodge
      a.wantDash = -dir; a.dashTap = 4; return;
    }
    if (r < cfg.block) { i.block = 1; return; }
  }

  // 2) ANTI-AIR: if the opponent jumps at me, block or hit upward
  if (oAir && dist < 56) {
    if (react()) { if (Math.random() < 0.5) i.block = 1; else i.punch = 1; }
    return;
  }

  // 3) PUNISH THE WHIFF: opponent in recovery and in range -> heavy hit
  if (oRecover && dist < 58 && react()) {
    if (dist < 24 && f.meter >= 50 && Math.random() < 0.4) { i.block = 1; i.punch = 1; } // grab
    else if (inPunch) i.punch = 1;
    else { step(dir); } // move in to finish
    a.combo = 1;
    return;
  }

  // 4) SUPER when there is meter and the distance is good
  if (f.meter >= 100 && dist < 66 && Math.random() < 0.05 * cfg.mul) { i.special = 1; return; }

  // 5) SPACING AND OFFENSE by zones
  if (dist > 64) {
    // far: approach, sometimes dash to close the gap
    if (f.dashCd === 0 && Math.random() < 0.03) { a.wantDash = dir; a.dashTap = 4; return; }
    step(dir);
    if (Math.random() < 0.01) i.jump = 1;                                        // occasional aerial approach
    return;
  }

  // in range: decide the attack based on zone and aggressiveness
  if (a.t <= 0) {
    a.t = Math.round(rnd(6, 16) * cfg.mul);
    const r = Math.random();
    if (r < hpAggr) {
      // combo: alternates punch/kick; sometimes sweep or grab
      if (inGrab && Math.random() < 0.18) { a.queue = ['grabP', 'grabK']; }       // grab
      else if (inPunch && Math.random() < 0.3) { a.queue = ['punch', 'punch', 'punch']; } // jab -> cross -> uppercut chain
      else if (inPunch && Math.random() < 0.4) { a.queue = ['punch', 'kick']; }   // punch->kick combo
      else if (inPunch && Math.random() < 0.3) { a.queue = ['crossF']; }          // cross (forward + punch)
      else if (inKick) { a.queue = Math.random() < 0.3 ? ['sweepB', 'sweepK'] : ['kick']; } // kick or sweep
      else { step(dir); }
    } else if (r < hpAggr + 0.18) {
      i.block = 1;                                                               // keep guard up
    } else {
      step(-dir);                                                                // reposition (back off)
    }
  }

  // run the action queue (combos / combined inputs) one step per frame
  if (a.queue && a.queue.length) {
    const act = a.queue.shift();
    if (act === 'punch') i.punch = 1;
    else if (act === 'kick') i.kick = 1;
    else if (act === 'crossF') { i.punch = 1; if (dir > 0) i.right = 1; else i.left = 1; }
    else if (act === 'grabP') { i.block = 1; i.punch = 1; }
    else if (act === 'grabK' || act === 'sweepK') { i.block = 1; i.kick = 1; }
    else if (act === 'sweepB') i.block = 1;
  }
}

// ---------- game ----------
export class Game {
  constructor(canvas, { p1, p2, stage = null, stageKey = 'random', mode = 'cpu', diff = 'normal', onOver, onHit, lab = false }) {
    this.lab = lab; // lab: no keyboard, no recording, no music and no loop of its own (advanced by hand with update()/render())
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = mode; this.onOver = onOver; this.onHit = onHit;
    const mkInput = () => ({ left: 0, right: 0, jump: 0, block: 0, punch: 0, kick: 0, special: 0 });
    this.f = [
      new Fighter({ name: p1.name || 'P1', stages: p1.stages, alt: p1.alt, skin: p1.skin, lmN: p1.lmN, headPx: p1.headPx, soft: p1.soft, chinN: p1.chinN, bodyHue: p1.bodyHue || 0, bodySkin: p1.bodySkin || null, bodyKey: p1.bodyKey || 'boxer', outfitKey: p1.outfitKey || 'boxing', charKey: p1.charKey || null, shirt: '#d63440', shorts: '#2a3a8c', side: 0, input: mkInput() }),
      new Fighter({ name: p2.name || (mode === 'cpu' ? 'CPU' : 'P2'), stages: p2.stages, alt: p2.alt, skin: p2.skin, lmN: p2.lmN, headPx: p2.headPx, soft: p2.soft, chinN: p2.chinN, bodyHue: p2.bodyHue || 0, bodySkin: p2.bodySkin || null, bodyKey: p2.bodyKey || 'boxer', outfitKey: p2.outfitKey || 'boxing', charKey: p2.charKey || null, shirt: '#3a7be0', shorts: '#2a2a2a', side: 1, input: mkInput() }),
    ];
    // unpixelated faces: the internal canvas is SC times larger so the photo isn't
    // reduced to ~40 px and enlarged into blocks; pixel art is still 1 game px = SC px
    this.SC = this.f.some((f) => f.soft) ? 3 : 1;
    canvas.width = W * this.SC; canvas.height = H * this.SC;
    if (mode === 'cpu') this.f[1].ai = { t: 30, queue: [], combo: 0, dashTap: 0, wantDash: 1, cfg: DIFFS[diff] || DIFFS.normal };
    // preload the spritesheet if any fighter uses it
    for (const set of new Set(this.f.map((ff) => spriteSetOf(ff.charKey)).filter(Boolean))) loadBodySprites(set).then(() => this.f.forEach((ff) => spriteSetOf(ff.charKey) === set && warmTint(ff.bodyHue, set, ff.bodySkin))).catch((e) => console.warn('sheet', e));
    if (stage) {
      // custom stage (user photo): no animated effects
      this.bg = stage; this.stageFx = null; this.stageName = 'Tu escenario';
    } else {
      // varied default stage, with an effects layer (rain/crowd/etc.)
      const s = makeStage(stageKey);
      this.bg = s.bg; this.stageFx = s.fx; this.stageName = s.name;
    }
    this.keyDown = (e) => this.key(e, 1);
    this.keyUp = (e) => this.key(e, 0);
    if (!lab) { addEventListener('keydown', this.keyDown); addEventListener('keyup', this.keyUp); }
    // on losing focus no keyup arrives: release everything so the fighter doesn't keep walking on its own
    this.held = {};
    this.blur = () => { this.held = {}; this.f.forEach((f) => { for (const k of Object.keys(f.input)) f.input[k] = 0; }); };
    if (!lab) addEventListener('blur', this.blur);
    if (!lab) this.startRec();
    this.running = !lab;
    this.round = 1;
    this.dmgMul = 1;
    this.newRound();
    let last = performance.now(), acc = 0;
    const loop = (now) => {
      if (!this.running) return;
      acc += Math.min(100, now - last); last = now;
      if (this.paused) acc = 0;
      while (acc >= TICK) { this.update(); acc -= TICK; }
      this.render();
      requestAnimationFrame(loop);
    };
    if (!lab) requestAnimationFrame(loop);
  }

  startRec() {
    try {
      this.rec = document.createElement('canvas'); this.rec.width = W * 2; this.rec.height = H * 2;
      this.recCtx = this.rec.getContext('2d'); this.recCtx.imageSmoothingEnabled = false;
      const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
      this.chunks = [];
      this.mr = new MediaRecorder(this.rec.captureStream(30), { mimeType: type, videoBitsPerSecond: 2500000 });
      this.mr.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
      this.mr.start(1000);
    } catch { this.mr = null; this.recCtx = null; }
  }

  /** Stops recording and returns the replay (Blob) or null if the browser can't record. */
  finishRec() {
    return new Promise((res) => {
      if (!this.mr || this.mr.state === 'inactive') return res(this.chunks?.length ? new Blob(this.chunks, { type: this.mr?.mimeType }) : null);
      this.mr.onstop = () => res(new Blob(this.chunks, { type: this.mr.mimeType }));
      this.mr.stop();
    });
  }

  destroy() {
    this.running = false;
    if (this.mr?.state === 'recording') this.mr.stop();
    removeEventListener('keydown', this.keyDown);
    removeEventListener('keyup', this.keyUp);
    removeEventListener('blur', this.blur);
    if (!this.lab) music.play('menu'); // on leaving the match the menu theme comes back
  }

  key(e, v) {
    if (document.querySelector('dialog[open]')) return; // settings open: keys belong to the dialog
    if (v && (e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) { e.preventDefault(); return this.togglePause(); }
    const m = KEYMAP[e.code];
    if (!m) return;
    e.preventDefault();
    let [p, act] = m;
    if (this.mode === 'cpu') p = 0; // in CPU mode both schemes control P1
    // the action stays active while any of its keys is pressed (WASD and arrows at once)
    const id = p + ':' + act, set = this.held[id] || (this.held[id] = new Set());
    if (v) set.add(e.code); else set.delete(e.code);
    this.f[p].input[act] = set.size ? 1 : 0;
  }

  togglePause() {
    if (this.phase === 'over') return;
    this.paused = !this.paused;
    if (this.mr?.state === 'recording' && this.paused) this.mr.pause();
    else if (this.mr?.state === 'paused' && !this.paused) this.mr.resume();
    if (this.paused) this.blur();
  }

  /** Body-to-body collision: on the ground they can't pass through each other (in the air you can jump over). */
  separate(a, b) {
    if (a.ko || b.ko || a.y < GROUND - 34 || b.y < GROUND - 34) return;
    const MIN = 20, dx = b.x - a.x, over = MIN - Math.abs(dx);
    if (over <= 0) return;
    const sgn = dx >= 0 ? 1 : -1, half = over / 2;
    a.x = Math.max(16, Math.min(W - 16, a.x - sgn * half));
    b.x = Math.max(16, Math.min(W - 16, b.x + sgn * half));
    // if one was against the wall, the other yields the remainder
    const left = MIN - Math.abs(b.x - a.x);
    if (left > 0) { if (a.x <= 16 || a.x >= W - 16) b.x += sgn * left; else a.x -= sgn * left; }
  }

  /** Remote control: idx 0|1 (in CPU mode either controls P1); act 'reset' releases everything. */
  setPad(idx, act, v) {
    const f = this.f[this.mode === 'cpu' ? 0 : idx];
    if (act === 'reset') for (const k of Object.keys(f.input)) f.input[k] = 0;
    else if (act in f.input) f.input[act] = v;
  }

  /** For touch buttons: act = left|right|jump|block|punch|kick */
  setTouch(act, v) { this.f[0].input[act] = v; }

  newRound() {
    this.f.forEach((f) => f.reset());
    this.dmgMul = 1 + 0.15 * (this.round - 1); // each round hits harder
    this.phase = 'intro'; this.phaseT = 0;
    this.timer = 60 * 60;
    this.particles = []; this.labels = []; this.sparks = [];
    this.hitstop = 0; this.shake = 0; this.shakeX = 0; this.shakeY = 0; this.flash = 0; this.flashColor = '255,255,255'; this.winner = null;
    this.musicCue = 'fight';
    if (!this.lab) { sfx.bell(); music.play('fight'); }
  }

  burst(x, y, n, colors, speed) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, s = rnd(0.5, 1) * speed;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life: rnd(18, 36), c: colors[k % colors.length], s: Math.random() < 0.3 ? 3 : 2 });
    }
  }

  /** Colored screen flash. color 'r,g,b', amt 0..1. */
  screenFlash(color, amt) { this.flash = Math.max(this.flash, amt); this.flashColor = color; }

  /** Directional shake: dirx = -1/1 depending on where the hit comes from. */
  shakeDir(mag, dirx = 0) { this.shake = Math.max(this.shake, mag); this.shakeX = dirx; }

  /** Hitspark: star-shaped flash at the impact point. */
  hitspark(x, y, color = '#fff2c4', scale = 1) {
    this.sparks = this.sparks || [];
    this.sparks.push({ x, y, color, scale, life: 10, t: 0, rot: Math.random() * Math.PI });
  }
  label(s, x, y) { if (s) this.labels.push({ s, x, y, life: 36 }); }

  update() {
    this.animClock = (this.animClock || 0) + 1; // background effects clock: per tick, not per painted frame
    if (this.hitstop > 0) { this.hitstop--; return; }
    this.phaseT++;
    const [a, b] = this.f;
    if (this.phase === 'intro') {
      // intro pose: fighters greet each other face to face
      a.intro = b.intro = true; a.anim++; b.anim++;
      a.dir = 1; b.dir = -1;
      if (this.phaseT > 110) { this.phase = 'fight'; this.phaseT = 0; a.intro = b.intro = false; }
    } else if (this.phase === 'fight') {
      if (this.f[1].ai) ai(b, a, this);
      a.step(b, this); b.step(a, this);
      this.separate(a, b);
      // tense music when someone is on the health canvas
      const low = Math.min(a.hp, b.hp) <= 25;
      if (low && this.musicCue !== 'tense') { this.musicCue = 'tense'; if (!this.lab) music.play('tense'); }
      else if (!low && this.musicCue !== 'fight') { this.musicCue = 'fight'; if (!this.lab) music.play('fight'); }
      if (--this.timer <= 0 || a.ko || b.ko) {
        this.phase = 'ko'; this.phaseT = 0;
        this.winner = a.ko && !b.ko ? b : b.ko && !a.ko ? a : a.hp === b.hp ? null : a.hp > b.hp ? a : b;
        this.byTime = !(a.ko || b.ko);
        if (this.winner) { this.winner.wins++; this.winner.win = true; }
        if (!this.lab) music.play('win');
      }
    } else if (this.phase === 'ko') {
      if (this.phaseT % 2 === 0 || this.byTime) { // slow motion after the KO
        a.step(b, this); b.step(a, this);
        Object.assign(a.input, { left: 0, right: 0, punch: 0, kick: 0, jump: 0, block: 0 });
        Object.assign(b.input, { left: 0, right: 0, punch: 0, kick: 0, jump: 0, block: 0 });
      }
      if (this.phaseT === 100 && this.winner) sfx.win();
      if (this.phaseT > 190) {
        if (this.winner && this.winner.wins >= 2) { this.phase = 'over'; this.phaseT = 0; this.onOver?.(this.winner, this.f.indexOf(this.winner)); }
        else { this.round++; this.newRound(); }
      }
    }
    for (const p of this.particles) { p.x += p.vx; p.y += p.vy; p.vy += 0.18; p.life--; }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const l of this.labels) { l.y -= 0.4; l.life--; }
    this.labels = this.labels.filter((l) => l.life > 0);
    for (const s of this.sparks) { s.t++; s.life--; }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    if (this.shake > 0) this.shake *= 0.85;
    if (this.flash > 0) this.flash -= 0.05;
  }

  hud(ctx) {
    this.f.forEach((f, idx) => {
      const left = idx === 0;
      const FP = 48, hp = f.headPx || HEAD_PX, px = left ? 6 : W - 6 - FP;
      const shk = f.hurtT > 0 ? Math.round(rnd(-2, 2)) : 0;
      ctx.fillStyle = INK; ctx.fillRect(px - 2 + shk, 4, FP + 4, FP + 4);
      if (f.soft) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; }
      const hd = Math.min(hp, FP); // the larger hair sprite is scaled down to fit its box
      ctx.drawImage(f.faceFor(f.stage()), px + shk + (FP - hd) / 2, 6 + (FP - hd), hd, hd);
      ctx.imageSmoothingEnabled = false;
      const bx = left ? 52 : 52 + 0, bw = 130;
      const x0 = left ? bx : W - bx - bw;
      ctx.fillStyle = INK; ctx.fillRect(x0 - 2, 10, bw + 4, 14);
      ctx.fillStyle = '#4a2a4a'; ctx.fillRect(x0, 12, bw, 10);
      const frac = f.hp / 100, w = Math.round(bw * frac);
      ctx.fillStyle = frac > 0.5 ? '#5ad65a' : frac > 0.25 ? '#f2d03a' : '#e0384a';
      ctx.fillRect(left ? x0 : x0 + bw - w, 12, w, 10);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(left ? x0 : x0 + bw - w, 12, w, 2);
      text(ctx, f.name, left ? x0 : x0 + bw, 28, { size: 8, align: left ? 'left' : 'right' });
      const off = Math.max(34, f.name.length * 8 + 4), mw = Math.min(70, bw - off), mx = left ? x0 + off : x0 + bw - off - mw, full = f.meter >= 100; // the meter starts after the name (long names push it)
      ctx.fillStyle = INK; ctx.fillRect(mx - 1, 29, mw + 2, 7);
      ctx.fillStyle = '#3a2a5a'; ctx.fillRect(mx, 30, mw, 5);
      ctx.fillStyle = full && Math.floor(this.phaseT / 6) % 2 ? '#ffffff' : '#ffb347'; ctx.fillRect(mx, 30, Math.round(mw * f.meter / 100), 5);
      if (full) text(ctx, tr('game.super'), left ? mx + mw + 4 : mx - 4, 29, { size: 8, color: '#fff27a', align: left ? 'left' : 'right' });
      for (let k = 0; k < 2; k++) {
        ctx.fillStyle = INK; ctx.fillRect((left ? x0 + k * 12 : x0 + bw - 10 - k * 12) - 1, 39, 12, 12);
        ctx.fillStyle = k < f.wins ? '#fff27a' : '#4a2a4a'; ctx.fillRect(left ? x0 + k * 12 : x0 + bw - 10 - k * 12, 40, 10, 10);
      }
    });
    text(ctx, String(Math.max(0, Math.ceil(this.timer / 60))).padStart(2, '0'), W / 2, 14, { size: 16, color: '#fff27a' });
  }

  /** Draws the hitsparks (4-point stars that grow and fade). */
  drawSparks(ctx) {
    for (const s of this.sparks) {
      const k = 1 - s.life / 10;              // 0..1 progress
      const r = (3 + k * 9) * s.scale;        // grows
      const alpha = 1 - k;
      ctx.save();
      ctx.translate(Math.round(s.x), Math.round(s.y));
      ctx.rotate(s.rot + k * 1.2);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.color;
      // 4-point star: two crossed diamonds
      ctx.beginPath();
      ctx.moveTo(0, -r); ctx.lineTo(r * 0.3, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.3, 0); ctx.closePath();
      ctx.moveTo(-r, 0); ctx.lineTo(0, r * 0.3); ctx.lineTo(r, 0); ctx.lineTo(0, -r * 0.3); ctx.closePath();
      ctx.fill();
      // white core
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, 7); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  render() {
    const ctx = this.ctx;
    ctx.setTransform(this.SC, 0, 0, this.SC, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const rush = this.f.find((f) => f.atk?.rush && f.atk.fx > 0)?.atk; // super in progress: the backdrop darkens and the camera zooms in
    ctx.save();
    if (rush) {
      const k = rush.fx, [a, b] = this.f, cx = (a.x + b.x) / 2, cy = GROUND - 54, z = 1 + 0.16 * k;
      ctx.translate(cx, cy); ctx.scale(z, z); ctx.translate(-cx, -cy);
    }
    if (this.shake > 0.5) {
      const sx = Math.round(rnd(-this.shake, this.shake) + (this.shakeX || 0) * this.shake * 0.6);
      const sy = Math.round(rnd(-this.shake, this.shake));
      ctx.translate(sx, sy);
    }
    ctx.drawImage(this.bg, 0, 0);
    if (this.stageFx) this.stageFx(ctx, this.animClock || 0); // animated background effects
    if (rush) { // dark backdrop with violet tint and speed lines: fighters stand out
      ctx.fillStyle = `rgba(14,4,34,${0.62 * rush.fx})`; ctx.fillRect(-W, -H, W * 3, H * 3);
      ctx.fillStyle = `rgba(255,242,122,${0.16 * rush.fx})`;
      for (let l = 0; l < 14; l++) { const y = (l * 37 + this.animClock * 9) % H, len = 40 + (l * 53) % 90; ctx.fillRect(((l * 71 + this.animClock * 23) % (W + 120)) - 60, y, len, 1); }
    }
    for (const f of this.f) { // shadows
      const k = Math.max(0.4, 1 - (GROUND - f.y) / 120), sw = Math.round(34 * k), sx = Math.round(f.x - sw / 2);
      ctx.fillStyle = 'rgba(0,0,0,0.38)'; // elliptical shadow under the feet (on the floor, not on the body)
      ctx.fillRect(sx + 3, GROUND - 3, sw - 6, 1); ctx.fillRect(sx, GROUND - 2, sw, 3); ctx.fillRect(sx + 3, GROUND + 1, sw - 6, 1);
    }
    // Draw order: the one higher in the air is drawn in front (it is jumping over); when level, the fighter who is hitting
    // goes in front and the one being hit stays behind; otherwise whoever was in front keeps it (no flicker).
    const [fa, fb] = this.f, hurt = (f) => f.stun > 0 || f.knocked > 0 || f.ko;
    if (Math.abs(fa.y - fb.y) > 1) this.front = fa.y < fb.y ? 0 : 1; // the one in the air (higher) is in front
    else if ((fa.atk && !fb.atk) || (hurt(fb) && !hurt(fa))) this.front = 0;
    else if ((fb.atk && !fa.atk) || (hurt(fa) && !hurt(fb))) this.front = 1;
    else if (this.front === undefined) this.front = 0;
    const order = this.front === 0 ? [1, 0] : [0, 1];
    order.forEach((i) => this.f[i].draw(ctx));
    for (const p of this.particles) { ctx.fillStyle = p.c; ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s); }
    this.drawSparks(ctx);
    for (const l of this.labels) text(ctx, l.s, l.x, l.y, { size: 8, color: l.life % 6 < 3 ? '#fff27a' : '#ff8a3a' });
    ctx.restore();
    this.hud(ctx);
    if (this.flash > 0) { ctx.fillStyle = `rgba(${this.flashColor},${Math.min(0.6, this.flash)})`; ctx.fillRect(0, 0, W, H); }

    if (this.phase === 'intro') {
      const t = this.phaseT;
      if (t < 70) text(ctx, tr('game.round', { n: this.round }), W / 2, 108, { size: 16, color: '#fff' });
      else if (t > 75) text(ctx, tr('game.fight'), W / 2, 108, { size: 24, color: '#ff5a5a' });
      if (this.round > 1 && t < 70) text(ctx, tr('game.dmg', { m: this.dmgMul.toFixed(2) }), W / 2, 132, { size: 8, color: '#ffb347' });
    } else if (this.phase === 'ko') {
      const t = this.phaseT;
      if (this.byTime) text(ctx, tr('game.timeUp'), W / 2, 98, { size: 16 });
      else text(ctx, 'K.O.', W / 2, 88, { size: 32, color: '#ff3a3a' });
      if (t > 70) text(ctx, this.winner ? tr('game.roundWin', { name: this.winner.name }) : tr('game.draw'), W / 2, 138, { size: 8, color: '#fff27a' });
    } else if (this.phase === 'over') {
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, 0, W, H);
      const t = this.phaseT;
      // falling confetti (deterministic by index)
      for (let k = 0; k < 40; k++) {
        const cx = (k * 97 % W), cy = ((k * 53 + t * 1.6) % (H + 20)) - 10;
        ctx.fillStyle = ['#fff27a', '#ff8ad8', '#9affd8', '#ffb347', '#9ad8ff'][k % 5];
        ctx.fillRect(Math.round(cx), Math.round(cy), 2, 4);
      }
      text(ctx, tr('game.victory'), W / 2, 62, { size: 16, color: '#ffb347' });
      text(ctx, tr('game.wins', { name: this.winner.name }), W / 2, 88, { size: 24, color: '#fff27a' });
      if (t > 40) text(ctx, tr('game.pressRematch'), W / 2, 168, { size: 8, color: t % 20 < 10 ? '#fff' : '#ffb347' });
    }
    if (this.paused) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H);
      text(ctx, tr('game.pause'), W / 2, 102, { size: 24, color: '#fff27a' });
      text(ctx, tr('game.resume'), W / 2, 140, { size: 8, color: '#fff' });
    }
    this.recCtx?.drawImage(this.canvas, 0, 0, W * 2, H * 2);
  }
}
