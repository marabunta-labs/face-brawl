// Settings reachable from any screen (⚙): music volume/mute and keys.
import { music } from './game.js';
import { ACTS, actLabel, bindings, setBinding, resetBindings, keyName } from './keys.js';
import { t, setLang, getLang, onLangChange, LANGS } from './i18n.js';

const $ = (s, r = document) => r.querySelector(s);
const AUDIO = 'fb-audio-v1';

/** Controls help text with the current keys (rebuilt when they change). */
export function renderKeysHelp() {
  const el = document.getElementById('keysHelp'); if (!el) return;
  const line = (p) => ACTS.map((a) => `${actLabel(a).toLowerCase()} ${keyName(bindings[p][a])}`).join(' · ');
  const b = document.createElement('span');
  b.innerHTML = `<b>P1</b> ${line(0)}<br><b>P2</b> ${line(1)}<br>`;
  const rest = document.createElement('span');
  rest.textContent = t('help.rest', { left: keyName(bindings[0].left), right: keyName(bindings[0].right) });
  el.replaceChildren(b, rest);
}

export function initSettings({ onOpen, onClose, onMuteChange } = {}) {
  const dlg = $('#settingsDlg');
  const vol = $('#setVol'), volV = $('#setVolV'), mute = $('#setMute');
  try { const s = JSON.parse(localStorage.getItem(AUDIO)); if (s) { music.setVolume(s.vol ?? music.volume); if (s.muted && !music.muted) music.toggleMute(); } } catch { /* no storage */ }
  const saveAudio = () => { try { localStorage.setItem(AUDIO, JSON.stringify({ vol: music.volume, muted: music.muted })); } catch { /* optional */ } };
  const syncAudio = () => { vol.value = Math.round(music.volume * 100); volV.textContent = vol.value; mute.textContent = t(music.muted ? 'set.off' : 'set.on'); onMuteChange?.(music.muted); };
  vol.addEventListener('input', () => { music.setVolume(vol.value / 100); if (music.muted && vol.value > 0) music.toggleMute(); syncAudio(); saveAudio(); });
  mute.addEventListener('click', () => { music.toggleMute(); syncAudio(); saveAudio(); });
  syncAudio();

  let capturing = null; // { p, act, btn }
  const cancel = () => { if (!capturing) return; capturing = null; renderCtrls(); };
  function renderCtrls() {
    for (const p of [0, 1]) {
      const box = $('#ctl' + p); box.replaceChildren();
      const h = document.createElement('h4'); h.textContent = t(p === 0 ? 'set.p1' : 'set.p2'); h.className = p ? 'p2' : 'p1'; box.append(h);
      for (const a of ACTS) {
        const row = document.createElement('div'); row.className = 'crow';
        const l = document.createElement('span'); l.textContent = actLabel(a);
        const b = document.createElement('button'); b.type = 'button';
        const on = capturing && capturing.p === p && capturing.act === a;
        b.textContent = on ? t('set.press') : keyName(bindings[p][a]); b.className = 'key' + (on ? ' wait' : '');
        b.addEventListener('click', () => { capturing = { p, act: a }; renderCtrls(); });
        row.append(l, b); box.append(row);
      }
    }
    renderKeysHelp();
  }
  // capture during the capture phase so neither the dialog nor the game sees the key
  addEventListener('keydown', (e) => {
    if (!capturing || !dlg.open) return;
    e.preventDefault(); e.stopPropagation();
    if (e.code === 'Escape') return cancel();
    if (setBinding(capturing.p, capturing.act, e.code)) { capturing = null; renderCtrls(); }
  }, true);
  $('#setReset').addEventListener('click', () => { resetBindings(); capturing = null; renderCtrls(); });
  $('#setClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => { capturing = null; onClose?.(); });
  dlg.addEventListener('cancel', (e) => { if (capturing) { e.preventDefault(); cancel(); } }); // Esc cancels the capture, it doesn't close
  const open = () => { syncAudio(); capturing = null; renderCtrls(); onOpen?.(); dlg.showModal(); };
  for (const id of ['#gearSetup', '#gearGame']) $(id).addEventListener('click', open);
  // language selector: each language is shown with its own name
  const lang = $('#setLang');
  for (const [code, l] of Object.entries(LANGS)) { const o = document.createElement('option'); o.value = code; o.textContent = l.name; lang.append(o); }
  lang.value = getLang();
  lang.addEventListener('change', () => setLang(lang.value));
  onLangChange(() => { lang.value = getLang(); syncAudio(); renderCtrls(); });
  renderCtrls();
  return { open, syncAudio };
}
