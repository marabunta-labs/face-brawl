import { analyze, buildFighter, recolorFighter, refit, setGrid, GRID, HEAD_PX } from './face.js';
import { Game, music } from './game.js';
import { buildStage } from './stage.js';
import { Remote } from './remote.js';
import { openFramer } from './framer.js';
import { detectVideo, warmup } from './landmarks.js';
import * as roster from './roster.js';
import { computeRig } from './rig.js';
import { drawBody } from './body.js';
import { drawHeadGear, OUTFITS, OUTFIT_KEYS } from './outfits.js';
import { loadBodySprites, bodySpritesReady, getBodySprites, tintBody, shiftSkin, spriteSetOf, normalizeBody } from './sprite_bodies.js';
import { initSettings, renderKeysHelp } from './settings.js';
import { initRosterUI, photoDataUrl } from './rosterui.js';
import { questionHead } from './mascot.js';
import { initMenu } from './menu.js';
import { addAccessory, randomAccessory, accessoriesFor } from './accessory.js';
import { t, initI18n, onLangChange } from './i18n.js';

await initI18n(); // texts in the browser language (or the saved one) before anything is drawn

warmup(); // preload the model so the first photo doesn't wait as long
Promise.all([loadBodySprites('boxer'), loadBodySprites('female')]).then(() => { // load the body sprites (PRO and female boxer) for previews and gameplay
  for (const id of ['p1', 'p2']) renderOutfitGallery(id);
}).catch(() => {});

roster.loadDemoRivals(); // sample Arcade rivals (see buildLadder)
const $ = (s, r = document) => r.querySelector(s);
const slots = {
  p1: { el: $('#slot-p1'), analysis: null, fighter: null, feat: null },
  p2: { el: $('#slot-p2'), analysis: null, fighter: null, feat: null },
};
const startBtn = $('#start');
const camDlg = $('#cam'), camVideo = $('#camVideo');
let camStream = null, camTarget = null, replayBlob = null, replayReady = null;
let game = null;
const bgSlot = { el: $('#slot-bg'), stage: null };

const MESSAGES = {
  ok: ['status.faceOk', 'ok'],
  noface: ['status.noFace', 'warn'],
  nodetector: ['status.noDetector', 'warn'],
};

// PostHog events: phTrack comes from consent-ga.js and does nothing without consent or key.
const track = (event, props) => window.phTrack && window.phTrack(event, props);

/** Shows a status line under a slot. key = i18n key (kept on the element so a language change re-translates it). */
function setStatus(slot, key, cls = '', vars = null) {
  const s = $('.status', slot.el);
  s.dataset.i18n = key;
  if (vars) s.dataset.i18nVars = JSON.stringify(vars); else delete s.dataset.i18nVars;
  s.textContent = t(key, vars);
  s.className = 'status ' + cls;
  if (key === 'status.faceOk') track('photo_ok');
  else if (cls === 'err' || cls === 'warn') track('photo_problem', { status: key });
}

function drawStrip(slot, fighter) {
  const strip = $('.strip', slot.el);
  strip.replaceChildren();
  for (const c of fighter.stages) {
    const v = document.createElement('canvas');
    v.width = v.height = c.width; // actual sprite size (32/48/64/96)
    v.getContext('2d').drawImage(c, 0, 0);
    strip.append(v);
  }
}

function showPhoto(slot, src) {
  const cv = $('canvas.photo', slot.el);
  cv.hidden = false;
  $('.hint', slot.el).hidden = true;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, 96, 96);
  const s = Math.min(src.width, src.height);
  ctx.drawImage(src, (src.width - s) / 2, (src.height - s) / 2, s, s, 0, 0, 96, 96);
}

function bodyKeyOf(id) { return document.querySelector(`#slot-${id} .bodyKey`)?.value || 'boxer'; }
function applyLook(slot, id) {
  if (!slot.fighter) return;
  const sel = bodyKeyOf(id);
  if (spriteSetOf(sel)) {
    // pre-drawn sprite bodies (PRO Boxer / Female Boxer); the rig uses 'boxer' proportions
    slot.fighter.charKey = sel;
    slot.fighter.bodyKey = 'boxer';
  } else {
    slot.fighter.charKey = null;
    slot.fighter.bodyKey = sel;
  }
  slot.fighter.outfitKey = slot.outfitKey || (id === 'p1' ? 'boxing' : 'military');
  // sprite body skin: the hand-picked one, the inherited one (clone) or the face's own
  slot.fighter.bodySkin = spriteSetOf(sel) ? (slot.tone || slot.fighter.keepSkin || slot.fighter.skin || null) : null;
}

/** Skin tones of the selector (the first, «auto», follows the photo). */
const SKIN_TONES = ['#f3d2b4', '#e2ae84', '#c58a5a', '#9a6238', '#6f4328', '#43271a'];

/** Clone of a slot with another tone: from the photo if there is one; if P1 comes from the roster, from its sprite. */
/** Hair mask to use (per the menu's «Hair» selector) or null. */
function hairFor(slot) { return $('#hair')?.value === '0' ? null : slot.analysis?.hair || null; }

let evilKind = randomAccessory(); // default accessory of the evil clone (drawn at random when P1 loads)
function cloneOf(slot, hue, kind = randomAccessory()) {
  const f = slot.feat ? buildFighter(slot.analysis.src, slot.feat, { hue, hair: hairFor(slot) }) : recolorFighter(slot.fighter, hue);
  const base = slot.tone || slot.fighter?.keepSkin || slot.fighter?.skin || null;
  f.keepSkin = f.bodySkin = base && shiftSkin(base, hue); // the clone's body takes the same shifted tone as its face
  f.bodyHue = hue; // the body also changes color (trunks and gloves) to tell the clone apart
  return addAccessory(f, kind); // plus a mustache, glasses or eye patch, so it's obvious it's a clone
}

/** No rival: evil clone of P1 (same features, shifted tone and the SAME body; the female boxer gets no mustache). */
function rebuildCloneRival() {
  const p1 = slots.p1, p2 = slots.p2;
  if (p2.feat || p2.chosen || !p1.fighter) return;
  const body = bodyKeyOf('p1');
  const sel = $('.bodyKey', p2.el); if (sel) sel.value = body;
  if (!accessoriesFor(body).includes(evilKind)) evilKind = randomAccessory(body);
  p2.fighter = cloneOf(p1, 150, evilKind);
  applyLook(p2, 'p2');
  drawStrip(p2, p2.fighter);
  renderOutfitGallery('p2');
}

