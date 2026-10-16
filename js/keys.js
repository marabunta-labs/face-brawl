import { t } from './i18n.js';

// Configurable keys. KEYMAP (key code → [player, action]) is read by the engine; it is
// rebuilt when a shortcut changes and saved to localStorage (if available).
export const ACTS = ['left', 'right', 'jump', 'block', 'punch', 'kick', 'special'];
/** Label of an action in the current language. */
export const actLabel = (a) => t('act.' + a);
const DEFAULTS = [
  { left: 'KeyA', right: 'KeyD', jump: 'KeyW', block: 'KeyS', punch: 'KeyF', kick: 'KeyG', special: 'KeyH' },
  { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', block: 'ArrowDown', punch: 'KeyK', kick: 'KeyL', special: 'KeyJ' },
];
const STORE = 'fb-keys-v1';
export const RESERVED = ['Escape', 'KeyP']; // pause

const clone = (o) => JSON.parse(JSON.stringify(o));
function read() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s && s.length === 2 && ACTS.every((a) => typeof s[0][a] === 'string' && typeof s[1][a] === 'string')) return s;
  } catch { /* no storage */ }
  return clone(DEFAULTS);
}
export const bindings = read();
export const KEYMAP = {};
function rebuild() {
  for (const k of Object.keys(KEYMAP)) delete KEYMAP[k];
  for (const p of [0, 1]) for (const a of ACTS) KEYMAP[bindings[p][a]] = [p, a];
}
function persist() { try { localStorage.setItem(STORE, JSON.stringify(bindings)); } catch { /* optional */ } }
rebuild();

/** Assigns a key; if another action already used it, they are swapped (a key never ends up with two actions). */
export function setBinding(p, act, code) {
  if (RESERVED.includes(code)) return false;
  for (const q of [0, 1]) for (const a of ACTS) if (bindings[q][a] === code && !(q === p && a === act)) bindings[q][a] = bindings[p][act];
  bindings[p][act] = code; rebuild(); persist(); return true;
}
export function resetBindings() { for (const p of [0, 1]) Object.assign(bindings[p], DEFAULTS[p]); rebuild(); persist(); }

const NAMES = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'SPACE', ShiftLeft: 'SHIFT', ShiftRight: 'SHIFT', Enter: 'ENTER', Semicolon: ';', Comma: ',', Period: '.', Slash: '/', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=' };
export function keyName(code) { return code === 'Space' ? t('key.space') : NAMES[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'NUM '); }
