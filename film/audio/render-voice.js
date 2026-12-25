// Builds the narration from one recording per line:   python tools/soma.py script film/audio/render-voice.js
// Reads  film/audio/takes/n01 … n20 (.wav; also .m4a .mp3 .flac .ogg) and the times in film/timing.js. Run it again after either changes.
// Writes film/audio/voice.wav (mono, 48 kHz, 24 bit, as long as the film) and film/audio/voice.json (every word in film seconds), and notes in made.json what they were made from.
// It checks first and saves last: when a recording is missing, silent, unreadable or too long, runs into the next one, or says other words than timing.js, it stops, says why and leaves the last good voice as it was.
//
// Your own voice: save a recording of a line as film/audio/takes/n05.wav (or n05.m4a …) and run this. Any sample rate, mono or stereo, any level,
// silence around it does not matter. A file that is not .wav wins over n05.wav. Word times of such lines are estimated and marked "estimated": true.
//
// The film's own narration comes from film/audio/eleven/cut-takes.js, which writes takes/ (and overwrites what is there).
//
// What happens to a line: a few pauses are set on purpose (PAUSE below), so that key words meet the picture. Its first sound is put exactly on `at` (a breath before it stays, in front of `at`). If it does not end before `by`,
// pauses inside it are shortened first, then speech is sped up by at most 4 percent with the pitch kept. If that is not enough, the command stops
// and says how many seconds are missing. Lines are matched in loudness; a third of the natural difference is left in. The files in takes/ are never changed.
// Options (--args): {"timing":{"n14":{"at":119.8,"by":126.8}}} tries other times without touching timing.js; {"out":"out/voice/test"} saves elsewhere,
// {"takes":"folder"} reads the recordings from another folder, {"pause":{"n03":{"cortex.":0.4}}} tries other pauses than PAUSE below.
// {"draft":true} makes a voice even if it is incomplete, to listen to. It goes to out/voice/draft/ (or to "out"), never into film/audio/.
import { LINES, DURATION, CUE } from '../timing.js';
import { readWav, writeWav } from '../../engine/audio/wav.js';
import { SR, db, toDb, biquad, filter, resample, loudness, truePeak, highpass } from '../../engine/audio/dsp.js';
import { clamp } from '../../engine/math.js';
import { idOf, idAt, readMade, writeMade } from '../../engine/audio/made.js';

export const VOICE = {
  source: { provider: 'ElevenLabs', voice: 'Magellan - Deep Documentary Narrator', id: 'CJlEMfhTiz6ruIfdcWB8', model: 'eleven_v4' }, // used when takes.json does not name one
  room: 0.02,            // silence kept before the first sound, seconds
  margin: 0.07,          // a line must be over this long before its `by`, so that even its fade-out is
  gap: { sentence: 0.25, comma: 0.17, none: 0.1 }, // pauses are never made shorter than this
  squeeze: 0.96,         // shortest allowed length after speeding up (4 percent)
  loudness: -24, keep: 1 / 3, spread: 0.6, // LUFS of every line, how much of its own difference stays, and at most how much (LU)
};
/** Pauses changed on purpose so that a word meets its picture: seconds added (at most 0.7) or taken away after this word, spelled as in timing.js. They belong to the film's own narration; other ElevenLabs narrations are left as they are. */
export const PAUSE = {
  n02: { 'simple.': 0.25 }, n03: { 'cortex.': 0.7 }, n06: { 'synapses.': 0.7 }, n10: { 'chemistry.': 0.7, 'acetylcholine.': -0.1 }, n11: { 'one.': 0.7 },
  n14: { 'falter.': -0.15 }, n17: { 'reinnervation.': 0.7 }, n20: { 'here.': 0.3 },
};
/** Which word belongs to which cue. Every run prints how much later (+) or earlier (-) than its cue each word begins; on the cue to 0.6 s after it is what we want. */
export const AIM = {
  n03: { fires: 'cortexFires', spinal: 'signalReachesCord' }, n04: { in: 'signalReachesHand' }, n05: { ventral: 'hornGlows' }, n06: { synapses: 'synapsesStart', fires: 'neuronFires' },
  n10: { pulse: 'pulseArrives', vesicles: 'vesiclesFuse', receptors: 'receptorsOpen', fires: 'muscleFires' }, n11: { fires: 'unitFires', contract: 'unitContracts', close: 'handCloses' }, n13: { goes: 'tdpLeaves', clumps: 'clumps' },
  n14: { mitochondria: 'mitoFail', glia: 'gliaReact', support: 'gliaReact' }, n15: { stalls: 'stall', short: 'starve' }, n16: { withdraws: 'letGo', message: 'unanswered' }, n17: { sprouts: 'sproutStarts', reinnervation: 'rescueContracts', for: 'rescueContracts' },
  n18: { shrinks: 'atrophy', twitch: 'twitch' }, n19: { spreads: 'upperToo', upper: 'upperToo' }, n20: { person: 'stillHere', this: 'wayIn' },
};
const HOP = 96, sec = i => i * HOP / SR; // 2 ms steps
const pct = (a, u) => { const s = Float32Array.from(a).sort(); return s[Math.floor(u * (s.length - 1))]; };