function rebuild() {
  const p1 = slots.p1, p2 = slots.p2;
  if (p1.feat) {
    p1.fighter = buildFighter(p1.analysis.src, p1.feat, { hair: hairFor(p1) });
    applyLook(p1, 'p1');
    drawStrip(p1, p1.fighter);
  } else if (p1.fighter?.hi && p1.fighter.grid !== GRID) {
    // roster character: there's no photo, but it can be rebuilt at the chosen resolution
    const name = p1.fighter.name;
    p1.fighter = refit(p1.fighter); p1.fighter.name = name;
    applyLook(p1, 'p1');
    drawStrip(p1, p1.fighter);
  }
  if (p2.feat) {
    p2.fighter = buildFighter(p2.analysis.src, p2.feat, { hair: hairFor(p2) });
    applyLook(p2, 'p2');
    drawStrip(p2, p2.fighter);
  } else if (p2.chosen) { // a character picked from the list: rebuild it at the chosen resolution
    if (p2.fighter?.hi && p2.fighter.grid !== GRID) {
      const name = p2.fighter.name;
      p2.fighter = refit(p2.fighter); p2.fighter.name = name;
      applyLook(p2, 'p2');
      drawStrip(p2, p2.fighter);
    }
  } else if (p1.fighter) {
    rebuildCloneRival();
  }
  // update outfit galleries with the already-built fighter
  if (p1.fighter) renderOutfitGallery('p1');
  if (p2.fighter) renderOutfitGallery('p2');
  startBtn.disabled = !p1.fighter;
  $('#toStage').disabled = !p1.fighter;
  const saveBtn = $('#saveChar');
  if (saveBtn) saveBtn.disabled = !p1.fighter;
}

async function load(id, file) {
  const slot = slots[id];
  if (!file || !file.type.startsWith('image/')) return setStatus(slot, 'status.notImage', 'err');
  setStatus(slot, 'status.analysing');
  try {
    slot.analysis = await analyze(file);
    slot.chosen = null; slot.recId = null; // a photo replaces a character picked from the list
    if (id === 'p1') evilKind = randomAccessory(bodyKeyOf('p1'));
    slot.feat = null;
    showPhoto(slot, slot.analysis.src);
    const [msg, cls] = MESSAGES[slot.analysis.status];
    setStatus(slot, msg, cls);
    // feature editor: adjust outline/eyes/nose/mouth and crop the background
    const edited = await openFramer(slot.analysis.src, slot.analysis.feat, hairFor(slot));
    if (!edited) { // cancelled: use the detection as-is (or default features)
      slot.feat = slot.analysis.feat || null;
      if (!slot.feat) { setStatus(slot, 'status.adjust', 'warn'); return; }
    } else {
      slot.feat = edited;
    }
    rebuild();
    showFaceThumb(slot);
    $('.reframe', slot.el).hidden = false;
    if (id === 'p1' && !slots.p2.analysis) setStatus(slots.p2, 'status.cloneOf', '');
  } catch (err) {
    console.error(err);
    setStatus(slot, 'status.unreadable', 'err');
  }
}

/** Reopens the feature editor for an already-loaded photo. */
async function reframe(id) {
  const slot = slots[id];
  if (!slot.analysis) return;
  const edited = await openFramer(slot.analysis.src, slot.feat || slot.analysis.feat, hairFor(slot));
  if (!edited) return;
  slot.feat = edited;
  rebuild();
  showFaceThumb(slot);
}

/** Thumbnail: shows the built sprite (not the raw photo). */
function showFaceThumb(slot) {
  if (!slot.fighter) return;
  const cv = $('canvas.photo', slot.el);
  cv.hidden = false;
  $('.hint', slot.el).hidden = true;
  $('.drop', slot.el).style.display = 'none'; // the face already shows on the big body (click it = change photo)
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, 96, 96);
  ctx.drawImage(slot.fighter.stages[0], 0, 0, 96, 96);
}

// ---- preview of a dressed character (for the outfit gallery) ----
// Draws an idle fighter on a small canvas, with its face, body and outfit.
function renderPreview(canvas, fighter, bodyKey, outfitKey, stage = 0) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // "fake" resting fighter that computeRig understands
  const fake = {
    atk: null, grounded: true, dash: 0, down: false, knocked: 0, stun: 0,
    blocking: false, vx: 0, anim: 20, ko: false, win: false, intro: false,
    parryFx: 0, bodyKey,
    get grounded() { return true; },
  };
  const rig = computeRig(fake);
  const pal = { skin: fighter.skin, shirt: '#d63440', shorts: '#2a3a8c' };
  ctx.save();
  // center: the rig has its feet at y=0, the head above (negative y)
  ctx.translate(canvas.width / 2, canvas.height - 6);
  const sc = canvas.height / 90; ctx.scale(sc, sc);
  drawBody(ctx, rig, pal, 1, outfitKey, stage);
  // face
  const HEAD = rig.headSize;
  const face = fighter.stages ? fighter.stages[0] : null;
  ctx.save(); ctx.translate(rig.head.x, rig.head.y);
  if (face) ctx.drawImage(face, -HEAD / 2, -HEAD, HEAD, HEAD);
  drawHeadGear(ctx, outfitKey, HEAD, stage, pal);
  ctx.restore();
  ctx.restore();
}

// ---- large sprite-body preview with the face, for the menu ----
// It's alive: it breathes (as in the fight) and, on moving to «pick stage», does a fight gesture.
// The rival (P2) is drawn flipped so it faces P1.
const previews = new Map(); // canvas -> { slot, set, flip }
let previewRAF = 0, previewLast = 0;
function drawSheetPreview(canvas, fighter, set = 'boxer', { flip = false, t = 0, gesture = null } = {}) {
  const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const sheet = getBodySprites(set); if (!sheet) return;
  const idle = sheet.idle?.frames?.[0]; if (!idle) return;
  // The HEAD sticks out above the body, so we reserve space on top
  // (headRoom) when scaling, so the face isn't cut off. Anchored by the feet.
  const headRoom = canvas.height * 0.22;      // top gap for the head
  const sI = Math.min((canvas.width - 6) / idle.w, (canvas.height - headRoom - 4) / idle.h);
  // frame: the guard one, or the gesture's (jab/cross) while it lasts
  let f = idle, still = true;
  const anim = gesture && sheet[gesture.name];
  if (anim) { const i = Math.floor((performance.now() - gesture.t0) / 1000 * anim.fps); if (i >= 0 && i < anim.frames.length) { f = anim.frames[i]; still = false; } }
  const s = sI * (f.scale || 1), dw = f.w * s, dh = f.h * s;
  const br = still ? Math.sin(t * 5.4) : 0;   // breathing: same rhythm and squash as in the fight, slightly stronger
  ctx.save();
  ctx.translate(Math.round(canvas.width / 2), canvas.height - 2);
  if (flip) ctx.scale(-1, 1);
  ctx.scale(1 - 0.012 * br, 1 + 0.02 * br);
  const bx = Math.round(-dw / 2), by = Math.round(-dh);
  ctx.drawImage(tintBody(f.canvas, fighter?.bodyHue, fighter?.bodySkin), bx, by, Math.round(dw), Math.round(dh));
  // face anchored to the frame's real NECK (f.neckX/f.neckY), same criterion as the
  // game: HEAD ~42% of the visible body height, centered on the neck.
  const face = fighter?.stages ? fighter.stages[0] : questionHead(); // no photo: «?» head
  if (face) {
    const HEAD = Math.round(idle.h * sI * (fighter?.headPx || HEAD_PX) / 108); // same head/body ratio as in the game (108 px tall)
    const nx = bx + f.neckX * s, ny = by + f.neckY * s;
    const chin = Math.round(HEAD * (1 - (fighter?.chinN || 0.95)) + HEAD * 0.06 + HEAD * (f.faceDrop || 0)); // a bit higher than in the fight: there are no shoulders here covering the chin
    if (flip && !fighter?.stages) { // the «?» head isn't a face: with the body flipped it is un-mirrored so the sign reads correctly
      ctx.save(); ctx.translate(Math.round(nx), 0); ctx.scale(-1, 1);
      ctx.drawImage(face, Math.round(-HEAD / 2), Math.round(ny - HEAD + chin), HEAD, HEAD); ctx.restore();
    } else ctx.drawImage(face, Math.round(nx - HEAD / 2), Math.round(ny - HEAD + chin), HEAD, HEAD);
  }
  ctx.restore();
}
function previewLoop(ts) {
  if (ts - previewLast >= 33) { // ~30 fps is enough for breathing
    previewLast = ts;
    for (const [cv, p] of previews) {
      if (!cv.isConnected) { previews.delete(cv); continue; }
      drawSheetPreview(cv, p.slot.fighter, p.set, { flip: p.flip, t: ts / 1000 + (p.flip ? 1.3 : 0), gesture: p.slot.gesture });
    }
  }
  previewRAF = previews.size ? requestAnimationFrame(previewLoop) : 0;
}
/** Fight gesture of both fighters (jab and cross) when moving to pick a stage. Returns how long to wait. */
function fightGesture() {
  const t0 = performance.now();
  slots.p1.gesture = { name: 'jab', t0 }; slots.p2.gesture = { name: 'cross', t0: t0 + 120 };
  setTimeout(() => { slots.p1.gesture = slots.p2.gesture = null; }, 900);
  return 650;
}

