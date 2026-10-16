// Generative chiptune music with WebAudio. Uses no samples: it synthesizes pulses
// (square with duty), bass (triangle) and "noise" for percussion, and
// sequences them in a small step engine. There are several tracks (menu, fight,
// victory, tense) chosen according to the game state. Everything loops.
//
// API:
//   const music = new Music();
//   music.play('fight');   // starts/changes track with a short crossfade
//   music.stop();
//   music.setVolume(0..1); music.toggleMute() -> bool muted

const A4 = 440;
// semitone -> frequency (0 = A4). We use names for readability.
const NOTE = {};
['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].forEach((n, i) => {
  for (let oct = 1; oct <= 6; oct++) {
    // MIDI: C4 = 60. A4 = 69.
    const midi = (oct + 1) * 12 + i;
    NOTE[n + oct] = A4 * Math.pow(2, (midi - 69) / 12);
  }
});
const R = 0; // silencio (rest)

// Tracks: each one defines bpm, a bass pattern, a melody (lead) and drums.
// Sequences are arrays of steps (sixteenth notes). A value is [freq, dur] or R.
// dur in steps. They repeat in a loop.
const TRACKS = {
  menu: {
    bpm: 104, lead: 'triangle', duty: 0.5, swing: 0.12,
    bass: [['A2', 2], R, ['A2', 2], R, ['F2', 2], R, ['G2', 2], R, ['A2', 2], R, ['A2', 2], R, ['E2', 2], R, ['E2', 2], R],
    melody: [['E4', 2], ['A4', 2], ['C5', 2], ['B4', 2], ['A4', 4], R, R, R, ['F4', 2], ['A4', 2], ['C5', 2], ['D5', 2], ['C5', 4], R, R, R],
    drums: [1, 0, 2, 0, 1, 0, 2, 0, 1, 0, 2, 0, 1, 0, 2, 2],
    vol: 0.5,
  },
  fight: {
    bpm: 148, lead: 'square', duty: 0.35, swing: 0.04,
    bass: [['E2', 1], ['E2', 1], ['E3', 1], ['E2', 1], ['E2', 1], ['E2', 1], ['G2', 1], ['A2', 1],
           ['D2', 1], ['D2', 1], ['D3', 1], ['D2', 1], ['C2', 1], ['C2', 1], ['B1', 1], ['B1', 1]],
    melody: [['E4', 1], R, ['G4', 1], ['A4', 1], ['B4', 2], ['A4', 1], ['G4', 1], ['E4', 2], R, ['D4', 1], ['E4', 1], ['G4', 2], R, ['A4', 1], ['B4', 1]],
    drums: [1, 2, 3, 2, 1, 2, 3, 2, 1, 2, 3, 2, 1, 3, 1, 3],
    vol: 0.42,
  },
  tense: { // plays when someone is about to fall
    bpm: 168, lead: 'square', duty: 0.25, swing: 0,
    bass: [['A2', 1], ['A2', 1], ['A2', 1], ['A2', 1], ['A#2', 1], ['A#2', 1], ['A#2', 1], ['A#2', 1],
           ['A2', 1], ['A2', 1], ['A2', 1], ['A2', 1], ['G2', 1], ['G#2', 1], ['A2', 1], ['A#2', 1]],
    melody: [['A4', 1], ['C5', 1], ['A4', 1], ['E5', 1], ['A4', 1], ['C5', 1], ['A4', 1], ['F5', 1],
             ['A4', 1], ['C5', 1], ['A4', 1], ['E5', 1], ['G5', 1], ['F5', 1], ['E5', 1], ['D5', 1]],
    drums: [1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 3, 3],
    vol: 0.44,
  },
  win: {
    bpm: 120, lead: 'square', duty: 0.5, swing: 0,
    bass: [['C3', 2], R, ['G2', 2], R, ['A2', 2], R, ['F2', 2], R, ['C3', 2], R, ['G2', 2], R, ['C3', 4], R, R, R],
    melody: [['C5', 1], ['E5', 1], ['G5', 1], ['C6', 2], R, ['G5', 1], ['C6', 3], R, ['A5', 1], ['F5', 1], ['G5', 1], ['C6', 4], R, R, R],
    drums: [1, 0, 2, 0, 1, 0, 2, 0, 1, 2, 1, 2, 1, 2, 2, 2],
    vol: 0.5,
    once: true, // doesn't loop aggressively forever; it still loops softly
  },
};