/** Level in dB every 2 ms (4 ms window). */
export function level(x) {
  const y = highpass(x.slice(), 70), n = Math.floor(y.length / HOP), o = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0, a = Math.max(0, i * HOP - 48), z = Math.min(y.length, a + 192); for (let j = a; j < z; j++) s += y[j] * y[j]; o[i] = 10 * Math.log10(s / 192 + 1e-12); }
  return o;
}
/** Time of the first vocal tone at or after `from`: the wave repeats itself 70 to 350 times a second, for at least 30 ms. */
function firstVoice(x, from, loud, e) {
  const n = Math.round(1.6 * SR), a = Math.round(from * SR), y = filter(x.slice(a, a + n), [biquad('lowpass', 900), biquad('lowpass', 900)]), D = 6, z = Float32Array.from({ length: Math.floor(y.length / D) }, (_, i) => y[i * D]); let run = 0;
  for (let p = 0; p + 360 < z.length; p += 80) { let top = 0; for (let lag = 23; lag <= 114; lag++) { let s = 0, q = 1e-9, r = 1e-9; for (let i = 0; i < 240; i++) { const u = z[p + i], w = z[p + i + lag]; s += u * w; q += u * u; r += w * w; } top = Math.max(top, s / Math.sqrt(q * r)); } const t = from + p * D / SR; run = top > 0.75 && e[Math.min(e.length - 1, Math.round(t * 500) + 5)] > loud ? run + 1 : 0; if (run === 3) return t - 0.02; }
  return from;
}
/** Finds the speech in a recording: { on, off } = first and last sound, breath = start of a breath before it (or on), quiet = [[a, b], …] silent stretches inside. Seconds. null when nobody speaks in it. */
export function findSpeech(x, breaths = true) {
  const e = level(x), lit = e.filter(v => v > -110), top = pct(lit, 0.95), floor = pct(lit, 0.04), thr = Math.max(Math.min(floor + 10, top - 18), top - 40), n = e.length;
  if (top - floor < 10) return null; // hiss or hum keeps one level all the time (within 3 dB). Speech never does: the recordings of this film spread over 34 dB and more
  const solid = i => { let k = 0; for (let j = i; j < i + 25 && j < n; j++) k += e[j] > thr; return k >= 18; }, back = i => { let k = 0; for (let j = i; j > i - 15 && j >= 0; j--) k += e[j] > thr; return k >= 8; };
  let a = 0; while (a < n && !(e[a] > thr && solid(a))) a++; if (a >= n) return null; let z = n - 1; while (z > a && !(e[z] > thr && back(z))) z--;
  // A breath in front: more than 0.22 s of faint sound without a vocal tone. The line then starts after the last dip before the voice, or just before the voice.
  const breath = sec(a), v = breaths ? firstVoice(x, sec(a), top - 26, e) : 0; if (v - sec(a) > 0.22 && pct(e.slice(a, Math.round(v * 500) - 30), 0.98) < top - 12) { const i1 = Math.round(v * 500), i0 = Math.max(a, i1 - 110); let d = i0; for (let i = i0; i <= i1; i++) if (e[i] <= e[d]) d = i; const loud = pct(e.slice(a, i0 + 1), 0.7); if (e[d] < loud - 8) { while (d < i1 && e[d] < Math.max(thr, e[d - 1] - 3, loud - 8)) d++; a = d; } else a = i1 - 30; }
  const q = Math.max(Math.min(floor + 8, top - 20), top - 41), quiet = []; let s = -1; for (let i = a; i <= z; i++) { if (e[i] < q) { if (s < 0) s = i; } else if (s >= 0) { if (i - s >= 25) quiet.push([sec(s), sec(i)]); s = -1; } }
  return { on: sec(a), off: sec(z + 1), breath, quiet, thr, floor, top };
}

