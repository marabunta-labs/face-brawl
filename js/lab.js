// Lab (anim-editor.html): everything visual in the game on one page, using the same code
// as a match. Tabs: live combat with the real engine, grimaces × damage, wounds, clones,
// stages, face pipeline and body animation sheet.
import { analyze, buildFighter, recolorFighter, setGrid } from './face.js';
import { Game, setSfxMuted, W, H, GROUND } from './game.js';
import { EXPRESSIONS, applyExpression } from './expr.js';
import { addAccessory, accessoriesFor } from './accessory.js';
import { loadBodySprites, getBodySprites, tintBody, shiftSkin } from './sprite_bodies.js';
// Body used to test the whole lab: "Body" selector in the sidebar (?body=female preselects it)
let BODY = new URLSearchParams(location.search).get('body') === 'female' ? 'female' : 'boxer';
import { makeStage, STAGE_KEYS, STAGES } from './stages.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
setSfxMuted(true);

// Optional sample photos: put them in test-faces/ and list their file names in test-faces/faces.json.
let TEST_FACES = [];
try { TEST_FACES = (await (await fetch('test-faces/faces.json')).json()).map((f) => 'test-faces/' + f); } catch { /* none: upload a photo */ }
const S = { an: null, A: null, B: null, grid: 40, hair: true, hue: 150, skin: '', acc: 'none', hp: 100, hurt: 'punch', stage: 'city', dirty: new Set() };
const status = (t) => { $('#status').textContent = t; };
const cache = new Map();

// ---------------------------------------------------------------- faces and fighters
async function loadFace(source) {
  status('Processing face…');
  const key = typeof source === 'string' ? source : source.name + source.size;
  if (!cache.has(key)) {
    const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
    cache.set(key, await analyze(blob));
  }
  S.an = cache.get(key);
  if (!S.an.feat) { status('No face detected in this photo (no network for the model?)'); return; }
  build();
}
const prep = (f, name) => Object.assign(f, { charKey: BODY === 'female' ? 'female-sprite' : 'boxer-sprite', bodyKey: 'boxer', outfitKey: 'boxing', name });
function build() {
  if (!S.an?.feat) return;
  setGrid(S.grid);
  const hair = S.hair ? S.an.hair : null;
  S.A = prep(buildFighter(S.an.src, S.an.feat, { hair }), 'P1');
  S.B = prep(buildFighter(S.an.src, S.an.feat, { hue: S.hue, hair }), 'CLONE');
  S.B.bodyHue = S.hue;
  S.A.bodySkin = S.skin || S.A.skin; S.B.bodySkin = shiftSkin(S.A.bodySkin, S.hue); // body skin: the chosen one or the face's
  if (S.acc !== 'none') addAccessory(S.B, S.acc);
  status(`Face ready · ${S.grid ? 'pixel art ' + S.A.headPx + ' px' : 'HD'} · ${S.hair && S.an.hair ? 'with hair' : 'no hair'}`);
  S.dirty = new Set(TABS.map((t) => t[0]));
  show(current);
}
const faceOf = (f, st) => (S.hurt === 'kick' && f.alt?.[st]) ? f.alt[st] : f.stages[st];

// ---------------------------------------------------------------- tabs
const TABS = [['live', '🎬 Live'], ['expr', '😖 Grimaces'], ['dmg', '🩹 Wounds'], ['clone', '👥 Clones'], ['stages', '🏟 Stages'], ['face', '🔬 Face'], ['body', '🦴 Body']];
let current = 'live';
for (const [id, label] of TABS) $('#tabs').append(el('button', { id: 'tb-' + id, textContent: label, onclick: () => show(id) }));
const RENDER = { live: () => newGame(), expr: renderExpr, dmg: renderDmg, clone: renderClone, stages: renderStages, face: renderFace, body: renderBody };
function show(id) {
  current = id;
  for (const [t] of TABS) { $('#tab-' + t).classList.toggle('on', t === id); $('#tb-' + t).classList.toggle('on', t === id); }
  if (S.A && S.dirty.has(id)) { S.dirty.delete(id); RENDER[id](); }
}

