// Saved characters manager: view, use as P1, rename, readjust the face, delete,
// add new faces and choose who plays the Tournament.
import * as roster from './roster.js';
import { t, onLangChange } from './i18n.js';

const $ = (s, r = document) => r.querySelector(s);

/** Small photo (JPEG) so the face can be re-edited later. */
export function photoDataUrl(src, max = 320) {
  const k = Math.min(1, max / Math.max(src.width, src.height)), c = document.createElement('canvas');
  c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

export function initRosterUI({ analyze, buildFighter, openFramer, hairFor, onChange, lookOf, onCamera, onPhone }) {
  const dlg = $('#rosterDlg'), list = $('#rosterList'), msg = $('#rosterMsg');
  const say = (t, ok = false) => { msg.textContent = t; msg.style.color = ok ? '#6df08a' : '#ffb347'; };

  function render() {
    const chars = roster.getRoster();
    list.replaceChildren(); say(chars.length ? '' : t('roster.empty'));
    for (const c of chars) {
      const card = document.createElement('div'); card.className = 'rchar';
      const cv = document.createElement('canvas'); cv.width = cv.height = 120;
      const img = new Image(); img.onload = () => { const x = cv.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, 120, 120); }; img.src = c.hi || c.base;
      const name = document.createElement('b'); name.textContent = c.name;
      const row = document.createElement('div'); row.className = 'racts';
      const mk = (label, title, fn, dis = false) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title; b.disabled = dis; b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
      const rename = () => { const n = (prompt(t('roster.renamePrompt'), c.name) || '').trim(); if (n) { roster.renameCharacter(c.id, n); render(); onChange?.(); } };
      name.title = t('roster.rename'); name.style.cursor = 'pointer'; name.addEventListener('click', rename); // clicking the name renames it too
      row.append(
        mk(t('roster.btnName'), t('roster.rename'), rename),
        mk(t('roster.btnFace'), t(c.photo ? 'roster.reframe' : 'roster.old'), () => editFace(c), !c.photo),
        mk(t('roster.btnDelete'), t('roster.delete'), () => { if (confirm(t('roster.confirmDelete', { name: c.name }))) { roster.deleteCharacter(c.id); render(); onChange?.(); } }),
      );
      card.append(cv, name, row); list.append(card);
    }
  }

  /** Photo → feature editor → save. With `rec` it replaces that character; without it, it creates a new one. */
  async function fromFile(file, rec = null) {
    say(t('status.analysing'), true);
    try {
      const a = await analyze(file);
      const hair = hairFor({ analysis: a });
      const feat = await openFramer(a.src, a.feat, hair);
      if (!feat && !a.feat) return say(t('roster.needAdjust'));
      if (!feat && rec) return say(''); // editing cancelled
      const f = buildFighter(a.src, feat || a.feat, { hair });
      let name = rec?.name;
      if (!name) { name = (prompt(t('save.prompt'), t('roster.newName')) || '').trim(); if (!name) return say(''); }
      const r = roster.serializeFighter(name, f, rec?.look || lookOf(), { id: rec?.id, created: rec?.created, photo: photoDataUrl(a.src) });
      if (!roster.saveCharacter(r)) return say(t('roster.noSpace'));
      render(); onChange?.(); say(rec ? t('roster.updated') : t('roster.added', { name: r.name }), true);
    } catch (e) { console.error(e); say(t('roster.badImage')); }
  }
  async function editFace(c) {
    try { const blob = await (await fetch(c.photo)).blob(); await fromFile(new File([blob], 'edit.jpg', { type: 'image/jpeg' }), c); }
    catch { say(t('roster.noPhoto')); }
  }

  $('#rosterAdd').addEventListener('click', () => $('#rosterFile').click());
  $('#rosterFile').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) fromFile(f); });
  $('#rosterClose').addEventListener('click', () => dlg.close());
  $('#rosterCam').addEventListener('click', () => onCamera?.());
  $('#rosterPhone').addEventListener('click', () => onPhone?.());
  onLangChange(() => dlg.open && render());
  return { open() { render(); dlg.showModal(); }, render, addFromFile: (file) => fromFile(file) };
}