/** Words as shown on screen, punctuation included: words(text).join(' ') is the line again. */
export const words = t => t.trim().split(/\s+/);
const weight = w => { // rough speaking time of a word
  const b = w.toLowerCase().replace(/[^a-z0-9]/g, ''); if (/^[A-Z]{2,}(-?\d+)?/.test(w)) return 2.2 * (w.match(/[A-Z]/g).length) + 4 * (w.match(/\d/g) || []).length;
  return 0.9 + 0.34 * b.length + 1.0 * (b.replace(/e$/, '').match(/[aeiouy]+/g) || [1]).length + (/[.,:;?!]$/.test(w) ? 1.8 : 0) - (/^(a|an|the|of|to|in|at|it|is|and|or|so|as|for|its|are)$/.test(b) ? 0.9 : 0);
};
/** Word times for a recording nobody has aligned: shares the words out over the stretches of speech so that pauses fall on punctuation and lengths agree. */
export function estimateWords(text, sp) {
  const W = words(text), w = W.map(weight), P = sp.quiet.filter(q => q[1] - q[0] > 0.085), S = []; let a = sp.on; for (const [s, e] of P) { S.push([a, s]); a = e; } S.push([a, sp.off]);
  const n = W.length, m = S.length, tot = w.reduce((x, y) => x + y, 0), len = S.reduce((x, s) => x + s[1] - s[0], 0), C = [0]; w.forEach(v => C.push(C[C.length - 1] + v * len / tot)); if (m > n) return share(W, w, [[sp.on, sp.off]], [n]);
  const B = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(Infinity)), F = B.map(() => []); B[0][0] = 0;
  for (let k = 1; k <= m; k++) for (let i = k; i <= n; i++) for (let j = k - 1; j < i; j++) { const d = S[k - 1][1] - S[k - 1][0], c = B[k - 1][j] + Math.pow(C[i] - C[j] - d, 2) / (0.02 + 0.06 * d) + (i < n ? (/[.?!:]$/.test(W[i - 1]) ? 0 : /[,;]$/.test(W[i - 1]) ? 0.3 : 2.2) : 0); if (c < B[k][i]) { B[k][i] = c; F[k][i] = j; } }
  const cut = []; for (let k = m, i = n; k > 0; i = F[k][i], k--) cut.unshift(i); return share(W, w, S, cut);
}
const share = (W, w, S, cut) => { const o = []; let i = 0; S.forEach(([a, b], k) => { let t = 0, s = 0; for (let j = i; j < cut[k]; j++) t += w[j]; for (; i < cut[k]; i++) { const u = a + (b - a) * s / t; s += w[i]; o.push({ word: W[i], start: u, end: a + (b - a) * s / t }); } }); return o; };

/** Time compression that keeps the pitch (WSOLA): 32 ms pieces, each taken from where it best continues the wave before it, overlapped by half. ratio < 1 is shorter. */
export function squeeze(x, ratio) {
  const N = 1536, H = N / 2, R = 480, n = Math.round(x.length * ratio), o = new Float32Array(n + N), win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)), at = i => x[i] || 0; let prev = 0;
  for (let i = 0; i < N; i++) o[i] += at(i) * (i < H ? 1 : win[i]);
  for (let p = H; p < n; p += H) {
    const want = Math.round(p / ratio), next = prev + H; let best = want, top = -2; // `next` would continue without a seam
    const corr = (q, st) => { let a = 0, b = 1e-9, c = 1e-9; for (let i = 0; i < H; i += st) { const u = at(next + i), v = at(q + i); a += u * v; b += u * u; c += v * v; } return a / Math.sqrt(b * c); };
    if (Math.abs(next - want) <= R) { best = next; } // still close enough: simply go on
    else { for (let q = want - R; q <= want + R; q += 4) { const c = corr(q, 4); if (c > top) { top = c; best = q; } } const b0 = best; top = -2; for (let q = b0 - 4; q <= b0 + 4; q++) { const c = corr(q, 1); if (c > top) { top = c; best = q; } } }
    for (let i = 0; i < N; i++) o[p + i] += at(best + i) * win[i]; prev = best;
  }
  return o.slice(0, n);
}
/** Lengthens (+) or shortens (-) the pauses named in `P` ({ word before the pause: seconds }). Works at the quietest point between the two words, so no word and no breath is touched: longer pauses are filled
 *  with the recording's own quiet (the stillest 0.12 s or less, run forwards and backwards). Returns the new sound, its speech marks and words, and what was done. */