// ---------------------------------------------------------------- shared drawing
/** Boxer on guard with their face (same placement as in the menu/game). */
function drawIdle(ctx, f, x, y, w, h) {
  const sheet = getBodySprites(BODY), fr = sheet?.idle?.frames?.[0]; if (!fr) return;
  ctx.imageSmoothingEnabled = false;
  const headRoom = h * 0.22, s = Math.min((w - 4) / fr.w, (h - headRoom - 4) / fr.h), dw = fr.w * s, dh = fr.h * s;
  const dx = x + Math.round((w - dw) / 2), dy = y + Math.round(h - dh - 2);
  ctx.drawImage(tintBody(fr.canvas, f.bodyHue, f.bodySkin), dx, dy, dw, dh);
  const HEAD = Math.round(dh * (f.headPx || 40) / 108), nx = dx + fr.neckX * s, ny = dy + fr.neckY * s;
  const chin = Math.round(HEAD * (1 - (f.chinN || 0.95)) + HEAD * 0.1);
  ctx.imageSmoothingEnabled = !!f.soft;
  ctx.drawImage(f.stages[0], Math.round(nx - HEAD / 2), Math.round(ny - HEAD + chin), HEAD, HEAD);
}
const label = (ctx, t, x, y, c = '#ffd27a') => { ctx.fillStyle = c; ctx.font = '11px ui-monospace, monospace'; ctx.fillText(t, x, y); };
const download = (cv, name) => { const a = el('a', { href: cv.toDataURL('image/png'), download: name }); a.click(); };
const smooth = (ctx) => { ctx.imageSmoothingEnabled = !!S.A.soft; ctx.imageSmoothingQuality = 'high'; };

// ---------------------------------------------------------------- 🎬 live
const SCEN = [
  { id: 'idle', l: 'Idle', len: 120, run() {} },
  { id: 'walk', l: 'Walk', len: 120, run: (m, f, t) => { if (t === 5) m.input.right = 1; if (t === 70) m.input.right = 0; } },
  { id: 'jump', l: 'Jump', len: 100, run: (m, f, t) => { m.input.jump = t === 5 ? 1 : 0; } },
  { id: 'punch', l: 'Punch', len: 80, run: (m, f, t) => { m.input.punch = t === 10 ? 1 : 0; } },
  { id: 'kick', l: 'Kick', len: 90, run: (m, f, t) => { m.input.kick = t === 10 ? 1 : 0; } },
  { id: 'super', l: 'Super', len: 110, run: (m, f, t) => { m.meter = 100; m.input.special = t === 10 ? 1 : 0; } },
  { id: 'block', l: 'Block', len: 120, run: (m, f, t) => { m.input.block = t >= 5 && t < 90 ? 1 : 0; } },
  { id: 'rpunch', l: 'Take punch', len: 100, run: (m, f, t) => { f.input.punch = t === 10 ? 1 : 0; } },
  { id: 'rkick', l: 'Take kick', len: 110, run: (m, f, t) => { f.input.kick = t === 10 ? 1 : 0; } },
  { id: 'rsuper', l: 'Take super', len: 120, run: (m, f, t) => { f.meter = 100; f.input.special = t === 10 ? 1 : 0; } },
  { id: 'rsweep', l: 'Take sweep', len: 150, run: (m, f, t) => { f.input.block = t === 10 ? 1 : 0; f.input.kick = t === 10 ? 1 : 0; } },
  { id: 'rblock', l: 'Block a hit', len: 110, run: (m, f, t) => { m.input.block = t >= 3 ? 1 : 0; f.input.punch = t === 14 ? 1 : 0; } },
  { id: 'ko', l: 'KO', len: 340, run: (m, f, t) => { if (t === 0) m.hp = 1; f.input.punch = t === 10 ? 1 : 0; } },
  { id: 'win', l: 'Victory', len: 120, run: (m, f, t) => { if (t === 5) m.win = true; } },
  { id: 'tired', l: 'Tired (low health)', len: 120, run: (m) => { m.hp = Math.min(m.hp, 20); } },
];
let game = null, scen = SCEN[0], tick = 0, acc = 0, last = performance.now(), playing = true;
for (const s of SCEN) $('#scen').append(el('button', { id: 'sc-' + s.id, textContent: s.l, onclick: () => { scen = s; restart(); markScen(); } }));
const markScen = () => SCEN.forEach((s) => $('#sc-' + s.id).classList.toggle('on', s === scen));
for (const k of STAGE_KEYS) $('#stageSel').append(el('option', { value: k, textContent: STAGES[k].name }));
const subj = () => (+$('#subject').value === 0 ? [game.f[0], game.f[1]] : [game.f[1], game.f[0]]);