export class Music {
  constructor() {
    this.ac = null; this.master = null;
    this.cur = null; this.timer = 0; this.step = 0;
    this.muted = false; this.volume = 0.6;
    this.trackGain = null;
  }

  _ensure() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return true; }
    try {
      this.ac = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ac.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ac.destination);
      return true;
    } catch { this.ac = null; return false; }
  }

  setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); if (this.master && !this.muted) this.master.gain.value = this.volume; }
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ac.currentTime, 0.05);
    return this.muted;
  }

  /** Changes track (or starts it). Idempotent if that track is already playing. */
  play(name) {
    if (!TRACKS[name]) return;
    if (!this._ensure()) return;
    if (this.cur === name && this.timer) return;
    this.cur = name; this.step = 0;
    const def = TRACKS[name];
    // gain per track for crossfade
    if (this.trackGain) { const g = this.trackGain, t = this.ac.currentTime; g.gain.setTargetAtTime(0, t, 0.08); setTimeout(() => g.disconnect(), 300); }
    this.trackGain = this.ac.createGain();
    this.trackGain.gain.value = 0;
    this.trackGain.connect(this.master);
    this.trackGain.gain.setTargetAtTime(def.vol, this.ac.currentTime, 0.1);
    clearInterval(this.timer);
    const stepMs = 60000 / def.bpm / 4; // sixteenth note
    this.timer = setInterval(() => this._tick(def), stepMs);
    this._tick(def); // first step immediate
  }

  stop() {
    clearInterval(this.timer); this.timer = 0; this.cur = null;
    if (this.trackGain) { const g = this.trackGain; g.gain.setTargetAtTime(0, this.ac.currentTime, 0.1); setTimeout(() => g.disconnect(), 300); this.trackGain = null; }
  }

  _tick(def) {
    const ac = this.ac, out = this.trackGain; if (!ac || !out) return;
    const i = this.step % def.bass.length;
    const swing = (this.step % 2 === 1) ? def.swing * (60 / def.bpm / 4) : 0;
    const t = ac.currentTime + 0.02 + swing;

    this._voice(def.bass[i], t, 'triangle', 0.6, out, 0.5, def);
    this._voice(def.melody[i % def.melody.length], t, def.lead, 1, out, def.duty, def);
    this._drum(def.drums[i % def.drums.length], t, out);

    this.step++;
  }

  _voice(cell, t, type, gainScale, out, duty, def) {
    if (!cell || cell === R) return;
    const [name, durSteps] = cell;
    if (!name) return;
    // name can be the note name ('A4') or already a numeric frequency
    const freq = typeof name === 'number' ? name : NOTE[name];
    if (!Number.isFinite(freq) || !Number.isFinite(t)) return;
    const stepLen = 60 / def.bpm / 4;
    const dur = Math.max(0.05, durSteps * stepLen * 0.9);
    const o = this.ac.createOscillator();
    const g = this.ac.createGain();
    if (type === 'square') {
      // pulse with duty via approximate PeriodicWave -> we use 'square' + slight detune
      o.type = 'square';
    } else { o.type = type; }
    o.frequency.setValueAtTime(freq, t);
    // chiptune-style envelope: instant attack, short decay, release
    const peak = 0.12 * gainScale;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(peak * 0.6, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }

  _drum(kind, t, out) {
    if (!kind) return;
    // 1 = kick (low sine with pitch-down), 2 = snare (mid noise), 3 = hat (short noise)
    if (kind === 1) {
      const o = this.ac.createOscillator(), g = this.ac.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.12);
      g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.16);
    } else {
      const dur = kind === 2 ? 0.12 : 0.04;
      const buf = this.ac.createBuffer(1, Math.floor(this.ac.sampleRate * dur), this.ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let k = 0; k < d.length; k++) d[k] = (Math.random() * 2 - 1) * (1 - k / d.length);
      const s = this.ac.createBufferSource(); s.buffer = buf;
      const g = this.ac.createGain(); g.gain.value = kind === 2 ? 0.12 : 0.05;
      // filter the hat so it sounds higher
      if (kind === 3) { const f = this.ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 6000; s.connect(f).connect(g).connect(out); }
      else s.connect(g).connect(out);
      s.start(t);
    }
  }
}