export function repause(x, sp, W, P = {}) {
  let y = x, S = { ...sp, quiet: sp.quiet.map(q => [...q]) }, V = W.map(w => ({ ...w })); const done = [], bad = [];
  for (const [word, want] of Object.entries(P)) {
    const i = V.findIndex(w => w.word === word); if (i < 0 || i > V.length - 2 || !want) continue; const e = level(y), low = pct(e.filter(v => v > -110), 0.95) - 30, a = Math.round((V[i].end - 0.06) * 500), z = Math.round((V[i + 1].start + 0.02) * 500); let m = a; for (let k = a; k <= z; k++) if (e[k] < e[m]) m = k;
    if (e[m] > low) { bad.push(`no quiet place after "${word}"`); continue; } let lo = m, hi = m; while (lo > a && e[lo - 1] < low) lo--; while (hi < z && e[hi + 1] < low) hi++; // the whole pause
    const c = m * HOP; let d = want, o; if (d > 0) {
      let u = m, v = m; while (u > lo && m - u < 30 && e[u - 1] < e[m] + 9) u--; while (v < hi && v - m < 30 && e[v + 1] < e[m] + 9) v++; const A = u * HOP, L = Math.max(96, (v - u) * HOP), n = Math.round(d * SR), X = Math.min(480, n >> 1), at = j => { const k = (((c - A + j) % (2 * L)) + 2 * L) % (2 * L); return y[A + (k < L ? k : 2 * L - k)] || 0; };
      o = new Float32Array(y.length + n); o.set(y.subarray(0, c)); for (let j = 0; j < n; j++) { const r = j > n - X ? (j - n + X) / X : 0; o[c + j] = at(j) * (1 - r) + (y[c - n + j] || 0) * r; } o.set(y.subarray(c), c + n);
    } else {
      const g = /[.?!]$/.test(word) ? VOICE.gap.sentence : VOICE.gap.comma, q = (hi - lo) / 500; d = -Math.max(0, Math.min(-want, q - g, q - 0.06)); const n = Math.round(-d * SR), X = Math.min(960, Math.max(2, (hi - lo) * HOP - n)), p = Math.round((lo + hi) / 2 * HOP - n / 2); if (!n) continue;
      o = new Float32Array(y.length - n); o.set(y.subarray(0, p - (X >> 1))); for (let j = 0; j < X; j++) { const t = Math.PI / 2 * (j + .5) / X, k = p - (X >> 1) + j; o[k] = y[k] * Math.cos(t) + y[k + n] * Math.sin(t); } o.set(y.subarray(p + n + X - (X >> 1)), p + X - (X >> 1));
    }
    const t = c / SR; y = o; S.off += d; S.quiet = S.quiet.map(q => (q[0] > t ? [q[0] + d, q[1] + d] : q[1] > t ? [q[0], q[1] + d] : q)); V = V.map((w, k) => k > i ? { ...w, start: w.start + d, end: w.end + d } : w); done.push(`after "${word}" ${d > 0 ? '+' : ''}${d.toFixed(2)} s (pause ${((hi - lo) / 500).toFixed(2)} → ${((hi - lo) / 500 + d).toFixed(2)} s, stillest point ${e[m].toFixed(0)} dB)`);
  }
  return { x: y, sp: S, W: V, done, bad };
}
/** Shortens a line to `slot` seconds. Returns the sound, a time map from old to new seconds, and what was done. */
export function fit(x, sp, W, slot, cfg = VOICE) {
  const len = sp.off - sp.on, cuts = []; let over = len + cfg.margin - slot, y = x, saved = 0, ratio = 1;
  if (over > 0) {
    for (const [a, b] of sp.quiet) { // how much each pause can give
      let i = W.findIndex(w => (w.start + w.end) / 2 > (a + b) / 2) - 1; if (i < 0) continue; const t = W[i].word, g = /[.?!]$/.test(t) ? cfg.gap.sentence : /[,:;]$/.test(t) ? cfg.gap.comma : cfg.gap.none, can = Math.min(b - a - 0.06, b - a - g); if (can > 0.01) cuts.push({ a, b, can });
    }
    const all = cuts.reduce((s, c) => s + c.can, 0), k = Math.min(1, over / (all || 1)), X = Math.round(0.02 * SR);
    for (const c of cuts.reverse()) { // take it out of the middle of the silence, with a 20 ms cross-fade
      const d = Math.round(c.can * k * SR), p = Math.round((c.a + c.b) / 2 * SR - d / 2), o = new Float32Array(y.length - d); c.from = p / SR; c.d = d / SR; o.set(y.subarray(0, p - X / 2)); for (let i = 0; i < X; i++) { const u = Math.PI / 2 * (i + .5) / X, j = p - X / 2 + i; o[j] = y[j] * Math.cos(u) + y[j + d] * Math.sin(u); } o.set(y.subarray(p + d + X / 2), p + X / 2); y = o; saved += c.d;
    }
    cuts.reverse(); over -= saved; if (over > 0.0005) { ratio = Math.max(cfg.squeeze, 1 - over / (len - saved)); y = squeeze(y, ratio); }
  }
  const map = t => { let s = t; for (const c of cuts) s -= clamp(t - c.from, 0, c.d); return s * ratio; };
  return { y, map, saved, ratio, pauses: cuts.map(c => [+(c.b - c.a).toFixed(2), +(c.b - c.a - c.d).toFixed(2)]), missing: Math.max(0, (sp.off - sp.on - saved) * ratio + cfg.margin - slot - 0.002) };
}
/** A short number for a file, to notice when a take was replaced. */
export const finger = b => { const u = new Uint8Array(b); let h = 2166136261; for (let i = 44; i < u.length; i += 7) { h ^= u[i]; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16) + '-' + u.length; };