function newGame() {
  game?.destroy();
  game = new Game($('#game'), { p1: S.A, p2: S.B, stageKey: S.stage, mode: '2p', lab: true });
  restart(); markScen();
}
function restart() {
  if (!game) return;
  game.newRound(); game.phase = 'fight'; game.timer = 5900; game.hitstop = 0;
  const [m, f] = subj();
  m.x = 170; f.x = 205; m.dir = 1; f.dir = -1;
  m.hp = S.hp; m.tookPunch = S.hurt === 'punch' ? 5 : 0; m.tookKick = S.hurt === 'kick' ? 5 : 0;
  tick = 0; acc = 0;
}
function tickOnce() {
  const [m, f] = subj();
  scen.run(m, f, tick);
  game.update(); tick++;
  if (tick >= scen.len) restart();
}
function drawLive() {
  game.render();
  const cv = $('#live'), x = cv.getContext('2d'), sc = game.SC, z = +$('#zoom').value, [m, f] = subj();
  const cw = W / z, ch = H / z;
  const mid = (m.x + f.x) / 2, cx = Math.max(0, Math.min(W - cw, z === 1 ? 0 : mid - cw / 2)), cy = Math.max(0, Math.min(H - ch, z === 1 ? 0 : (m.y - 100) - ch / 2));
  x.imageSmoothingEnabled = !!S.A.soft;
  x.clearRect(0, 0, cv.width, cv.height);
  x.drawImage(game.canvas, cx * sc, cy * sc, cw * sc, ch * sc, 0, 0, cv.width, cv.height);
  $('#info').textContent = [
    `stage      ${STAGES[S.stage].name}`, `scene      ${scen.l}  (tick ${tick}/${scen.len})`, '',
    `fighter    ${m.name}`, `expression ${m.expression()}`, `stage      ${m.stage()}  (health ${Math.round(m.hp)})`,
    `animation  ${m.anmName} #${m.anmFrame}`, `stunned    ${m.stun > 0 ? m.stun : '-'}`, `attack     ${m.atk ? m.atk.type : '-'}`,
    `grounded   ${m.grounded ? 'yes' : 'no'}   KO ${m.ko ? 'yes' : 'no'}`, `body       hue ${m.bodyHue || 0}°`, `accessory  ${S.B.accessory || 'none'}`,
  ].join('\n');
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(100, now - last); last = now;
  if (current !== 'live' || !game) return;
  if (playing) { acc += dt * +$('#speed').value; while (acc >= 1000 / 60) { tickOnce(); acc -= 1000 / 60; } }
  drawLive();
}
$('#play').onclick = () => { playing = !playing; $('#play').textContent = playing ? '⏸ Pause' : '▶ Resume'; $('#play').classList.toggle('on', playing); };
$('#stepBtn').onclick = () => { playing = false; $('#play').textContent = '▶ Resume'; $('#play').classList.remove('on'); tickOnce(); };
$('#restart').onclick = restart;
$('#speed').oninput = () => { $('#speedV').textContent = (+$('#speed').value).toFixed(2) + '×'; };
$('#subject').onchange = restart;
$('#stageSel').onchange = () => { S.stage = $('#stageSel').value; S.dirty.add('live'); newGame(); };
requestAnimationFrame(loop);