const SHEET_BODIES = [['boxer-sprite', 'boxer', '♂', 'm'], ['female-sprite', 'female', '♀', 'f']]; // gender instead of names
function renderOutfitGallery(id) {
  const slot = slots[id];
  if (id === 'p2') $('.clonebtn', slot.el).hidden = !slots.p1.fighter || (!slot.feat && !slot.chosen); // «back to evil clone» only when P2 is something else
  const gal = $('.outfit-gallery', slot.el);
  if (!gal) return;
  gal.replaceChildren();
  // Sprite bodies (PRO Boxer, Female Boxer): no outfits -> ONE big body with your face and arrows to switch
  if (spriteSetOf(bodyKeyOf(id))) {
    const cur = Math.max(0, SHEET_BODIES.findIndex((b) => b[0] === bodyKeyOf(id)));
    const [, set, name, gen] = SHEET_BODIES[cur];
    const clon = id === 'p2' && !slot.feat && !slot.chosen && !!slots.p1.fighter; // the evil clone copies P1's body: no arrows
    const go = (dir) => {
      const sel = $('.bodyKey', slot.el); if (sel) sel.value = SHEET_BODIES[(cur + dir + SHEET_BODIES.length) % SHEET_BODIES.length][0];
      if (slot.fighter) applyLook(slot, id);
      if (id === 'p1') rebuildCloneRival(); // the clone follows P1 (and loses the mustache if it's the female boxer)
      renderOutfitGallery(id);
    };
    const arrow = (txt, dir) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'arrow'; b.textContent = txt; b.setAttribute('aria-label', t(dir < 0 ? 'body.prev' : 'body.next')); b.hidden = clon; b.addEventListener('click', () => go(dir)); return b; };
    const stage = document.createElement('div'); stage.className = 'stage'; stage.title = t('body.changePhoto');
    const cv = document.createElement('canvas'); cv.width = 240; cv.height = 340;
    if (bodySpritesReady(set)) drawSheetPreview(cv, slot.fighter, set, { flip: id === 'p2' });
    previews.set(cv, { slot, set, flip: id === 'p2' }); if (!previewRAF) previewRAF = requestAnimationFrame(previewLoop);
    const label = document.createElement('span'); label.className = 'bp-name ' + gen; label.textContent = name; label.setAttribute('aria-label', t(gen === 'f' ? 'body.female' : 'body.male'));
    stage.append(cv, label);
    stage.addEventListener('click', () => $('input[type=file]', slot.el)?.click());
    stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('over'); });
    stage.addEventListener('dragleave', () => stage.classList.remove('over'));
    stage.addEventListener('drop', (e) => { e.preventDefault(); stage.classList.remove('over'); load(id, e.dataTransfer.files[0]); });
    const wrap = document.createElement('div'); wrap.className = 'bodypick';
    wrap.append(arrow('‹', -1), stage, arrow('›', 1)); gal.append(wrap);
    if (!clon) { // body skin tone selector
      const row = document.createElement('div'); row.className = 'skins'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', t('skin.group'));
      const dot = (tone, title) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'skin' + (tone === (slot.tone || null) ? ' sel' : ''); b.title = title; b.setAttribute('aria-label', title);
        if (tone) b.style.background = tone; else { b.textContent = 'A'; b.classList.add('auto'); }
        b.addEventListener('click', () => {
          slot.tone = tone;
          if (slot.fighter) applyLook(slot, id);
          if (id === 'p1') rebuildCloneRival();
          renderOutfitGallery(id);
        });
        return b;
      };
      row.append(dot(null, t('skin.auto')), ...SKIN_TONES.map((c, i) => dot(c, t('skin.n', { n: i + 1 }))));
      gal.append(row);
    }
    return;
  }
  const current = slot.outfitKey || (id === 'p1' ? 'boxing' : 'military');
  slot.outfitKey = current;
  for (const key of OUTFIT_KEYS) {
    const card = document.createElement('div');
    card.className = 'ocard' + (key === current ? ' sel' : '');
    const cv = document.createElement('canvas'); cv.width = 44; cv.height = 56;
    if (slot.fighter) renderPreview(cv, slot.fighter, bodyKeyOf(id), key);
    const label = document.createElement('span'); label.textContent = t('outfit.' + key);
    card.append(cv, label);
    card.addEventListener('click', () => {
      slot.outfitKey = key;
      if (slot.fighter) slot.fighter.outfitKey = key;
      renderOutfitGallery(id); // re-render to mark the selection
    });
    gal.append(card);
  }
}

for (const id of ['p1', 'p2']) {
  const slot = slots[id];
  const drop = $('.drop', slot.el), input = $('input', slot.el);
  input.addEventListener('change', () => { load(id, input.files[0]); input.value = ''; });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); load(id, e.dataTransfer.files[0]); });
  $('.reframe', slot.el).addEventListener('click', () => reframe(id));
  // changing the body updates the fighter, the thumbnail and the outfit gallery
  $('.bodyKey', slot.el)?.addEventListener('change', () => {
    if (slot.fighter) { applyLook(slot, id); showFaceThumb(slot); renderOutfitGallery(id); }
  });
}

// ---- camera ----
const camGuide = $('#camGuide');
let camRAF = 0, camLastTs = -1, camFit = false;

function closeCam() {
  cancelAnimationFrame(camRAF); camRAF = 0; camLastTs = -1;
  camStream?.getTracks().forEach((tr) => tr.stop());
  camStream = null;
  if (camDlg.open) camDlg.close();
}
async function openCam(id) {
  camTarget = id;
  $('#camMsg').textContent = t('cam.center');
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1024 } } });
    camVideo.srcObject = camStream;
    camDlg.showModal();
    camVideo.onloadedmetadata = () => { sizeGuide(); loopGuide(); };
  } catch (err) {
    if (slots[id]) setStatus(slots[id], 'cam.denied', 'err'); else $('#rosterMsg').textContent = t('cam.denied');
  }
}