const KINDS = ['m4a', 'mp3', 'flac', 'ogg', 'aac', 'wav'], plain = w => w.toLowerCase().replace(/[^a-z0-9.]|\.(?!\d)|(?<!\d)\./g, ''), said = t => words(t).map(plain).join(' '), linesOf = timing => LINES.map(({ id, at, by, text }) => ({ id, at, by, text, ...(timing?.[id] || {}) })), pausesOf = more => Object.fromEntries([...new Set([...Object.keys(PAUSE), ...Object.keys(more || {})])].map(id => [id, { ...PAUSE[id], ...more?.[id] }]));
/** The recording of a line: { x, mark, file, id, broken: files that are there but cannot be read }, or null. */
export async function getTake(dir, id) {
  const broken = []; for (const ext of KINDS) {
    const r = await fetch(`/${dir}/${id}.${ext}`); if (!r.ok) continue; const buf = await r.arrayBuffer(), mark = finger(buf); let w = null;
    if (ext === 'wav') try { w = readWav(buf); if (!w.channels[0].length) w = null; } catch { w = null; }
    if (!w) try { const d = await new OfflineAudioContext(1, 48000, SR).decodeAudioData(buf.slice(0)); w = { rate: d.sampleRate, channels: Array.from({ length: d.numberOfChannels }, (_, c) => d.getChannelData(c)) }; } catch { broken.push(`${id}.${ext}`); continue; }
    const m = new Float32Array(w.channels[0].length); for (const c of w.channels) for (let i = 0; i < m.length; i++) m[i] += c[i] / w.channels.length; return { x: resample(m, w.rate), mark, file: `${id}.${ext}`, id: await idOf(buf), broken };
  }
  return broken.length ? { x: null, broken } : null;
}
/** What voice.wav and voice.json would be made from now, for check() in engine/audio/made.js. A file that is not there is null. */
export async function voiceFrom({ takes = 'film/audio/takes', timing, pause } = {}) {
  const files = { [`${takes}/takes.json`]: await idAt(`${takes}/takes.json`) }; await Promise.all(LINES.map(async ({ id }) => { for (const ext of KINDS) { const p = `${takes}/${id}.${ext}`, n = await idAt(p); if (n || ext === 'wav') { files[p] = n; return; } } })); return { files, settings: settingsOf(linesOf(timing), pause) };
}
const settingsOf = (lines, pause) => ({ duration: DURATION, lines, voice: VOICE, pause: pausesOf(pause) });
/** Puts the recordings of these lines into the film's time. Saves nothing. Returns { out: samples, lines: for voice.json, trouble: why this voice must not go into the film, hints: worth a look, used: { file: id }, source, count }.
 *  known: takes.json. get(id): the recording of a line, see getTake. */