// ---------------------------------------------------------------- 😖 grimaces
let exprCells = [];
function renderExpr() {
  const C = 104, G = 6, lab = 54, top = 22, n = EXPRESSIONS.length, cv = $('#exprCv');
  cv.width = lab + n * (C + G); cv.height = top + 5 * (C + G);
  const x = cv.getContext('2d'); x.fillStyle = '#0c0616'; x.fillRect(0, 0, cv.width, cv.height);
  exprCells = [];
  EXPRESSIONS.forEach((e, i) => label(x, e, lab + i * (C + G) + 4, 14));
  for (let st = 0; st < 5; st++) {
    label(x, 'stage ' + st, 2, top + st * (C + G) + C / 2, '#6df08a');
    const base = faceOf(S.A, st);
    EXPRESSIONS.forEach((e, i) => {
      const img = applyExpression(base, S.A.lmN, e, S.A.soft), X = lab + i * (C + G), Y = top + st * (C + G);
      smooth(x); x.drawImage(img, X, Y, C, C); exprCells.push({ X, Y, C, e, st, img });
    });
  }
  bigExpr(exprCells[0]);
}
function bigExpr(c) {
  const b = $('#exprBig'), x = b.getContext('2d'); x.clearRect(0, 0, b.width, b.height); x.imageSmoothingEnabled = !!S.A.soft; x.drawImage(c.img, 0, 0, b.width, b.height);
  $('#exprInfo').textContent = `expression ${c.e}\nstage      ${c.st}\nmesh       ${S.A.soft ? 'HD' : c.img.width + ' px'}\nlandmarks  ${Object.keys(S.A.lmN).length} groups`;
}
$('#exprCv').onclick = (ev) => {
  const r = ev.target.getBoundingClientRect(), mx = (ev.clientX - r.left) * ev.target.width / r.width, my = (ev.clientY - r.top) * ev.target.height / r.height;
  const c = exprCells.find((q) => mx >= q.X && mx < q.X + q.C && my >= q.Y && my < q.Y + q.C); if (c) bigExpr(c);
};
$('#dlExpr').onclick = () => download($('#exprCv'), 'grimaces.png');

// ---------------------------------------------------------------- 🩹 wounds
function renderDmg() {
  const C = 150, G = 8, cv = $('#dmgCv'); cv.width = 5 * (C + G) + 70; cv.height = 2 * (C + G) + 18;
  const x = cv.getContext('2d'); x.fillStyle = '#0c0616'; x.fillRect(0, 0, cv.width, cv.height);
  [['punches', S.A.stages], ['kicks', S.A.alt || S.A.stages]].forEach(([name, list], r) => {
    label(x, name, 2, 14 + r * (C + G) + C / 2, '#6df08a');
    for (let i = 0; i < 5; i++) { smooth(x); x.drawImage(list[i] || S.A.stages[i], 70 + i * (C + G), 14 + r * (C + G), C, C); label(x, 'stage ' + i, 74 + i * (C + G), 11); }
  });
}
$('#dlDmg').onclick = () => download($('#dmgCv'), 'wounds.png');

