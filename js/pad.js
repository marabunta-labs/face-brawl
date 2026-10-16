// Controller page (phone): connects to the game and sends presses.
import { t, initI18n } from './i18n.js';
const PEER_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/+esm';
const q = new URLSearchParams(location.search);
const hostId = q.get('host'), player = q.get('p') === '2' ? 2 : 1;
const $ = (s) => document.querySelector(s);
const status = $('#status');
let conn = null;
const held = new Set();

$('#who').textContent = `P${player}`;
document.body.dataset.p = player;

function send(a, v) { if (conn?.open) conn.send({ a, v }); }

function release() { for (const a of held) send(a, 0); held.clear(); }

for (const b of document.querySelectorAll('button[data-a]')) {
  const a = b.dataset.a;
  const down = (e) => { e.preventDefault(); if (held.has(a)) return; held.add(a); b.classList.add('on'); send(a, 1); navigator.vibrate?.(12); };
  const up = (e) => { e.preventDefault(); if (!held.delete(a)) return; b.classList.remove('on'); send(a, 0); };
  b.addEventListener('pointerdown', down);
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, up);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}
addEventListener('blur', release);
document.addEventListener('visibilitychange', () => document.hidden && release());
try { navigator.wakeLock?.request('screen'); } catch { /* optional */ }

function setState(text, cls) { status.textContent = text; status.className = cls; document.body.classList.toggle('offline', cls !== 'ok'); }

async function connect() {
  if (!hostId) return setState(t('padpage.badLink'), 'err');
  setState(t('padpage.connecting'), '');
  try {
    const m = await import(PEER_URL);
    const Peer = m.Peer || m.default?.Peer || m.default;
    const peer = new Peer();
    peer.on('error', () => setState(t('padpage.noConn'), 'err'));
    peer.on('open', () => {
      conn = peer.connect(hostId, { metadata: { p: player }, reliable: true });
      conn.on('open', () => setState(t('padpage.ok'), 'ok'));
      conn.on('data', (m) => m?.vib && navigator.vibrate?.(m.vib));
      conn.on('close', () => setState(t('padpage.off'), 'err'));
      setTimeout(() => !conn.open && setState(t('padpage.noConn'), 'err'), 12000);
    });
  } catch {
    setState(t('padpage.noLib'), 'err');
  }
}
$('#retry').addEventListener('click', () => location.reload());
await initI18n();
connect();