function sizeGuide() {
  // the guide canvas covers the displayed video (which may be scaled by CSS)
  const r = camVideo.getBoundingClientRect();
  camGuide.width = Math.round(r.width);
  camGuide.height = Math.round(r.height);
}

/** Draws the guide silhouette and, if the camera has a detected face, validates it (green). */
function loopGuide() {
  const g = camGuide.getContext('2d');
  const draw = async (ts) => {
    if (!camStream) return;
    const w = camGuide.width, h = camGuide.height;
    g.clearRect(0, 0, w, h);
    // target silhouette: oval with real face proportions (height≈1.3·width),
    // sized on the shorter side so it doesn't stretch with the video's aspect
    const base = Math.min(w, h);
    const rx = base * 0.26, ry = rx * 1.3;
    const cx = w / 2, cy = h * 0.47;
    // live detection (throttled by video timestamp)
    if (camVideo.videoWidth && ts !== camLastTs) {
      camLastTs = ts;
      try {
        const feat = await detectVideo(camVideo, performance.now());
        camFit = feat ? evalFit(feat, cx, cy, rx, ry, w, h) : false;
      } catch { camFit = false; }
      if (!camStream) return; // the camera was closed while detecting
    }
    g.lineWidth = 3;
    g.setLineDash([10, 7]);
    g.strokeStyle = camFit ? '#6df08a' : 'rgba(255,255,255,0.8)';
    g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    $('#camMsg').textContent = t(camFit ? 'cam.perfect' : 'cam.center');
    $('#camMsg').style.color = camFit ? '#6df08a' : '#ffb347';
    camRAF = requestAnimationFrame(draw);
  };
  camRAF = requestAnimationFrame(draw);
}

/** Does the detected face (in video coords) reasonably fit the silhouette? */
function evalFit(feat, cx, cy, rx, ry, w, h) {
  // the video is displayed mirrored (scaleX -1); the X center is mirrored the same way
  const sx = w / camVideo.videoWidth, sy = h / camVideo.videoHeight;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of feat.faceOval) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const fcx = w - ((minX + maxX) / 2) * sx; // mirrored
  const fcy = ((minY + maxY) / 2) * sy;
  const fw = (maxX - minX) * sx, fh = (maxY - minY) * sy;
  const centered = Math.abs(fcx - cx) < rx * 0.5 && Math.abs(fcy - cy) < ry * 0.5;
  const sized = fw > rx * 1.1 && fw < rx * 3.2 && fh > ry * 0.9;
  return centered && sized;
}

$('#camShot').addEventListener('click', () => {
  if (!camVideo.videoWidth) return ($('#camMsg').textContent = t('cam.notReady'));
  const c = document.createElement('canvas');
  c.width = camVideo.videoWidth; c.height = camVideo.videoHeight;
  c.getContext('2d').drawImage(camVideo, 0, 0);
  const id = camTarget;
  c.toBlob((b) => { closeCam(); const file = new File([b], 'camara.jpg', { type: 'image/jpeg' }); if (id === 'roster') rosterUI.addFromFile(file); else load(id, file); }, 'image/jpeg', 0.92);
});
$('#camCancel').addEventListener('click', closeCam);
camDlg.addEventListener('close', closeCam);
addEventListener('resize', () => { if (camStream) sizeGuide(); });
for (const id of ['p1', 'p2']) $('[data-i18n="btn.camera"]', slots[id].el).addEventListener('click', () => openCam(id));

/** Framing of the photo stage (zoom / pan) and its sliders, which live in the "Adjust" window. */
const adjDlg = $('#adjDlg');
bgSlot.frame = { zoom: 1, px: 0.5, py: 0.5 };
const adjInput = (k) => $(`#adjDlg [data-k=${k}]`);
function setFrame(f) {
  bgSlot.frame = { zoom: Math.min(3, Math.max(1, f.zoom)), px: Math.min(1, Math.max(0, f.px)), py: Math.min(1, Math.max(0, f.py)) };
  for (const k of ['zoom', 'px', 'py']) adjInput(k).value = bgSlot.frame[k];
}
/** Rebuilds the photo stage with the chosen framing; the open window shows it live with the two fighters on it. */
function rebuildBg() {
  if (!bgSlot.src) return;
  bgSlot.stage = buildStage(bgSlot.src, bgSlot.frame);
  $('.strip', bgSlot.el).replaceChildren(bgSlot.stage);
  if (adjDlg.open) drawAdjust();
}
/** Big preview: the stage as the game draws it, with P1 and P2 standing on it. */
function drawAdjust() {
  const cv = $('#adjCv'), x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
  x.drawImage(bgSlot.stage, 0, 0, cv.width, cv.height);
  for (const [id, cx, flip] of [['p1', 112, false], ['p2', 272, true]]) {
    const set = spriteSetOf(bodyKeyOf(id)) || 'boxer'; if (!bodySpritesReady(set)) continue;
    const oc = document.createElement('canvas'); oc.width = 220; oc.height = 330;
    drawSheetPreview(oc, slots[id].fighter, set, { flip });
    x.drawImage(oc, cx - 55, 252 - 165, 110, 165);
  }
}
function openAdjust() { if (!bgSlot.src) return; rebuildBg(); adjDlg.showModal(); drawAdjust(); }
for (const r of adjDlg.querySelectorAll('.bgctl input')) {
  r.addEventListener('input', () => { setFrame({ zoom: +adjInput('zoom').value, px: +adjInput('px').value, py: +adjInput('py').value }); clearTimeout(rebuildBg.t); rebuildBg.t = setTimeout(rebuildBg, 25); });
}
// drag the picture to move it; mouse wheel to zoom
{
  const cv = $('#adjCv'); let drag = null;
  cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, f: { ...bgSlot.frame } }; cv.setPointerCapture(e.pointerId); cv.classList.add('drag'); });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return; const r = cv.getBoundingClientRect(), z = drag.f.zoom;
    setFrame({ ...drag.f, px: drag.f.px - ((e.clientX - drag.x) / r.width) * 1.4 / Math.max(1, z * 0.8), py: drag.f.py - ((e.clientY - drag.y) / r.height) * 1.4 / Math.max(1, z * 0.8) });
    clearTimeout(rebuildBg.t); rebuildBg.t = setTimeout(rebuildBg, 25);
  });
  const end = () => { drag = null; cv.classList.remove('drag'); };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); setFrame({ ...bgSlot.frame, zoom: bgSlot.frame.zoom - e.deltaY * 0.002 }); clearTimeout(rebuildBg.t); rebuildBg.t = setTimeout(rebuildBg, 25); }, { passive: false });
}
$('#adjOk').addEventListener('click', () => adjDlg.close());
$('#adjSave').addEventListener('click', saveCurrentStage);
$('.adjbtn', bgSlot.el).addEventListener('click', (e) => { e.stopPropagation(); openAdjust(); });
async function loadBg(file) {
  if (!file || !file.type.startsWith('image/')) return setStatus(bgSlot, 'status.notImage', 'err');
  setStatus(bgSlot, 'stage.pixelating');
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
    const src = document.createElement('canvas');
    src.width = Math.round(bmp.width * k); src.height = Math.round(bmp.height * k);
    src.getContext('2d').drawImage(bmp, 0, 0, src.width, src.height);
    bgSlot.src = src;
    setFrame({ zoom: 1, px: 0.5, py: 0.5 }); // initial framing
    rebuildBg();
    const cv = $('canvas.photo', bgSlot.el);
    cv.hidden = false; $('.hint', bgSlot.el).hidden = true;
    cv.getContext('2d').drawImage(src, 0, 0, 96, 54);
    $('.bgbtns', bgSlot.el).hidden = false;
    setStatus(bgSlot, 'stage.ready', 'ok');
    document.dispatchEvent(new Event('bgloaded')); // the menu marks the «your photo» card
    openAdjust(); // a new photo opens the big preview straight away
  } catch (err) {
    console.error(err);
    setStatus(bgSlot, 'status.unreadable', 'err');
  }
}
{
  const drop = $('.drop', bgSlot.el), input = $('input', bgSlot.el);
  input.addEventListener('change', () => loadBg(input.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); loadBg(e.dataTransfer.files[0]); });
}