// ---------------------------------------------------------------- 👥 clones
const accsNow = () => ['none', ...accessoriesFor(BODY)]; // the female boxer has no mustache
function renderClone() {
  const ACCS = accsNow();
  const cw = 92, chh = 132, hues = Array.from({ length: 12 }, (_, i) => i * 30), cv = $('#cloneCv');
  cv.width = 70 + hues.length * cw; cv.height = 20 + ACCS.length * chh;
  const x = cv.getContext('2d'); x.fillStyle = '#0c0616'; x.fillRect(0, 0, cv.width, cv.height);
  hues.forEach((h, i) => label(x, h + '°', 70 + i * cw + 30, 13));
  ACCS.forEach((a, r) => label(x, a === 'none' ? 'none' : a, 2, 20 + r * chh + chh / 2, '#6df08a'));
  hues.forEach((h, i) => {
    const base = h ? recolorFighter(S.A, h) : S.A; base.bodyHue = h; base.bodySkin = h ? shiftSkin(S.A.bodySkin, h) : S.A.bodySkin;
    ACCS.forEach((a, r) => {
      const f = a === 'none' ? base : addAccessory({ ...base, stages: base.stages.slice() }, a);
      drawIdle(x, f, 70 + i * cw, 20 + r * chh, cw, chh);
    });
  });
}
$('#dlClone').onclick = () => download($('#cloneCv'), 'clones.png');

// ---------------------------------------------------------------- 🏟 stages
function renderStages() {
  const box = $('#stageGrid'); box.replaceChildren();
  for (const k of STAGE_KEYS) {
    const cv = el('canvas', { width: W, height: H }); cv.style.width = '440px';
    const g = new Game(cv, { p1: S.A, p2: S.B, stageKey: k, mode: '2p', lab: true });
    g.phase = 'fight'; g.timer = 5900; g.f[0].x = 150; g.f[1].x = 235; for (let i = 0; i < 25; i++) g.update(); g.render();
    box.append(el('div', {}, el('div', { textContent: STAGES[k].name, style: 'color:#ffd27a;margin-bottom:4px' }), cv));
  }
}

// ---------------------------------------------------------------- 🔬 face
function renderFace() {
  const box = $('#faceSteps'); box.replaceChildren();
  const step = (title, cv, note = '') => box.append(el('div', {}, el('div', { textContent: title, style: 'color:#ffd27a;margin-bottom:4px' }), cv, el('div', { className: 'meta', textContent: note })));
  const src = S.an.src, k = 360 / Math.max(src.width, src.height);
  const pts = (x, o, kx, ky, colorFn) => {
    for (const [name, v] of Object.entries(o)) {
      const list = Array.isArray(v) ? v : (v && typeof v.x === 'number' ? [v] : null); if (!list) continue;
      x.fillStyle = x.strokeStyle = colorFn(name);
      if (/oval/i.test(name)) { x.beginPath(); list.forEach((p, i) => (i ? x.lineTo(p.x * kx, p.y * ky) : x.moveTo(p.x * kx, p.y * ky))); x.closePath(); x.lineWidth = 1; x.stroke(); }
      else for (const p of list) x.fillRect(p.x * kx - 1.5, p.y * ky - 1.5, 3, 3);
    }
  };
  const c1 = el('canvas', { width: Math.round(src.width * k), height: Math.round(src.height * k) }), x1 = c1.getContext('2d');
  x1.drawImage(src, 0, 0, c1.width, c1.height); pts(x1, S.an.feat, k, k, (n) => (/oval/i.test(n) ? '#6df08a' : '#ff4d6d'));
  step('1 · Photo and detected points', c1, `${src.width}×${src.height} · status: ${S.an.status}`);
  const c2 = el('canvas', { width: c1.width, height: c1.height }), x2 = c2.getContext('2d');
  x2.drawImage(src, 0, 0, c2.width, c2.height); x2.fillStyle = 'rgba(0,0,0,.55)'; x2.fillRect(0, 0, c2.width, c2.height);
  if (S.an.hair) {
    const t = el('canvas', { width: src.width, height: src.height }), tx = t.getContext('2d'); tx.drawImage(S.an.hair, 0, 0, src.width, src.height);
    tx.globalCompositeOperation = 'source-in'; tx.fillStyle = '#ff3da6'; tx.fillRect(0, 0, t.width, t.height); x2.globalAlpha = .85; x2.drawImage(t, 0, 0, c2.width, c2.height); x2.globalAlpha = 1;
  }
  step('2 · Hair mask (segmenter)', c2, S.an.hair ? 'pink = hair' : 'no hair model');
  const hi = S.A.hi, c3 = el('canvas', { width: 320, height: 320 }), x3 = c3.getContext('2d'); x3.fillStyle = '#241833'; x3.fillRect(0, 0, 320, 320); x3.drawImage(hi, 0, 0, 320, 320);
  pts(x3, S.A.lmN, 320, 320, () => '#3df2ff'); step('3 · High-resolution crop + landmarks', c3, `${hi.width}×${hi.height}`);
  const c4 = el('canvas', { width: 320, height: 320 }), x4 = c4.getContext('2d'); x4.fillStyle = '#241833'; x4.fillRect(0, 0, 320, 320); x4.imageSmoothingEnabled = !!S.A.soft; x4.drawImage(S.A.stages[0], 0, 0, 320, 320);
  step('4 · Game face (stage 0)', c4, `${S.A.stages[0].width}px · head ${S.A.headPx}px · chin ${(S.A.chinN || 0).toFixed(2)} · skin ${S.A.skin}`);
}

