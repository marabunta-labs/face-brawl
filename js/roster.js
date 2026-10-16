// Character persistence (roster) and mode logic (arcade / tournament).
// A saved character stores the high-resolution face (dataURL), the normalized
// landmarks, the skin tone and the seed: enough to rebuild the fighter
// (wounds included, at the chosen resolution) without reprocessing the photo.
import { fighterFromHi, HEAD_PX_HAIR, legacyToHi } from './face.js';

const KEY_ROSTER = 'fb-roster-v1';
const KEY_STATS = 'fb-stats-v1';

function load(key, def) { try { return JSON.parse(localStorage.getItem(key)) ?? def; } catch { return def; } }
function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch { return false; } }

// ---------- roster ----------
export function getRoster() { return load(KEY_ROSTER, []); }

/** Serializes a built fighter (buildFighter) into a storable record. */
export function serializeFighter(name, fighter, look = null, extra = {}) {
  return {
    id: extra.id || 'c' + Date.now() + Math.floor(Math.random() * 1000),
    photo: extra.photo || null, // small photo (JPEG) so the face can be re-edited
    name: (name || 'SIN NOMBRE').slice(0, 12).toUpperCase(),
    hi: fighter.hi.toDataURL('image/png'),
    lmN: fighter.lmN,
    skin: fighter.skin,
    seed: fighter.seed || 1,
    headPx: fighter.headPx || 40,
    look, // { body, outfit }: chosen body and outfit
    created: extra.created || Date.now(),
  };
}

/** Saves (or updates) a character. Returns false if localStorage is full or blocked. */
export function saveCharacter(record) {
  const roster = getRoster();
  const idx = roster.findIndex((c) => c.id === record.id);
  if (idx >= 0) roster[idx] = record; else roster.push(record);
  // reasonable limit so localStorage doesn't blow up
  while (roster.length > 20) roster.shift();
  return save(KEY_ROSTER, roster);
}

export function deleteCharacter(id) {
  const roster = getRoster().filter((c) => c.id !== id);
  save(KEY_ROSTER, roster);
  return roster;
}

export function renameCharacter(id, name) {
  const roster = getRoster(), c = roster.find((x) => x.id === id);
  if (!c) return false;
  c.name = (name || c.name).slice(0, 12).toUpperCase();
  return save(KEY_ROSTER, roster);
}

// ---------- tournament participants ----------
// With no saved selection all characters take part (up to 7).
export const TOUR_MAX = 7; // maximum Arcade rivals taken from the saved characters
/** Arcade rivals: every saved character that can be rebuilt in high resolution (up to TOUR_MAX). */
export function getTourRoster() { return getRoster().filter((c) => c.hi).slice(0, TOUR_MAX); }

/** Rebuilds a playable fighter from a saved record. */
export function hydrate(record) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let hi, lmN;
      if (record.hi) { // current format: high-resolution face
        hi = document.createElement('canvas'); hi.width = img.width; hi.height = img.height;
        hi.getContext('2d').drawImage(img, 0, 0);
        lmN = record.lmN;
      } else ({ hi, lmN } = legacyToHi(img, record.landmarks)); // old records: base sprite only
      const f = fighterFromHi(hi, lmN, { seed: record.seed || 1, headPx: record.headPx === 48 ? HEAD_PX_HAIR : record.headPx || 40 }); // 48 = hair size of older saves
      f.name = record.name;
      resolve(f);
    };
    img.onerror = () => resolve(null);
    img.src = record.hi || record.base;
  });
}

// ---------- stats / rankings ----------
const DEF_STATS = { fights: 0, wins: 0, losses: 0, arcadeBest: 0, tournamentWins: 0, ko: 0, log: [] };
export function getStats() { return { ...DEF_STATS, ...load(KEY_STATS, {}) }; }

/** Records a fight's result. result: 'win'|'loss'. */
export function recordResult({ result, mode = 'cpu', byKo = false, opponent = 'CPU' } = {}) {
  const s = getStats();
  s.fights++;
  if (result === 'win') s.wins++; else s.losses++;
  if (byKo && result === 'win') s.ko++;
  s.log.unshift({ result, mode, opponent, byKo, at: Date.now() });
  s.log = s.log.slice(0, 30);
  save(KEY_STATS, s);
  return s;
}
export function recordArcade(streak) {
  const s = getStats();
  if (streak > s.arcadeBest) { s.arcadeBest = streak; save(KEY_STATS, s); }
  return s;
}
export function recordTournamentWin() {
  const s = getStats();
  s.tournamentWins++; save(KEY_STATS, s);
  return s;
}
export function resetStats() { save(KEY_STATS, DEF_STATS); return getStats(); }

// ---------- rival generation for arcade ----------
// Names and tones for rivals if the roster is empty (colored clones).
const CPU_NAMES = ['BRUTE', 'VIPER', 'TITAN', 'GHOST', 'RAZOR', 'KAIJU', 'OMEGA', 'HEX'];
const DIFF_LADDER = ['easy', 'easy', 'normal', 'normal', 'normal', 'hard', 'hard', 'hard'];

/** Difficulty for arcade round n (0-indexed). */
export function arcadeDiff(round) { return DIFF_LADDER[Math.min(round, DIFF_LADDER.length - 1)]; }
export function arcadeName(round) { return CPU_NAMES[round % CPU_NAMES.length]; }
export const ARCADE_ROUNDS = 6;

// ---------- saved stages (photo stages the player keeps) ----------
const KEY_STAGES = 'fb-stages-v1', STAGES_MAX = 8;
export const getStages = () => load(KEY_STAGES, []);
/** record: { id?, name, img (JPEG data URL), zoom, px, py }. Returns false if the browser storage is full. */
export function saveStage(record) {
  const list = getStages().filter((s) => s.id !== record.id);
  list.push({ ...record, id: record.id || 's' + Date.now() + Math.floor(Math.random() * 1000) });
  while (list.length > STAGES_MAX) list.shift();
  return save(KEY_STAGES, list);
}
export function deleteStage(id) { return save(KEY_STAGES, getStages().filter((s) => s.id !== id)); }

// Prefabricated rivals (assets/demo-rivals): used by the Arcade while the player has no saved characters of their own.
let demoRivals = [];
export async function loadDemoRivals() {
  try { demoRivals = await (await fetch('assets/demo-rivals/rivals.json')).json(); } catch { demoRivals = []; }
  return demoRivals;
}
export const getDemoRivals = () => demoRivals;