/** P2 goes back to being the evil clone of P1 (drops the photo or the character picked for it). */
function backToClone() {
  const s = slots.p2;
  s.chosen = null; s.recId = null; s.analysis = null; s.feat = null; s.tone = null; s.fighter = null;
  $('canvas.photo', s.el).hidden = true; $('.reframe', s.el).hidden = true;
  setStatus(s, 'status.cloneOf');
  if (slots.p1.fighter) rebuildCloneRival(); else renderOutfitGallery('p2');
  renderOutfitGallery('p2');
}
$('.clonebtn', slots.p2.el).addEventListener('click', backToClone);

// ---- saved photo stages (like saved characters) ----
const stageCards = $('#stageCards');
function saveCurrentStage() {
  if (!bgSlot.src) return;
  const w = Math.min(960, bgSlot.src.width), k = w / bgSlot.src.width, c = document.createElement('canvas');
  c.width = w; c.height = Math.round(bgSlot.src.height * k); c.getContext('2d').drawImage(bgSlot.src, 0, 0, c.width, c.height);
  const name = (prompt(t('stage.savePrompt'), 'STAGE ' + (roster.getStages().length + 1)) || '').trim().slice(0, 14);
  if (!name) return;
  const ok = roster.saveStage({ name, img: c.toDataURL('image/jpeg', 0.8), ...bgSlot.frame });
  setStatus(bgSlot, ok ? 'stage.saved' : 'stage.full', ok ? 'ok' : 'err');
  renderSavedStages();
}
$('.savebg', bgSlot.el).addEventListener('click', (e) => { e.stopPropagation(); saveCurrentStage(); });
function renderSavedStages() {
  for (const el of stageCards.querySelectorAll('.scard.saved')) el.remove();
  for (const rec of roster.getStages()) {
    const card = document.createElement('div'); card.className = 'scard saved'; card.tabIndex = 0; card.title = rec.name;
    const cv = document.createElement('canvas'); cv.width = 192; cv.height = 132;
    const b = document.createElement('b'); b.textContent = rec.name;
    const del = document.createElement('button'); del.type = 'button'; del.className = 'del'; del.textContent = '✕'; del.title = t('roster.delete');
    card.append(cv, b, del);
    const img = new Image();
    img.onload = () => { const s = document.createElement('canvas'); s.width = img.width; s.height = img.height; s.getContext('2d').drawImage(img, 0, 0); card._src = s; cv.getContext('2d').drawImage(buildStage(s, rec), 0, 0, 192, 132); };
    img.src = rec.img;
    const pick = () => {
      if (!card._src) return;
      bgSlot.src = card._src;
      setFrame({ zoom: rec.zoom, px: rec.px, py: rec.py });
      rebuildBg();
      const pv = $('canvas.photo', bgSlot.el); pv.hidden = false; $('.hint', bgSlot.el).hidden = true; pv.getContext('2d').drawImage(card._src, 0, 0, 96, 54);
      $('.bgbtns', bgSlot.el).hidden = false;
      setStatus(bgSlot, 'stage.ready', 'ok');
      document.dispatchEvent(new Event('bgloaded'));
    };
    card.addEventListener('click', pick);
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    del.addEventListener('click', (e) => { e.stopPropagation(); if (confirm(t('stage.confirmDelete', { name: rec.name }))) { roster.deleteStage(rec.id); renderSavedStages(); } });
    stageCards.append(card);
  }
}
renderSavedStages();
const setSelLabel = () => document.body.style.setProperty('--sel', JSON.stringify(t('stage.selected'))); // «SELECTED» badge on the chosen card (it lives in CSS)
setSelLabel();
onLangChange(setSelLabel);

// ---- phone as controller ----
const padDlg = $('#padDlg'), photoDlg = $('#photoDlg');
const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const remote = new Remote({
  // photo sent from the phone (photo.html): same path as uploading a file
  onPhoto: (target, blob) => {
    if (photoDlg.open) photoDlg.close();
    const file = new File([blob], 'movil.jpg', { type: blob.type || 'image/jpeg' });
    if (target === 'bg') loadBg(file); else if (target === 'roster') rosterUI.addFromFile(file); else if (slots[target]) load(target, file);
  },
  onPhotoStatus: (on) => { $('.qs', $('#photoQr')).textContent = t(on ? 'photo.phoneOn' : 'pad.waiting'); $('.qs', $('#photoQr')).className = 'qs' + (on ? ' ok' : ''); },
  onInput: (p, act, v) => {
    // during a fight the phone is the gamepad; everywhere else (menus, dialogs, results) it drives the menus
    const MENU = { left: 'left', right: 'right', jump: 'up', block: 'down', punch: 'ok', kick: 'back', special: 'start' };
    if (game && game.phase !== 'over') return game.setPad(p, act, v);
    if (v && MENU[act]) menu.menuInput(MENU[act]);
  },
  onStatus: (p, on) => {
    const s = $('.qs', $('#qr' + p));
    s.textContent = t(on ? 'pad.connected' : 'pad.waiting');
    s.className = 'qs' + (on ? ' ok' : '');
    $('#padBtn').textContent = t(remote.connected(0) || remote.connected(1) ? 'title.padOn' : 'title.padOff');
  },
});
function padHost() {
  if (!isLocal) return '';
  try { return localStorage.getItem('fb-host') || ''; } catch { return ''; }
}
async function renderQR() {
  const host = isLocal ? $('#hostInput').value.trim() : '';
  $('#padMsg').textContent = '';
  if (isLocal && !host) { $('#padMsg').textContent = t('pad.needIp'); return; }
  try {
    await remote.init();
    for (const p of [0, 1]) { // both controllers can be paired from here
      await remote.drawQR($('canvas', $('#qr' + p)), remote.url(p, host));
      if (!remote.connected(p)) $('.qs', $('#qr' + p)).textContent = t('pad.waiting');
    }
  } catch (err) {
    console.error(err);
    $('#padMsg').textContent = t('pad.noConn');
  }
}
function openPad() {
  $('#hostWrap').hidden = !isLocal;
  if (isLocal && !$('#hostInput').value) $('#hostInput').value = padHost();
  padDlg.showModal();
  renderQR();
}
// ---- photo with the phone: QR to photo.html, the photo arrives over the controller connection ----
let photoTarget = 'p1';
async function renderPhotoQR() {
  const host = isLocal ? $('#photoHost').value.trim() : '';
  $('#photoMsg').textContent = '';
  if (isLocal && !host) { $('#photoMsg').textContent = t('pad.needIp'); return; }
  try {
    await remote.init();
    const url = remote.photoUrl(photoTarget, host);
    await remote.drawQR($('canvas', $('#photoQr')), url);
    $('#photoLink').href = url; $('#photoLink').textContent = t('photo.link');
    $('.qs', $('#photoQr')).textContent = t('pad.waiting');
  } catch (err) {
    console.error(err);
    $('#photoMsg').textContent = t('pad.noConn');
  }
}
function openPhoto(target) {
  photoTarget = target;
  $('#photoTitle').textContent = target === 'bg' ? t('photo.titleBg') : target === 'roster' ? t('photo.titleChar') : t('photo.titleFor', { who: target.toUpperCase() });
  $('#photoHostWrap').hidden = !isLocal;
  if (isLocal && !$('#photoHost').value) $('#photoHost').value = padHost();
  photoDlg.showModal();
  renderPhotoQR();
}
for (const b of document.querySelectorAll('button.phone')) b.addEventListener('click', () => openPhoto(b.dataset.target || b.closest('.slot').id.replace('slot-', '')));
$('#photoClose').addEventListener('click', () => photoDlg.close());
$('#photoHost').addEventListener('change', () => {
  try { localStorage.setItem('fb-host', $('#photoHost').value.trim()); } catch { /* optional */ }
  renderPhotoQR();
});
$('#padBtn').addEventListener('click', openPad);
$('#padQuick').addEventListener('click', openPad);
$('#padClose').addEventListener('click', () => padDlg.close());
$('#hostInput').addEventListener('change', () => {
  try { localStorage.setItem('fb-host', $('#hostInput').value.trim()); } catch { /* optional */ }
  renderQR();
});