// ---------------------------------------------------------------- 🦴 body (sprite sheet)
let bodyToken = 0;
function renderBody() {
  const token = ++bodyToken, grid = $('#bodyGrid'); grid.replaceChildren();
  const anims = getBodySprites(BODY); if (!anims) return;
  const refH = anims._refH || 845, IDLE = anims.idle?.frames?.[0], face = S.A.stages[0];
  let maxEffH = refH;
  for (const [n, a] of Object.entries(anims)) if (!n.startsWith('_') && a.frames) for (const f of a.frames) maxEffH = Math.max(maxEffH, f.h * (f.scale || 1));
  const LOOPS = new Set(['ko', 'win']);
  for (const [name, a] of Object.entries(anims)) {
    if (name.startsWith('_') || !Array.isArray(a.frames)) continue;
    const loopy = a.loop || LOOPS.has(name); let frames = a.frames;
    if (IDLE && name !== 'idle') { frames = a.frames.slice(); if (frames[0] !== IDLE) frames = [IDLE, ...frames]; if (!loopy && frames.at(-1) !== IDLE) frames = [...frames, IDLE]; }
    const play = el('canvas', { width: 150, height: 250 }), fps = el('input', { type: 'range', min: 1, max: 24, value: a.fps }), fl = el('span'), meta = el('div', { className: 'meta' });
    const row = el('div', { className: 'frames' });
    const mini = 54 / maxEffH;
    for (const f of frames) { const c = el('canvas', { width: 40, height: 58 }), g = c.getContext('2d'); g.imageSmoothingEnabled = false; const s = mini * (f.scale || 1); g.drawImage(f.canvas, (40 - f.w * s) / 2, 58 - f.h * s - 1, f.w * s, f.h * s); row.append(c); }
    grid.append(el('div', { className: 'anim' }, el('h2', { textContent: `${name} (${frames.length}f)${loopy ? ' · loop' : a.combat ? ' · combat' : ' · once'}` }), el('div', { className: 'stage' }, play), el('div', { className: 'ctl' }, 'FPS', fps, fl), meta, row));
    const base = (play.height - 16) / maxEffH, loopStart = loopy && name !== 'idle' && frames[0] === IDLE && frames.length > 1 ? 1 : 0;
    let fi = 0, accm = 0, lastT = performance.now(), rest = 0; const pg = play.getContext('2d');
    const stepF = () => {
      if (loopy) fi = fi + 1 >= frames.length ? loopStart : fi + 1;
      else if (a.combat) { if (rest > 0) { rest--; return; } if (fi < frames.length - 1) fi++; else { fi = 0; rest = 10; } }
      else if (fi < frames.length - 1) fi++;
    };
    const tickLoop = (now) => {
      if (token !== bodyToken) return; requestAnimationFrame(tickLoop);
      if (current !== 'body') { lastT = now; return; }
      fl.textContent = fps.value + ' fps'; accm += now - lastT; lastT = now; if (accm > 1000 / +fps.value) { accm -= 1000 / +fps.value; stepF(); }
      const f = frames[Math.min(fi, frames.length - 1)]; pg.clearRect(0, 0, 150, 250); pg.imageSmoothingEnabled = false;
      pg.strokeStyle = '#2a1c44'; pg.beginPath(); pg.moveTo(0, 243.5); pg.lineTo(150, 243.5); pg.stroke();
      const s = base * (f.scale || 1), dw = f.w * s, dh = f.h * s, dx = (150 - dw) / 2, lift = (f.jumpY || 0) * 234 * 0.3, dy = 250 - dh - 6 - lift;
      pg.drawImage(f.canvas, dx, dy, dw, dh);
      const nx = dx + f.neckX * s, ny = dy + f.neckY * s;
      if ($('#bodyFace').checked) {
        const HEAD = Math.round(refH * base * (S.A.headPx || 40) / 108), chin = Math.round(HEAD * (1 - (S.A.chinN || .95)) + HEAD * .1), drop = Math.round((f.faceDrop || 0) * HEAD);
        pg.imageSmoothingEnabled = !!S.A.soft; pg.drawImage(face, Math.round(nx - HEAD / 2), Math.max(2, Math.round(ny - HEAD + chin + drop)), HEAD, HEAD);
        if (name === 'uppercut' || name === 'hook') { pg.imageSmoothingEnabled = false; pg.drawImage(f.canvas, 0, 0, f.w, Math.round(f.h * .28), dx, dy, dw, Math.round(f.h * .28) * s); }
      } else { pg.strokeStyle = '#6df08a'; pg.beginPath(); pg.arc(nx, ny, 3, 0, 7); pg.stroke(); }
      meta.textContent = `frame ${fi}/${frames.length - 1} · ${f.w}x${f.h} · scale ${(f.scale || 1).toFixed(2)}${f.faceDrop ? ' · drop ' + f.faceDrop : ''}`;
    };
    requestAnimationFrame(tickLoop);
  }
}

