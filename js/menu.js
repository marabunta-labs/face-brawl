// Screen-by-screen menu: title → mode → fighters → stage → VS screen → fight.
// It only handles navigation and effects; main.js still reads the data (photos, hidden selects #mode/#diff/
// #stageSel). With ?classic in the URL everything is shown stacked
// (useful for automated tests) and without animations.
import { startMenuFx } from './menufx.js';
import { loadBodySprites, getBodySprites, tintBody } from './sprite_bodies.js';
import { makeStage, stagesReady } from './stages.js';
import { music } from './game.js';
import { mascotFace, mascotSkin, loadMenuFaces } from './mascot.js';
import { t, onLangChange } from './i18n.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ORDER = ['title', 'mode', 'fighters', 'stage'];
const HUE = { title: 0, mode: 25, fighters: -35, stage: 55 }; // the background hue changes on each screen

let ac = null;
/** Menu beeps with WebAudio (no files). Respects the music mute. */
function blip(f = 660, d = 0.06, type = 'square', vol = 0.04) {
  if (music.muted) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), a = ac.createGain();
    o.type = type; o.frequency.value = f; a.gain.value = vol;
    o.connect(a); a.connect(ac.destination);
    o.frequency.exponentialRampToValueAtTime(f * 1.5, ac.currentTime + d);
    a.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d);
    o.start(); o.stop(ac.currentTime + d);
  } catch { /* no audio */ }
}