export async function build({ lines: L, known = {}, pause, get, takes = 'film/audio/takes', log = async () => {} }) {
  const N = Math.round(DURATION * SR), out = new Float32Array(N), lines = [], bad = [], hints = [], rows = [], used = new Map(), files = {};
  for (const l of L) {
    const t = await get(l.id); for (const b of t?.broken || []) bad.push(`${l.id}: ${b} cannot be read as sound`); if (!t?.x) { if (!t) bad.push(`${l.id}: no recording in ${takes}`); continue; } files[t.file] = t.id;
    const k = known[l.id], own = !k || k.finger !== t.mark, sp = own ? findSpeech(t.x) : k.speech; if (!sp) { bad.push(`${l.id}: ${t.file} is silent, or holds only noise`); continue; }
    const same = !own && said(k.text) === said(l.text) && k.words.length === words(l.text).length; if (!own && !same) bad.push(`${l.id}: the recording says other words than film/timing.js has now. It says: "${k.text}". Record this line again, or put the old text back`);
    let W = same ? k.words.map(([, start, end], i) => ({ word: words(l.text)[i], start, end })) : estimateWords(l.text, sp); const h = repause(t.x, sp, W, own || (same && (k.source || VOICE.source).voice === VOICE.source.voice) ? { ...PAUSE[l.id], ...pause?.[l.id] } : {}); W = h.W; hints.push(...h.bad.map(b => `${l.id}: ${b}`)); if (!own) used.set(JSON.stringify(k.source || VOICE.source), l.id);
    const f = fit(h.x, h.sp, W, l.by - l.at), on = f.map(h.sp.on), off = f.map(h.sp.off), lead = Math.min(f.map(h.sp.breath), on), from = Math.max(0, lead - VOICE.room), to = off + 0.05;
    const y = f.y.slice(Math.round(from * SR), Math.round(to * SR)), F = Math.round(Math.min(0.012, lead - from) * SR), Z = Math.round(0.04 * SR); for (let j = 0; j < F; j++) y[j] *= 0.5 - 0.5 * Math.cos(Math.PI * j / F); for (let j = 0; j < Z && j < y.length; j++) y[y.length - 1 - j] *= 0.5 - 0.5 * Math.cos(Math.PI * j / Z);
    rows.push({ l, y, start: Math.round(l.at * SR) - (Math.round(on * SR) - Math.round(from * SR)), lufs: loudness(y).integrated, f, own, off: l.at + off - on, lead: on - lead, same, file: t.file, held: h.done });
    lines.push({ id: l.id, start: +l.at.toFixed(3), end: +(l.at + off - on).toFixed(3), words: W.map(w => ({ word: w.word, start: +(l.at + f.map(w.start) - on).toFixed(3), end: +(l.at + f.map(w.end) - on).toFixed(3) })), ...(same ? {} : { estimated: true }), ...(own ? { source: 'own recording' } : {}) });
  }
  const mean = rows.reduce((s, r) => s + r.lufs, 0) / (rows.length || 1);
  for (const [i, r] of rows.entries()) {
    const g = db(VOICE.loudness - r.lufs + clamp((r.lufs - mean) * VOICE.keep, -VOICE.spread, VOICE.spread)), at = r.start; for (let j = 0; j < r.y.length; j++) if (at + j >= 0 && at + j < N) out[at + j] += r.y[j] * g;
    const { l, f } = r, nx = rows[i + 1]; if (f.missing > 0) bad.push(`${l.id}: still ${f.missing.toFixed(2)} s too long for ${l.at} to ${l.by}. Give it by: ${(l.by + f.missing).toFixed(1)}, or record it a little faster`); if (nx && r.off > nx.l.at - nx.lead) bad.push(`${l.id} runs into ${nx.l.id}`); if (r.off > DURATION) bad.push(`${l.id} runs past the end of the film`);
    await log(`${l.id}  ${l.at.toFixed(2)} → ${r.off.toFixed(2)} of ${l.by.toFixed(2)}, ${(l.by - r.off).toFixed(2)} s free, gain ${toDb(g).toFixed(1)} dB${f.saved ? `, pauses shortened by ${f.saved.toFixed(2)} s (${f.pauses.map(p => p.join('→')).join(', ')})` : ''}${f.ratio < 1 ? `, sped up ${((1 / f.ratio - 1) * 100).toFixed(1)}%` : ''}${r.own ? `, own recording ${r.file}` : ''}${r.same ? '' : ', word times estimated'}${r.held.length ? `, pauses set ${r.held.join(', ')}` : ''}`);
    const w = lines.find(o => o.id === l.id).words, late = Object.entries(AIM[l.id] || {}).map(([q, c]) => { const o = w.find(v => plain(v.word) === q); return o && `${q} ${(o.start - CUE[c] >= 0 ? '+' : '') + (o.start - CUE[c]).toFixed(2)} (${c} ${CUE[c]})`; }).filter(Boolean); if (late.length) await log(`     against the picture: ${late.join(', ')}`);
  }
  if (used.size > 1) hints.push(`the takes come from ${used.size} different voices: ${[...used.keys()].map(k => JSON.parse(k).voice).join(', ')}`);
  const tp = toDb(truePeak(out)); if (tp > -0.5) bad.push(`true peak ${tp.toFixed(1)} dBTP`); if (rows.length) await log(`narration: ${rows.length} of ${L.length} lines, ${loudness(out).integrated.toFixed(1)} LUFS, true peak ${tp.toFixed(1)} dBTP`);
  return { out, lines, trouble: bad, hints, used: files, source: used.size ? JSON.parse([...used.keys()][0]) : VOICE.source, count: rows.length };
}
export default async function ({ job, log, save }) {
  const a = job.args || {}, dir = a.out || (a.draft ? 'out/voice/draft' : 'film/audio'), takes = a.takes || 'film/audio/takes', L = linesOf(a.timing), r0 = await fetch(`/${takes}/takes.json`), known = r0.ok ? await r0.arrayBuffer() : null; let K = {}; if (known) try { K = JSON.parse(new TextDecoder().decode(known)); } catch { throw new Error(`${takes}/takes.json cannot be read. Make it again with film/audio/eleven/cut-takes.js`); }
  if (a.draft && (/^[./\\]*film\b/.test(dir) || dir.includes('..'))) throw new Error('a draft never goes into film/: leave "out" away, then it is saved in out/voice/draft/');
  const r = await build({ lines: L, known: K, pause: a.pause, takes, log, get: id => getTake(takes, id) }), before = (await readMade(dir)).voice?.from; for (const h of r.hints) await log('[warn] ' + h);
  if (!known && !a.own && before?.files?.[`${takes}/takes.json`]) r.trouble.push(`${takes}/takes.json is gone, so nobody knows what the recordings say and when. Put it back, or say "own":true if these are now all your own recordings`);
  // A recording of your own says what it says: nobody can check that here. But the same file with a new text is worth a question.
  for (const l of r.lines) { const f = Object.keys(r.used).find(f => f.startsWith(l.id + '.')), t = before?.settings?.lines?.find(q => q.id === l.id)?.text; if (l.source && t && before.files[`${takes}/${f}`] === r.used[f] && said(t) !== said(L.find(q => q.id === l.id).text)) await log(`[warn] ${l.id}: ${f} is the same recording as last time, but the text is new. Does it say the new words?`); }
  if (r.trouble.length && (!a.draft || !r.count)) throw new Error(`the voice was not saved, ${dir}/ is as it was before. What is wrong:\n${r.trouble.join('\n')}${r.count ? '\nTo listen to it as it is, add "draft":true to --args. That saves it in out/voice/draft/, not in the film.' : ''}`);
  const wav = writeWav([r.out]), json = new Blob([JSON.stringify({ source: r.source, duration: DURATION, lines: r.lines }, null, 1)], { type: 'application/json' }); await save(`${dir}/voice.wav`, wav); await save(`${dir}/voice.json`, json);
  await writeMade(save, dir, { voice: { files: { 'voice.wav': wav, 'voice.json': json }, from: { files: { ...Object.fromEntries(Object.entries(r.used).map(([f, id]) => [`${takes}/${f}`, id])), ...(known ? { [`${takes}/takes.json`]: await idOf(known) } : {}) }, settings: settingsOf(L, a.pause) }, ...(r.trouble.length ? { draft: r.trouble } : {}) } });
  await log(r.trouble.length ? `[warn] this is a draft: ${r.trouble.join('\n[warn] ')}\nMix it with: python tools/soma.py script film/audio/render-audio.js --args '{"only":["mix"],"voice":"${dir}/voice.wav","out":"out/audio/draft"}'` : 'every line fits its slot, no overlaps');
}