$('#mode').addEventListener('change', (e) => { $('#diffWrap').hidden = e.target.value !== 'cpu'; });

// face sprite resolution: applies the value and rebuilds what's already loaded
function resValue() { const v = parseInt($('#res').value, 10); return Number.isNaN(v) ? 40 : v; } // 0 = no pixelation
function applyRes() {
  setGrid(resValue());
  rebuild();
  for (const id of ['p1', 'p2']) if (slots[id].fighter) showFaceThumb(slots[id]);
}
$('#res').addEventListener('change', applyRes);
$('#hair').addEventListener('change', applyRes); // with/without hair: rebuilds what's already loaded
setGrid(resValue()); // sync with the menu's initial value

// ---- mode state (arcade / tournament) ----
let session = null; // { kind:'arcade', ladder, round, wins }

/** Creates a clone rival of P1 with a different tone and the given name (CPU fallback). */
const RIVAL_BODIES = ['boxer', 'heavy', 'agile', 'karate'];
const RIVAL_OUTFITS = ['boxing', 'suit', 'bikini', 'astronaut', 'military'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
function cloneRival(hue, name, bodyKey) {
  const body = bodyKeyOf('p1'), accs = accessoriesFor(body);
  const f = cloneOf(slots.p1, hue, accs[Math.round(hue / 40) % accs.length]); // each rival gets its own accessory, stable
  f.name = name;
  f.charKey = spriteSetOf(body) ? body : 'boxer-sprite'; f.bodyKey = 'boxer'; f.outfitKey = 'boxing'; // the clone wears the same body as you
  return f;
}

/** Starts a 1v1 match. opts: { p2, diff, mode, label } */
function launchMatch({ p2, diff, mode = 'cpu', onOver }) {
  applyLook(slots.p1, 'p1'); // make sure P1's current body+outfit are applied
  if (p2 === slots.p2.fighter) applyLook(slots.p2, 'p2');
  // the same character on both sides: P2 gets other trunks and gloves so they can be told apart
  if (slots.p1.recId && p2 === slots.p2.fighter && slots.p1.recId === slots.p2.recId && !p2.bodyHue) p2.bodyHue = 150;
  game?.destroy();
  $('#setup').hidden = true;
  $('#stage').hidden = false;
  $('#endbar').hidden = true;
  $('#replay').textContent = t('end.replay');
  replayBlob = replayReady = null;
  game = new Game($('#screen'), {
    p1: slots.p1.fighter,
    p2,
    stage: bgSlot.stage,
    stageKey: $('#stageSel')?.value || 'random',
    onHit: (idx, dmg) => remote.vibrate(idx, Math.min(220, Math.round(40 + dmg * 10))),
    mode,                       // 'cpu' or '2p' for the AI
    diff,
    onOver: (winner, winnerIdx) => {
      const g = game;
      replayReady = new Promise((res) => setTimeout(() => g.finishRec().then((b) => res((replayBlob = b))), 1200));
      onOver?.(winnerIdx === 0, winner);
    },
  });
  document.fonts?.load('8px "Press Start 2P"');
}

function startGame() {
  const mode = $('#mode').value;
  session = null;
  if (mode === 'arcade') return startArcade();
  track('match_started', { mode, diff: $('#diff').value });
  // classic modes: cpu / 2p
  launchMatch({
    p2: slots.p2.fighter,
    diff: $('#diff').value,
    mode,
    onOver: (p1Won, winner) => {
      track('match_finished', { mode, won: p1Won });
      $('#endbar').hidden = false;
      if (mode === 'cpu') roster.recordResult({ result: p1Won ? 'win' : 'loss', mode, byKo: !game?.byTime, opponent: 'CPU' });
    },
  });
}

// ---- ARCADE MODE: ladder of rivals from easy to hard ----
// First your saved characters marked with 🏆 and, until the ladder is full, colored clones
// of you (with an accessory). The last rival is always a clone: the «boss».
const LADDER_MAX = 8;
const diffAt = (i, n) => { const k = n < 2 ? 1 : i / (n - 1); return k < 0.34 ? 'easy' : k < 0.67 ? 'normal' : 'hard'; };
function buildLadder() {
  const own = roster.getTourRoster();
  const saved = (own.length ? own : roster.getDemoRivals()).slice(0, LADDER_MAX - 1); // sample rivals until you save your own
  const total = Math.min(LADDER_MAX, Math.max(roster.ARCADE_ROUNDS, saved.length + 1));
  const list = saved.map((rec) => ({ rec, name: rec.name }));
  for (let i = list.length; i < total; i++) list.push({ hue: 40 + i * 48, name: roster.arcadeName(i) });
  list.forEach((r, i) => { r.diff = diffAt(i, total); r.body = (40 + i * 70) % 360; });
  return list;
}
function startArcade() {
  session = { kind: 'arcade', ladder: buildLadder(), round: 0, wins: 0 };
  track('match_started', { mode: 'arcade' });
  nextArcade();
}

/** Ladder screen: who you've beaten, who you face next and each one's difficulty. */
function showLadder() {
  return new Promise((resolve) => {
    const s = session, el = $('#ladder'), box = $('#rungs');
    $('#ladder h2').textContent = t('ladder.title', { n: s.round + 1, total: s.ladder.length });
    box.replaceChildren();
    s.ladder.forEach((r, i) => {
      const d = document.createElement('div'); d.className = `rung ${r.diff}` + (i < s.round ? ' done' : i === s.round ? ' cur' : ''); d.style.setProperty('--i', i);
      const cv = document.createElement('canvas'); cv.width = cv.height = 72;
      const x = cv.getContext('2d');
      if (r.rec) { const img = new Image(); img.onload = () => { x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, 72, 72); }; img.src = r.rec.hi || r.rec.base; }
      else { x.fillStyle = '#fff27a'; x.font = '34px "Press Start 2P", monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(i === s.ladder.length - 1 ? '☠' : '?', 36, 38); }
      const n = document.createElement('b'); n.textContent = r.name;
      const df = document.createElement('small'); df.textContent = t('diff.' + r.diff);
      d.append(cv, n, df); box.append(d);
    });
    el.hidden = false;
    const done = () => { el.hidden = true; el.removeEventListener('click', done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 3200); el.addEventListener('click', done);
  });
}

async function nextArcade() {
  const s = session, r = s.round;
  if (r >= s.ladder.length) return finishArcade(true);
  const foe = s.ladder[r];
  await showLadder();
  if (session !== s) return; // left to the menu while it was showing
  let p2;
  if (foe.rec) {
    p2 = await roster.hydrate(foe.rec);
    if (p2) { const body = normalizeBody(foe.rec.look?.body); p2.charKey = spriteSetOf(body) ? body : 'boxer-sprite'; p2.bodyKey = 'boxer'; p2.outfitKey = 'boxing'; p2.bodyHue = foe.body; p2.bodySkin = p2.skin; } // the body takes the face's skin tone
  }
  if (!p2) p2 = cloneRival(foe.hue ?? 150, foe.name);
  if (!new URLSearchParams(location.search).has('classic')) { await menu.vs(slots.p1.fighter, p2); if (session !== s) return; } // the VS shows the real rival
  launchMatch({
    p2, diff: foe.diff, mode: 'cpu',
    onOver: (p1Won) => {
      $('#endbar').hidden = false;
      if (p1Won) {
        s.wins++; s.round++;
        if (s.round >= s.ladder.length) finishArcade(true); // completed! it's recorded now, without waiting for another click
        else $('#rematch').textContent = t('ladder.next', { n: s.round + 1, total: s.ladder.length });
      } else finishArcade(false);
    },
  });
}
function finishArcade(cleared) {
  track('arcade_finished', { cleared, wins: session.wins });
  roster.recordArcade(session.wins);
  if (cleared) roster.recordTournamentWin();
  roster.recordResult({ result: cleared ? 'win' : 'loss', mode: 'arcade', opponent: `Arcade x${session.wins}` });
  $('#rematch').textContent = t('end.rematch');
  session = null;
}

/** The "rematch" button advances the active session (arcade/tournament) or restarts. */
function rematchOrAdvance() {
  if (session?.kind === 'arcade') return nextArcade();
  startGame();
}

function toMenu() {
  if (session?.kind === 'arcade' && session.wins) roster.recordArcade(session.wins); // don't lose the streak on exit
  game?.destroy();
  game = null;
  session = null;
  $('#rematch').textContent = t('end.rematch');
  $('#stage').hidden = true;
  $('#setup').hidden = false;
  menu.show('fighters');
}

const menu = initMenu({
  start: startGame,
  getFighters: () => [slots.p1.fighter, slots.p2.fighter],
  onStagePick: (key) => { if (key !== 'custom') bgSlot.stage = null; }, // an uploaded photo only counts if «your photo» is selected
  onMode: (mode) => { $('#tourPanel').hidden = mode !== 'arcade'; if (mode === 'arcade') renderTourPanel(); },
  onFight: fightGesture,
});
let pausedBySettings = false;
initSettings({
  onOpen: () => { if (game && game.phase !== 'over' && !game.paused) { game.togglePause(); pausedBySettings = true; } },
  onClose: () => { if (pausedBySettings && game?.paused) game.togglePause(); pausedBySettings = false; },
  onMuteChange: (muted) => { $('#audioBtn').textContent = t(muted ? 'music.off' : 'music.on'); },
});
renderKeysHelp();
$('#rematch').addEventListener('click', rematchOrAdvance);
$('#replay').addEventListener('click', async () => {
  const blob = replayBlob || (await replayReady);
  if (!blob) return alert(t('end.noRec'));
  const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
  const file = new File([blob], `face-brawl.${ext}`, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'FACE BRAWL' }); track('replay_shared'); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click(); track('replay_saved');
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('#replay').textContent = t('end.replaySaved');
});
$('#menu').addEventListener('click', toMenu);
$('#quit').addEventListener('click', toMenu);

// touch controls
for (const b of document.querySelectorAll('#touch button')) {
  const act = b.dataset.act;
  const set = (v) => (e) => { e.preventDefault(); game?.setTouch(act, v); };
  b.addEventListener('pointerdown', set(1));
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, set(0));
}

