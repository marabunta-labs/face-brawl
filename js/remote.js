// Remote controllers: the phone scans a QR, opens pad.html and sends the buttons over WebRTC (PeerJS).
const PEER_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/+esm';
const QR_URL = 'https://cdn.jsdelivr.net/npm/qrcode@1.5.3/+esm';

export class Remote {
  /** onInput(player 0|1, action, value) · onStatus(player, connected) */
  constructor({ onInput, onStatus, onPhoto, onPhotoStatus }) {
    this.onInput = onInput;
    this.onStatus = onStatus;
    this.onPhoto = onPhoto;             // (target 'p1'|'p2'|'bg', Blob) when the phone sends a photo
    this.onPhotoStatus = onPhotoStatus; // (connected)
    this.conns = [null, null];
    this.ready = null;
    this.id = null;
  }

  init() {
    if (!this.ready) {
      this.ready = (async () => {
        const m = await import(PEER_URL);
        const Peer = m.Peer || m.default?.Peer || m.default;
        this.peer = new Peer();
        await new Promise((res, rej) => {
          this.peer.on('open', (id) => { this.id = id; res(); });
          this.peer.on('error', rej);
          setTimeout(() => rej(new Error('No answer from the connection server')), 10000);
        });
        this.peer.on('error', (e) => console.warn('peer', e));
        this.peer.on('connection', (c) => this.accept(c));
      })();
      this.ready.catch(() => (this.ready = null));
    }
    return this.ready;
  }

  /** Phone connection that only sends photos (photo.html): it doesn't take any controller's slot. */
  acceptPhoto(c) {
    const opened = () => this.onPhotoStatus?.(true);
    if (c.open) opened(); else c.on('open', opened);
    c.on('data', (m) => {
      if (!m?.img) return;
      const blob = new Blob([m.img], { type: m.type || 'image/jpeg' });
      this.onPhoto?.(m.t, blob);
      try { c.send({ ok: 1 }); } catch { /* the phone left */ }
    });
    c.on('close', () => this.onPhotoStatus?.(false));
  }

  accept(c) {
    if (c.metadata?.kind === 'photo') return this.acceptPhoto(c);
    const p = c.metadata?.p === 2 ? 1 : 0;
    const old = this.conns[p];
    this.conns[p] = c;
    if (old && old !== c) old.close();
    const opened = () => this.onStatus(p, true);
    if (c.open) opened(); else c.on('open', opened);
    c.on('data', (m) => m && typeof m.a === 'string' && this.onInput(p, m.a, m.v ? 1 : 0));
    c.on('close', () => {
      if (this.conns[p] !== c) return;
      this.conns[p] = null;
      this.onInput(p, 'reset', 0);
      this.onStatus(p, false);
    });
  }

  connected(p) { return !!this.conns[p]?.open; }

  vibrate(p, ms) { if (this.connected(p)) this.conns[p].send({ vib: ms }); }

  /** URL the phone will open. Optional host (ip:port) for when the site runs on localhost. */
  url(p, host) {
    const u = new URL('pad.html', location.href);
    if (host) u.host = host;
    u.search = `?host=${this.id}&p=${p + 1}`;
    return u.href;
  }

  /** Link to the phone's photo page; t = 'p1' | 'p2' | 'bg' (who the photo is for). */
  photoUrl(t, host) {
    const u = new URL('photo.html', location.href);
    if (host) u.host = host;
    u.search = `?host=${this.id}&t=${t}`;
    return u.href;
  }

  async drawQR(canvas, text) {
    const m = await import(QR_URL);
    const QR = m.default || m;
    await QR.toCanvas(canvas, text, { width: 200, margin: 2, color: { dark: '#1b1026', light: '#ffffff' } });
  }
}
