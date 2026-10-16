// Internationalisation. Each language is one file in ./locales (a flat key → text object).
// To add a language: create locales/xx.js (copy en.js and translate it) and add one line to LANGS below.
// Texts use {name} placeholders; missing keys fall back to English, then to the key itself.
import en from './locales/en.js';

/** Available languages: code → { name shown in the picker (in its own language), load() }. */
export const LANGS = {
  en: { name: 'English', load: async () => en },
  es: { name: 'Español', load: async () => (await import('./locales/es.js')).default },
};
const FALLBACK = 'en';
const STORE = 'fb-lang-v1';

let lang = FALLBACK, dict = en;
const listeners = new Set();

function stored() { try { return localStorage.getItem(STORE); } catch { return null; } }

/** Language to use: the saved choice, else the first browser language we support, else English. */
export function detectLang() {
  const s = stored();
  if (s && LANGS[s]) return s;
  for (const l of navigator.languages?.length ? navigator.languages : [navigator.language || '']) {
    const code = String(l).toLowerCase().split('-')[0];
    if (LANGS[code]) return code;
  }
  return FALLBACK;
}

/** Translates a key. vars replaces {placeholders}. */
export function t(key, vars) {
  let s = dict[key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

export const getLang = () => lang;

/** Fills every element that declares its text with data-i18n* attributes. */
export function applyI18n(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    let vars; try { vars = el.dataset.i18nVars ? JSON.parse(el.dataset.i18nVars) : undefined; } catch { /* ignore */ }
    el.textContent = t(el.dataset.i18n, vars);
  }
  for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const attr of ['title', 'placeholder', 'aria-label', 'alt']) {
    for (const el of root.querySelectorAll(`[data-i18n-${attr}]`)) el.setAttribute(attr, t(el.getAttribute(`data-i18n-${attr}`)));
  }
}

/** Loads a language (without announcing it); used at start-up. */
async function load(code) {
  lang = LANGS[code] ? code : FALLBACK;
  dict = await LANGS[lang].load();
  document.documentElement.lang = lang;
}

export async function initI18n() {
  await load(detectLang());
  applyI18n();
}

/** Switches language at run time, remembers it and tells the UI to redraw its dynamic parts. */
export async function setLang(code) {
  if (!LANGS[code] || code === lang) return;
  await load(code);
  try { localStorage.setItem(STORE, code); } catch { /* optional */ }
  applyI18n();
  for (const fn of listeners) fn(lang);
}

/** Registers a callback run after every language change (to re-render dynamic text). */
export const onLangChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