// ---------------------------------------------------------------- sidebar controls
TEST_FACES.forEach((f, i) => $('#faceSel').append(el('option', { value: f, textContent: 'Test face ' + (i + 1) })));
$('#faceSel').onchange = () => loadFace($('#faceSel').value);
$('#faceFile').onchange = (e) => e.target.files[0] && loadFace(e.target.files[0]);
$('#grid').onchange = () => { S.grid = +$('#grid').value; build(); };
$('#hair').onchange = () => { S.hair = $('#hair').checked; build(); };
$('#hue').oninput = () => { S.hue = +$('#hue').value; $('#hueV').textContent = S.hue + '°'; };
$('#hue').onchange = build;
$('#skin').onchange = () => { S.skin = $('#skin').value; build(); };
$('#acc').onchange = () => { S.acc = $('#acc').value; build(); };
/** Switch body without reloading: loads its sprites, removes the mustache if it does not apply and rebuilds everything. */
async function setBody(b) {
  BODY = b; $('#body').value = b;
  await loadBodySprites(b);
  const ok = new Set(['none', ...accessoriesFor(b)]);
  for (const o of $('#acc').options) o.disabled = !ok.has(o.value);
  if (!ok.has(S.acc)) { S.acc = 'none'; $('#acc').value = 'none'; }
  build();
}
$('#body').onchange = () => setBody($('#body').value);
$('#hp').oninput = () => { S.hp = +$('#hp').value; $('#hpV').textContent = S.hp; if (game) restart(); };
$('#hurt').onchange = () => { S.hurt = $('#hurt').value; S.dirty = new Set(TABS.map((t) => t[0])); if (game) restart(); show(current); };
for (const b of document.querySelectorAll('.tab')) b.dataset.id = b.id;

await loadBodySprites(BODY);
$('#body').value = BODY;
if (TEST_FACES[0]) await loadFace(TEST_FACES[0]); else status('Upload a photo (left panel) to start');
show('live');
window.__editorReady = true;