// ---- background music ----
// Browsers require a user gesture to start audio: we start the
// menu theme on the first click/key and then the game switches tracks by itself.
const audioBtn = $('#audioBtn');
let musicStarted = false;
function startMenuMusic() {
  if (musicStarted || music.muted) return;
  musicStarted = true;
  if (!game) music.play('menu');
}
addEventListener('pointerdown', startMenuMusic, { once: false });
addEventListener('keydown', startMenuMusic, { once: false });
audioBtn.addEventListener('click', () => {
  $('#setMute').click(); // the music setting is a single one (and is saved)
  if (!music.muted && !musicStarted) startMenuMusic();
});

// ---- saved characters UI (roster) ----
const rosterDlg = $('#rosterDlg');
$('#saveChar').addEventListener('click', () => {
  const p1 = slots.p1;
  if (!p1.fighter) return;
  const name = (prompt(t('save.prompt'), p1.fighter.name || 'P1') || '').trim();
  if (!name) return;
  const rec = roster.serializeFighter(name, p1.fighter, { body: spriteSetOf(bodyKeyOf('p1')) ? bodyKeyOf('p1') : 'boxer-sprite', outfit: p1.outfitKey || 'boxing', tone: p1.tone || null }, { photo: p1.analysis ? photoDataUrl(p1.analysis.src) : null });
  const ok = roster.saveCharacter(rec);
  renderTourPanel();
  $('#saveChar').textContent = t(ok ? 'save.ok' : 'save.full');
  setTimeout(() => ($('#saveChar').textContent = t('save.btn')), 1500);
});

