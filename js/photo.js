// Phone page to send a photo to the game (P1/P2 face or stage) over the same controller connection.
import { t, initI18n } from './i18n.js';
const PEER_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/+esm';
const q = new URLSearchParams(location.search);
const hostId = q.get('host'), target = ['p1', 'p2', 'bg', 'roster'].includes(q.get('t')) ? q.get('t') : 'p1';
const isFace = target !== 'bg';
const $ = (s) => document.querySelector(s);
const video = $('#video'), shot = $('#shot'), statusEl = $('#status'), snap = $('#snap');
let conn = null, stream = null;

$('#title').innerHTML = isFace ? t('photopage.titleFace', { who: target === 'roster' ? t('photopage.newChar') : target.toUpperCase() }) : t('photopage.titleBg');
$('#guide').hidden = !isFace;
const say = (t, cls = '') => { statusEl.textContent = t; statusEl.className = cls; };

async function connect() {
  if (!hostId) return say(t('padpage.badLink'), 'err');
  try {
    const m = await import(PEER_URL);
    const Peer = m.Peer || m.default?.Peer || m.default;
    const peer = new Peer();
    peer.on('error', () => say(t('padpage.noConn'), 'err'));
    peer.on('open', () => {
      conn = peer.connect(hostId, { metadata: { kind: 'photo', t: target }, reliable: true });
      conn.on('open', () => say(t(isFace ? 'photopage.okFace' : 'photopage.okBg'), 'ok'));
      conn.on('data', (d) => d?.ok && say(t('photopage.sent'), 'ok'));
      conn.on('close', () => say(t('padpage.off'), 'err'));
      setTimeout(() => !conn.open && say(t('padpage.noConn'), 'err'), 12000);
    });
  } catch { say(t('padpage.noLib'), 'err'); }
}

/** Downscales (max 1280 px, JPEG) and sends; respects EXIF orientation. */
async function send(file) {
  if (!conn?.open) return say(t('photopage.noGame'), 'err');
  say(t('photopage.sending'));
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    shot.src = URL.createObjectURL(blob); shot.hidden = false; video.hidden = true; $('#guide').hidden = true; $('#hint').hidden = true;
    conn.send({ t: target, type: 'image/jpeg', img: await blob.arrayBuffer() });
  } catch (e) { console.error(e); say(t('photopage.unreadable'), 'err'); }
}

function stopCam() { stream?.getTracks().forEach((t) => t.stop()); stream = null; video.hidden = true; }

async function live() {
  stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: isFace ? 'user' : 'environment', width: { ideal: 1280 } } });
  video.srcObject = stream; video.classList.toggle('mirror', isFace);
  video.hidden = false; shot.hidden = true; $('#hint').hidden = true; $('#guide').hidden = !isFace;
  await video.play().catch(() => {});
  snap.textContent = t('photopage.capture');
}

snap.addEventListener('click', async () => {
  if (stream) { // capture the frame (unmirrored: the game expects the photo as-is)
    const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    stopCam(); snap.textContent = t('photopage.another');
    return send(blob);
  }
  if (isSecureContext && navigator.mediaDevices?.getUserMedia) {
    try { return await live(); } catch { /* permission denied: system camera */ }
  }
  $('#native').click();
});
$('#native').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { snap.textContent = t('photopage.another'); send(f); } });
$('#gallery').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { snap.textContent = t('photopage.another'); send(f); } });
if (isFace && $('#native')) $('#native').setAttribute('capture', 'user');
else $('#native').setAttribute('capture', 'environment');
await initI18n();
$('#title').innerHTML = isFace ? t('photopage.titleFace', { who: target === 'roster' ? t('photopage.newChar') : target.toUpperCase() }) : t('photopage.titleBg');
connect();