export function initMenu({ start, getFighters, onStagePick, onMode, onFight }) {
  const setup = $('#setup'), classic = new URLSearchParams(location.search).has('classic');
  let cur = 'title', busy = false, starting = false;

  // ---------- logo with falling letters ----------
  for (const el of $$('.logo span')) {
    el.replaceChildren(...[...el.dataset.text].map((ch, i) => {
      const s = document.createElement('i'); s.textContent = ch; s.style.setProperty('--i', i + (el.classList.contains('l2') ? 4 : 0)); return s;
    }));
  }

  // ---------- boxer sprites on the title and the cards ----------
  const drawBoxer = (cv, flip, faceNo = 0) => {
    const face = mascotFace(faceNo), set = face.dataset?.body === 'female' ? 'female' : 'boxer'; // a woman's face goes on the female body
    const sheet = getBodySprites(set); const f = sheet?.idle?.frames?.[0]; if (!f) return;
    const x = cv.getContext('2d'); x.imageSmoothingEnabled = false; x.clearRect(0, 0, cv.width, cv.height);
    const s = Math.min((cv.width - 4) / f.w, (cv.height * 0.76 - 4) / f.h), dw = f.w * s, dh = f.h * s;
    const dx = Math.round((cv.width - dw) / 2), dy = Math.round(cv.height - dh - 2);
    x.save(); if (flip) { x.translate(cv.width, 0); x.scale(-1, 1); }
    x.drawImage(tintBody(f.canvas, 0, face.width ? mascotSkin(face) : null), dx, dy, Math.round(dw), Math.round(dh));
    // sample (cartoon) face on the neck: without it the body looks decapitated
    const HEAD = Math.round(dh * (face.width || 48) / 108), nx = dx + f.neckX * s, ny = dy + f.neckY * s;
    x.imageSmoothingEnabled = false;
    x.drawImage(face, Math.round(nx - HEAD / 2), Math.round(ny - HEAD + HEAD * 0.15), HEAD, HEAD);
    x.restore();
  };
  const paintSprites = () => {
    drawBoxer($('.hero.left'), false, 0); drawBoxer($('.hero.right'), true, 1);
    $('.hero.right').style.filter = 'hue-rotate(150deg) saturate(1.2)';
    let sd = 1; for (const cv of $$('.mcard canvas')) { drawBoxer(cv, cv.dataset.flip === '1', ++sd); cv.style.filter = `hue-rotate(${cv.dataset.hue || 0}deg)`; }
  };
  Promise.all([loadBodySprites('boxer'), loadBodySprites('female'), loadMenuFaces()]).then(paintSprites).catch(() => {});

  // ---------- stage thumbnails ----------
  let thumbsDone = false;
  const paintStages = () => {
    if (thumbsDone) return; thumbsDone = true;
    stagesReady.then(() => { for (const c of $$('.scard[data-stage]:not(.custom)')) {
      const k = c.dataset.stage, cv = $('canvas', c), x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
      const st = makeStage(k === 'random' ? 'city' : k);
      x.drawImage(st.bg, 0, 0, cv.width, cv.height);
      if (k === 'random') { x.fillStyle = 'rgba(10,2,24,0.62)'; x.fillRect(0, 0, cv.width, cv.height); x.fillStyle = '#fff27a'; x.font = '64px "Press Start 2P", monospace'; x.textAlign = 'center'; x.fillText('?', cv.width / 2, cv.height / 2 + 24); }
    } });
  };

  // ---------- navigation ----------
  function go(name, quick = false) {
    if (classic || busy || name === cur) return;
    const apply = () => {
      for (const n of ORDER) { const el = $('#scr-' + n); el.hidden = n !== name; el.classList.remove('enter'); }
      cur = name; setup.dataset.scr = name; setup.style.setProperty('--hue', HUE[name] + 'deg');
      $('#steps').hidden = name === 'title';
      const idx = ORDER.indexOf(name);
      $$('#steps li').forEach((li) => { const i = ORDER.indexOf(li.dataset.step); li.classList.toggle('on', i === idx); li.classList.toggle('done', i < idx); });
      void $('#scr-' + name).offsetWidth; $('#scr-' + name).classList.add('enter');
      if (name === 'stage') paintStages();
      const first = $('#scr-' + name + ' .mcard, #scr-' + name + ' .scard.sel, #scr-' + name + ' .pressstart');
      first?.focus?.({ preventScroll: true });
      busy = false;
    };
    if (quick) return apply();
    busy = true; setup.classList.remove('wipe'); void setup.offsetWidth; setup.classList.add('wipe');
    setTimeout(apply, 230);
    setTimeout(() => setup.classList.remove('wipe'), 560);
  }
  const prev = () => { const i = ORDER.indexOf(cur); if (i > 0) { blip(330, 0.07, 'triangle'); go(ORDER[i - 1]); } };

  if (classic) {
    setup.dataset.scr = 'all'; document.body.classList.add('classic');
    for (const n of ORDER) $('#scr-' + n).hidden = false;
    $('#steps').hidden = true;
  } else {
    startMenuFx($('#fx'), setup);
    for (const n of ORDER.slice(1)) $('#scr-' + n).hidden = true;
    $('#scr-title').classList.add('enter');
  }

  // title
  $('#pressStart').addEventListener('click', () => { blip(880, 0.12); go('mode'); });
  // mode
  let curMode = 'cpu';
  const pickMode = (m) => {
    const sel = $('#mode'); sel.value = m; sel.dispatchEvent(new Event('change'));
    const two = m === 'cpu' || m === '2p';
    $('#slot-p2').hidden = !two; $('.vsmark').hidden = !two;
    $('#diffWrap').hidden = m !== 'cpu';
    curMode = m; slotTitles();
    onMode?.(m);
  };
  const slotTitles = () => { // «P1 · your face» / «Player 1»…, depending on the mode and the language
    $('#slot-p1 h3').textContent = t(curMode === '2p' ? 'fighters.p1b' : 'fighters.p1');
    $('#slot-p2 h3').textContent = t(curMode === '2p' ? 'fighters.p2b' : 'fighters.p2');
  };
  onLangChange(slotTitles);
  for (const c of $$('.mcard')) c.addEventListener('click', () => { blip(990, 0.1); pickMode(c.dataset.mode); go('fighters'); });
  for (const c of $$('.mcard')) c.addEventListener('mouseenter', () => blip(520, 0.03, 'square', 0.02));
  pickMode('cpu');
  // difficulty
  for (const b of $$('#diffChips button')) b.addEventListener('click', () => {
    $('#diff').value = b.dataset.v; $$('#diffChips button').forEach((x) => x.classList.toggle('on', x === b)); blip(700, 0.05);
  });
  $('#toStage').addEventListener('click', () => { // the fighters do their fight gesture and then it moves on to the stage
    blip(990, 0.1); const ms = classic ? 0 : (onFight?.() || 0);
    if (!ms) return go('stage'); setTimeout(() => go('stage'), ms);
  });
  // stage
  const pickStage = (key) => {
    for (const c of $$('.scard')) c.classList.toggle('sel', c.dataset.stage === key);
    if (key !== 'custom') $('#stageSel').value = key;
    onStagePick?.(key); blip(760, 0.06);
  };
  for (const c of $$('.scard[data-stage]:not(.custom)')) c.addEventListener('click', () => pickStage(c.dataset.stage));
  document.addEventListener('bgloaded', () => pickStage('custom'));
  $('#backBtn').addEventListener('click', prev);
  for (const li of $$('#steps li')) li.addEventListener('click', () => { if (ORDER.indexOf(li.dataset.step) < ORDER.indexOf(cur)) go(li.dataset.step); });

  // ---------- VS screen and start ----------
  function faceTo(cv, fighter) {
    const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height);
    const f = fighter?.stages?.[0]; if (!f) return;
    x.imageSmoothingEnabled = !!fighter.soft; x.imageSmoothingQuality = 'high';
    x.drawImage(f, 0, 0, cv.width, cv.height);
  }
  /** VS screen with both faces; resolves when it ends (or on click). */
  function vsSplash(a, b) {
    return new Promise((resolve) => {
      starting = true;
      const vs = $('#vs'); faceTo($('.vs-l canvas'), a); faceTo($('.vs-r canvas'), b);
      $('.vs-l b').textContent = a?.name || 'P1'; $('.vs-r b').textContent = b?.name || ($('#mode').value === '2p' ? 'P2' : 'CPU');
      vs.hidden = false; vs.classList.remove('show'); void vs.offsetWidth; vs.classList.add('show');
      blip(160, 0.35, 'sawtooth', 0.06); setTimeout(() => blip(120, 0.4, 'sawtooth', 0.07), 420);
      let t;
      const done = () => { if (!starting) return; starting = false; clearTimeout(t); vs.hidden = true; vs.removeEventListener('click', done); resolve(); };
      vs.addEventListener('click', done); t = setTimeout(done, 1700);
    });
  }
  $('#start').addEventListener('click', async () => {
    if (starting) return;
    const [a, b] = getFighters();
    // arcade: the real rival is decided on each bout, so main.js launches its VS screen
    if (classic || !a || $('#mode').value === 'arcade') return start();
    await vsSplash(a, b);
    start();
  });

  // ---------- keyboard ----------
  addEventListener('keydown', (e) => {
    if (setup.hidden || classic || document.querySelector('dialog[open]') || starting) return;
    if (e.key === 'Escape' || e.key === 'Backspace' && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return prev();
    if (cur === 'title' && (e.key === 'Enter' || e.key === ' ') && !e.target.closest?.('a[href]')) { e.preventDefault(); $('#pressStart').click(); return; } // (a focused footer link keeps its own Enter/Space)
    const group = cur === 'mode' ? $$('.mcard') : cur === 'stage' ? $$('.scard[data-stage]:not(.custom)') : null;
    if (group && /Arrow/.test(e.key)) {
      e.preventDefault();
      const i = Math.max(0, group.indexOf(document.activeElement)), d = /Right|Down/.test(e.key) ? 1 : -1;
      const n = group[(i + d + group.length) % group.length]; n.focus(); blip(520, 0.03, 'square', 0.02);
      if (cur === 'stage' && /Left|Right/.test(e.key)) n.click();
    }
  });

  // ---------- gamepad-style navigation (the phone used as a controller drives the menus like this) ----------
  const FOCUSABLE = 'button:not([disabled]), select, input[type="range"], .scard[tabindex], a[href]';
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && !el.closest('[hidden]') && getComputedStyle(el).visibility !== 'hidden'; };
  const navScope = () => {
    const dlgs = $$('dialog[open]'); if (dlgs.length) return dlgs[dlgs.length - 1];
    for (const sel of ['#vs', '#ladder']) { const el = $(sel); if (el && !el.hidden) return el; }
    if (!$('#stage').hidden) return $('#endbar').hidden ? null : $('#endbar');
    return setup.hidden ? null : $('#scr-' + cur);
  };
  const candidates = (root) => {
    let list = $$(FOCUSABLE, root);
    if (root.id && root.id.startsWith('scr-')) list = list.concat([$('#gearSetup'), !$('#steps').hidden && $('#backBtn')].filter(Boolean));
    return list.filter(shown);
  };
  const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  /** act: left | right | up | down | ok | back | start. Returns false when there is no menu to drive (a fight is on). */
  function menuInput(act) {
    const root = navScope(); if (!root) return false;
    document.body.classList.add('padnav');
    if (root.id === 'vs' || root.id === 'ladder') { root.click(); return true; }
    const list = candidates(root), active = document.activeElement, from = list.includes(active) ? active : null;
    if (act === 'back') { if (root.tagName === 'DIALOG') root.close(); else prev(); return true; }
    if (act === 'start') { const go = $('#start:not([disabled])') && cur === 'stage' ? $('#start') : cur === 'fighters' ? $('#toStage') : cur === 'title' ? $('#pressStart') : null; if (go && !go.disabled && shown(go) && root.tagName !== 'DIALOG') go.click(); return true; }
    if (!from) { (list.find((e) => e.matches('.mcard, .scard.sel, .pressstart, .pickbtn')) || list[0])?.focus({ preventScroll: false }); return true; }
    if (act === 'ok') { if (from.tagName === 'SELECT') { from.selectedIndex = (from.selectedIndex + 1) % from.options.length; from.dispatchEvent(new Event('change', { bubbles: true })); } else from.click(); blip(760, 0.05); return true; }
    if ((act === 'left' || act === 'right') && from.matches('input[type="range"]')) {
      const st = +from.step || 1, d = act === 'right' ? st : -st; from.value = Math.min(+from.max, Math.max(+from.min, +from.value + d * 5)); from.dispatchEvent(new Event('input', { bubbles: true })); return true;
    }
    if ((act === 'left' || act === 'right') && from.tagName === 'SELECT') { from.selectedIndex = (from.selectedIndex + (act === 'right' ? 1 : from.options.length - 1)) % from.options.length; from.dispatchEvent(new Event('change', { bubbles: true })); return true; }
    const [fx, fy] = center(from); let best = null, bs = Infinity;
    for (const el of list) {
      if (el === from) continue; const [x, y] = center(el), dx = x - fx, dy = y - fy;
      const main = act === 'right' ? dx : act === 'left' ? -dx : act === 'down' ? dy : -dy, side = act === 'left' || act === 'right' ? Math.abs(dy) : Math.abs(dx);
      if (main < 4) continue; const score = main + side * 2.2; if (score < bs) { bs = score; best = el; }
    }
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); blip(520, 0.03, 'square', 0.02); }
    return true;
  }
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') document.body.classList.remove('padnav'); });

  return { go, menuInput, vs: vsSplash, show: (n = 'fighters') => { starting = false; $('#vs').hidden = true; go(n, true); } };
}