/** Chips with the faces that will play the tournament (panel on the fighters screen). */
function renderTourPanel() {
  const box = $('#tourChips'); if (!box) return;
  const chars = roster.getTourRoster();
  box.replaceChildren();
  if (!chars.length) { const p = document.createElement('p'); p.textContent = t('tour.empty'); box.append(p); return; }
  for (const c of chars) {
    const chip = document.createElement('div'); chip.className = 'tchip';
    const cv = document.createElement('canvas'); cv.width = cv.height = 48;
    const img = new Image(); img.onload = () => { const x = cv.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, 48, 48); }; img.src = c.hi || c.base;
    const b = document.createElement('span'); b.textContent = c.name; chip.append(cv, b); box.append(chip);
  }
}
const rosterUI = initRosterUI({
  analyze, buildFighter, openFramer, hairFor,
  onCamera: () => openCam('roster'),
  onPhone: () => openPhoto('roster'),
  onChange: renderTourPanel,
  lookOf: () => ({ body: spriteSetOf(bodyKeyOf('p1')) ? bodyKeyOf('p1') : 'boxer-sprite', outfit: slots.p1.outfitKey || 'boxing', tone: slots.p1.tone || null }),
});
renderTourPanel();

/** Puts a saved (or sample) character into slot p1 or p2, with the body and skin tone it was saved with. */
async function loadCharacter(id, rec) {
  const slot = slots[id], f = await roster.hydrate(rec);
  if (!f) return setStatus(slot, 'roster.loadFail', 'err');
  slot.fighter = f;
  // a character has no photo or features: rebuild() respects it (P1 keeps cloning from its sprite; P2 is not replaced by the clone)
  slot.analysis = slot.feat = null;
  slot.chosen = id === 'p2' ? rec : null; slot.recId = rec.id;
  $('.reframe', slot.el).hidden = true;
  if (rec.look) { // also recover the body and outfit chosen when it was saved
    if (rec.look.outfit) slot.outfitKey = rec.look.outfit;
    slot.tone = rec.look.tone || null; // hand-picked skin tone
    const body = normalizeBody(rec.look.body);
    if (spriteSetOf(body)) { const sel = $('.bodyKey', slot.el); if (sel) sel.value = body; }
  } else slot.tone = null;
  applyLook(slot, id);
  setStatus(slot, 'status.loaded', 'ok', { name: rec.name });
  drawStrip(slot, f);
  showFaceThumb(slot);
  if (id === 'p1') { evilKind = randomAccessory(bodyKeyOf('p1')); if (!slots.p2.feat) rebuild(); }
  renderOutfitGallery(id);
  if (id === 'p1') { startBtn.disabled = false; $('#toStage').disabled = false; $('#saveChar').disabled = false; }
  rosterDlg.close();
}

/**
 * Characters offered by the picker: the player's saved ones, then the sample ones. Each face appears once: the same
 * photo saved twice (e.g. with and without hair) is listed only once, keeping the version with hair (the larger sprite).
 */
function charList() {
  const all = [...roster.getRoster(), ...roster.getDemoRivals()].filter((r) => r.hi); // old-format saves keep only a small pixel sprite (no high-resolution face): they cannot be rebuilt, so they are not offered
  const best = new Map();
  for (const r of all) {
    const key = r.photo ? 'p' + r.photo.length + r.photo.slice(-80) : 'n' + (r.name || '').toLowerCase() + (r.lmN?.chin?.y ?? '');
    const cur = best.get(key);
    if (!cur || (r.headPx || 40) > (cur.headPx || 40)) best.set(key, r);
  }
  return [...best.values()];
}
const chipImgs = new Map();
let pickTarget = 'p1';
/** Dialog with the faces of the available characters; a click loads one into the slot, 🎲 picks one at random. */
function openPicker(id) {
  pickTarget = id;
  const grid = $('#pickGrid'), list = charList(); grid.replaceChildren();
  if (!list.length) { const p = document.createElement('p'); p.className = 'padhelp'; p.textContent = t('roster.empty'); grid.append(p); }
  for (const rec of list) {
    const card = document.createElement('button'); card.type = 'button'; card.className = 'rchar' + (slots[id].recId === rec.id ? ' intour' : ''); card.title = rec.name;
    const cv = document.createElement('canvas'); cv.width = cv.height = 72;
    const src = rec.hi || rec.base; let img = chipImgs.get(src);
    if (!img) { img = new Image(); img.src = src; chipImgs.set(src, img); }
    const draw = () => { const x = cv.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, 72, 72); };
    if (img.complete && img.naturalWidth) draw(); else img.addEventListener('load', draw, { once: true });
    const name = document.createElement('b'); name.textContent = rec.name;
    card.append(cv, name);
    card.addEventListener('click', async () => { $('#pickDlg').close(); await loadCharacter(pickTarget, rec); });
    grid.append(card);
  }
  $('#pickRandom').disabled = !list.length;
  $('#pickDlg').showModal();
}
$('#pickRandom').addEventListener('click', async () => { const list = charList(); if (!list.length) return; $('#pickDlg').close(); await loadCharacter(pickTarget, list[Math.floor(Math.random() * list.length)]); });
$('#pickClose').addEventListener('click', () => $('#pickDlg').close());
for (const id of ['p1', 'p2']) {
  $('.pickbtn', slots[id].el).addEventListener('click', () => openPicker(id));
  $('.upload', slots[id].el).addEventListener('click', () => $('input[type=file]', slots[id].el).click());
}
roster.loadDemoRivals();

$('#rosterBtn').addEventListener('click', () => rosterUI.open());
$('#tourManage').addEventListener('click', () => rosterUI.open());

// ---- rankings / stats UI ----
const statsDlg = $('#statsDlg');
function renderStats() {
  const s = roster.getStats();
  const winRate = s.fights ? Math.round((s.wins / s.fights) * 100) : 0;
  const rows = [
    [t('stats.fights'), s.fights],
    [t('stats.wins'), s.wins], [t('stats.losses'), s.losses],
    [t('stats.rate'), winRate + '%'],
    [t('stats.ko'), s.ko],
    [t('stats.best'), s.arcadeBest], [t('stats.cleared'), s.tournamentWins],
  ];
  const body = $('#statsBody');
  body.replaceChildren();
  for (const [k, v] of rows) {
    const r = document.createElement('div'); r.className = 'row';
    const a = document.createElement('span'); a.textContent = k;
    const b = document.createElement('span'); b.className = 'big'; b.textContent = v;
    r.append(a, b); body.append(r);
  }
  if (s.log?.length) {
    const log = document.createElement('div'); log.className = 'log';
    log.textContent = t('stats.last', { list: s.log.slice(0, 10).map((l) => `${l.result === 'win' ? '✔' : '✘'}${l.mode[0].toUpperCase()}`).join('  ') });
    body.append(log);
  }
}
$('#statsBtn').addEventListener('click', () => { renderStats(); statsDlg.showModal(); });
$('#statsClose').addEventListener('click', () => statsDlg.close());
$('#statsReset').addEventListener('click', () => { roster.resetStats(); renderStats(); });

// language change: static text is handled by applyI18n; redraw what the code builds itself
onLangChange(() => {
  for (const id of ['p1', 'p2']) renderOutfitGallery(id);
  renderTourPanel(); renderKeysHelp();
  $('#audioBtn').textContent = t(music.muted ? 'music.off' : 'music.on');
  $('#padBtn').textContent = t(remote.connected(0) || remote.connected(1) ? 'title.padOn' : 'title.padOff');
  if (statsDlg.open) renderStats();
});

// debug hook (used by the test harness; harmless in production)
window.__fb = { menu: () => menu, slots, get game() { return game; }, music, roster, getSession: () => session };
