// Soma engine: recorded sound effects. Plays the takes listed in a bank.json the way sfx.js plays its synthesized ones.
//   await loadBank('/film/audio/eleven/sfx/bank.json');
//   const c = take('whoosh', { dur: 1.9, pitch: 1, seed: 3 });
//   mixInto(track, c.buffer, hitTime + c.offset, level * c.gain, pan);      // that is all a mixer has to do
// What comes back:
//   buffer  [left, right], 48 kHz, silent at both ends, never above 1.0
//   anchor  seconds from the start of the buffer to the moment that carries the sync: the attack, the first clear sound, the middle of a pass, the top of a swell
//   offset  seconds from the hit time to the start of the buffer. For most effects this is -anchor. Shot files start a `swell` at t and want its top at t + dur,
//           and a `whoosh` at t with its middle at t + 0.42 dur (see sfx.js), so for those two offset is lead - anchor.
//   gain    multiply by this to sit where the DESK levels of sfx.js expect an effect. Buffers are kept 6 dB lower so that sharp clicks fit under 1.0.
//   source  'bank' or 'synth' (sfx.js, used when an effect has no usable take)
// The same arguments always give the same samples. dur: a longer one stretches the body (attacks are left alone), a shorter one trims with a fade.
import { clamp, hash1, TAU } from '../math.js';
import { SR, db, copy, biquad, filter, fades, fft, highpass, mixInto, peak } from './dsp.js';
import { make, SFX } from './sfx.js';

/** Loudest 50 ms, ear-weighted, in dBFS, that every buffer has. sfx.js uses the same ruler at -14. */
export const LEVEL = -20;
export const GAIN = db(-14 - LEVEL);
const CEILING = 0.97, S = x => Math.round(x * SR);
let current = null;

// ---- small tools -----------------------------------------------------------------------------
const ear = b => filter(copy(b), [biquad('highshelf', 1500, 0.7, 4), biquad('highpass', 70)]);
/** Loudest 50 ms, ear-weighted, dBFS. */
export function level(b) {
  const w = ear(b), n = w[0].length, W = S(0.05), H = S(0.001); let e = 0, m = 1e-14; const p = i => (i < n ? w[0][i] ** 2 + w[1][i] ** 2 : 0);
  for (let i = 0; i < W; i++) e += p(i); m = Math.max(m, e); for (let i = 0; i + W < n + H; i += H) { for (let j = i; j < i + H; j++) e += p(j + W) - p(j); if (e > m) m = e; } return 10 * Math.log10(m / (2 * W));
}
/** Half of the energy (ear-weighted) is behind this moment, seconds. */
function middle(b) { const w = ear(b), n = w[0].length; let s = 0, a = 0, i = 0; const p = i => w[0][i] ** 2 + w[1][i] ** 2; for (let j = 0; j < n; j++) s += p(j); while (i < n && (a += p(i)) < s / 2) i++; return i / SR; }
const HALF = 24, STEPS = 512; let sinc = null;
/** Play a clip `ratio` times faster (and higher). 48-tap windowed sinc, low-passed when going up, so nothing folds back. */
export function varispeed(b, ratio) {
  if (Math.abs(ratio - 1) < 1e-6) return b;
  sinc ||= Float64Array.from({ length: HALF * STEPS + 2 }, (_, i) => { const x = i / STEPS, u = Math.PI * x; return x >= HALF ? 0 : (x ? Math.sin(u) / u : 1) * (0.42 + 0.5 * Math.cos(u / HALF) + 0.08 * Math.cos(2 * u / HALF)); }); // Blackman window
  const c = 0.95 * Math.min(1, 1 / ratio), W = HALF / c, n = b[0].length, m = Math.max(1, Math.floor((n - 1) / ratio) + 1);
  return b.map(x => { const o = new Float32Array(m); for (let i = 0; i < m; i++) { const p = i * ratio, z = Math.min(n - 1, Math.floor(p + W)); let s = 0; for (let j = Math.max(0, Math.ceil(p - W)); j <= z; j++) { const q = Math.abs(p - j) * c * STEPS, k = q | 0; s += x[j] * (sinc[k] + (sinc[k + 1] - sinc[k]) * (q - k)); } o[i] = s * c; } return o; });
}
/** Slow outline of a clip (about 50 ms), never closer to zero than 50 dB under its top. */
function outline(b) {
  const n = b[0].length, w = S(0.025); let a = new Float64Array(n); for (let i = 0; i < n; i++) a[i] = (b[0][i] ** 2 + b[1][i] ** 2) / 2;
  for (let k = 0; k < 2; k++) { const o = new Float64Array(n); let s = 0, c = 0; for (let i = 0; i < Math.min(n, w >> 1); i++) { s += a[i]; c++; } for (let i = 0; i < n; i++) { const r = i + (w >> 1), l = i - (w >> 1) - 1; if (r < n) { s += a[r]; c++; } if (l >= 0) { s -= a[l]; c--; } o[i] = Math.max(0, s) / c; } a = o; }
  let m = 0; for (const v of a) if (v > m) m = v; const f = m * 1e-5; return Float32Array.from(a, v => Math.sqrt(v + f));
}
/** Stretch by overlap-add. map = [[outSample, inSample], ...] with straight lines between; where a line runs at 1:1 the samples pass through untouched.
 *  Each new piece is placed where it fits the old one best, and the cross-fade is corrected for how alike the two are, so neither tones nor noise dip at the joints.
 *  A piece runs ahead of the map until the next joint; its level is corrected for that (at most 3 dB), so rises and falls do not turn into steps. Piece lengths vary, so no buzz builds up. */
export function stretch(b, map, seed = 1) {
  const len = map[map.length - 1][0], n = b[0].length, E = outline(b), M = Float32Array.from(b[0], (v, i) => (v + b[1][i]) / 2 / E[i]), out = [new Float32Array(len), new Float32Array(len)], X = S(0.026), R = S(0.014), D = 4; let k = 1;
  const at = t => { while (k < map.length - 1 && t > map[k][0]) k++; while (k > 1 && t < map[k - 1][0]) k--; const [a, x] = map[k - 1], [c, y] = map[k]; return x + (y - x) * (t - a) / Math.max(1, c - a); };
  const like = (p, q, d) => { let s = 0, u = 1e-9, v = 1e-9; for (let i = 0; i < X; i += d) { const f = M[p + i] || 0, g = M[q + i] || 0; s += f * g; u += f * f; v += g * g; } return s / Math.sqrt(u * v); };
  const even = (i, j) => (j < 0 || j >= n ? 0 : clamp(E[clamp(Math.round(at(i)), 0, n - 1)] / E[j], 0.708, 1.413)); // level the map asks for at output sample i, against the level at the source sample j
  let o = 0, p = Math.round(at(0)), piece = 0;
  while (o < len) {
    const L = S(0.045 + 0.04 * hash1(seed * 13.7 + piece++ * 3.1)), z = Math.min(len, o + L); for (let i = o; i < z; i++) { const j = p + i - o, g = even(i, j); if (g) for (let c = 0; c < 2; c++) out[c][i] = g * b[c][j]; } if (z >= len) break;
    const next = p + L, last = n - 1 - Math.min(S(0.085) + X, len - z), want = Math.min(Math.round(at(z)), last); let q = next; // last: a piece from here still has source under it until its next joint
    if (Math.abs(want - next) > 1) {
      const lo = Math.max(0, want - R), hi = Math.min(n - X - 1, want + R, Math.max(last, lo)); if (hi > lo) { let best = -9; for (let j = lo; j <= hi; j += D) { const v = like(next, j, D); if (v > best) { best = v; q = j; } } const c = q; best = -9; for (let j = Math.max(lo, c - D); j <= Math.min(hi, c + D); j++) { const v = like(next, j, 1); if (v > best) { best = v; q = j; } } }
      if (q !== next) { const r = clamp(like(next, q, 1), 0, 1), e = Math.min(len, z + X); for (let i = z; i < e; i++) { const w = 0.5 - 0.5 * Math.cos(Math.PI * (i - z) / X), v = 1 - w, g = 1 / Math.sqrt(v * v + w * w + 2 * v * w * r), f = next + i - z, h = q + i - z, a = g * v * even(i, f), d = g * w * even(i, h); for (let c = 0; c < 2; c++) out[c][i] = a * (b[c][f] || 0) + d * (b[c][h] || 0); } o = e; p = q + X; continue; }
    }
    o = z; p = q;
  }
  return out;
}

// ---- the rulers ------------------------------------------------------------------------------
// Every anchor in a bank.json was measured with these; the renderer and the tests use them again on the finished buffers.
// They work on the ear-weighted instantaneous envelope (analytic signal), so a 45 Hz thump and an 8 kHz tick are timed the same way: no wobble at the wave's own rate.
/** Power envelope of both channels, smoothed over `win` seconds (Hann), one value per sample. */
export function envelopeOf(b, win = 0.003) {
  const n = b[0].length; let N = 1; while (N < n + 2048) N <<= 1; const e = new Float64Array(n);
  for (const c of ear(b)) { const re = new Float64Array(N), im = new Float64Array(N); re.set(c); fft(re, im); for (let i = 1; i < N; i++) { const g = i < N / 2 ? 2 : i === N / 2 ? 1 : 0; re[i] *= g; im[i] *= g; } for (let i = 0; i < N; i++) im[i] = -im[i]; fft(re, im); for (let i = 0; i < n; i++) e[i] += (re[i] ** 2 + im[i] ** 2) / N / N / 4; }
  // Two running means make a triangle, close enough to Hann and exact in time.
  const w = Math.max(1, Math.round(win * SR / 2)), run = a => { const o = new Float64Array(n); let s = 0; for (let i = 0; i < n; i++) { s += a[i] - (i >= w ? a[i - w] : 0); o[i] = Math.max(0, s) / w; } return o; }, o = run(run(e)), z = new Float64Array(n); for (let i = 0; i < n; i++) z[i] = o[Math.min(n - 1, i + w - 1)]; return z;
}
const span = (e, from, to) => [Math.max(0, Math.round(from * SR)), Math.min(e.length, Math.round((to ?? 1e9) * SR))];
const top = (e, a, z) => { let m = a; for (let i = a; i < z; i++) if (e[i] > e[m]) m = i; return m; };
/** Attack: where the envelope passes half (-6 dB) on its way to the first peak that comes within 3 dB of the loudest one in the window. */
export function attackOf(b, from = 0, to = null, near = 3) { const e = envelopeOf(b), [a, z] = span(e, from, to), m = top(e, a, z), lim = e[m] * 10 ** (-near / 10); let p = a; while (p < m && !(e[p] >= lim && e[p] >= e[p + 1])) p++; let i = p; while (i > a && e[i - 1] > e[p] / 4) i--; return i / SR; }
/** First moment the smoothed level comes within `under` dB of the top. For sounds that fade in. */
export function firstOf(b, under = 20, from = 0, win = 0.03) { const e = envelopeOf(b, win), [a, z] = span(e, from), m = e[top(e, a, z)] * 10 ** (-under / 10); let i = a; while (i < z && e[i] < m) i++; return i / SR; }
/** Last moment within `under` dB of the top. */
export function lastOf(b, under = 26, from = 0, to = null, win = 0.03) { const e = envelopeOf(b, win), [a, z] = span(e, from, to), m = e[top(e, a, z)] * 10 ** (-under / 10); let i = z - 1; while (i > a && e[i] < m) i--; return i / SR; }
/** Middle of a pass: half of the energy is behind it. */
export function middleOf(b) { const e = envelopeOf(b, 0.03); let s = 0; for (const v of e) s += v; let a = 0, i = 0; while (i < e.length && (a += e[i]) < s / 2) i++; return i / SR; }
/** Crest of a swell: the last moment the 160 ms level is within 1 dB of its highest value, just before it lets go. That is what an event has to meet. */
export function crestOf(b) { const e = envelopeOf(b, 0.16), m = e[top(e, 0, e.length)] * 10 ** -0.1; let j = e.length - 1; while (e[j] < m) j--; return j / SR; }
/** The ruler of an effect. */
export const anchorOf = (b, rule) => (rule === 'attack' ? attackOf(b) : rule === 'first' ? firstOf(b) : rule === 'middle' ? middleOf(b) : crestOf(b));

// ---- the bank --------------------------------------------------------------------------------
/** One take, cleaned as its entry says: rumble cut, polarity, trimmed. Times become relative to the trimmed clip. */
export function prepare(raw, t) {
  const b = highpass(copy(raw), t.cut || 24); if (t.flip) for (let i = 0; i < b[1].length; i++) b[1][i] = -b[1][i];
  const a = S(t.start), z = Math.min(b[0].length, S(t.end)), c = b.map(x => x.slice(a, z)); for (const x of c) for (let i = 0; i < x.length; i++) x[i] *= t.gain ?? 1;
  return { buf: c, anchor: t.anchor - t.start, body: (t.body || [t.anchor, t.end]).map(v => v - t.start), fin: t.fin || 0.002, note: t.note ?? null, near: t.near ?? 3, file: t.file };
}
async function decode(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); const a = await new OfflineAudioContext(2, SR, SR).decodeAudioData(await r.arrayBuffer()); return [a.getChannelData(0).slice(), a.getChannelData(a.numberOfChannels > 1 ? 1 : 0).slice()]; }
/** Read a bank and decode the takes marked `use`. Afterwards take() plays them. Returns the bank: { names, effects, take, missing }, or null when the json is not there: then use the code-made effects of sfx.js. A json that is there but broken is an error. */
export async function loadBank(url = '/film/audio/eleven/sfx/bank.json') {
  const base = new URL(url, location.href), r = await fetch(base); if (r.status === 404) return current = null; if (!r.ok) throw new Error(`sound bank ${url}: HTTP ${r.status}`); const J = await r.json(), effects = {}, missing = [], raw = new Map();
  const file = f => { if (!raw.has(f)) raw.set(f, decode(new URL(f, base))); return raw.get(f); };
  for (const [name, e] of Object.entries(J)) { if (name[0] === '_') continue; const ok = []; for (const t of e.takes.filter(t => t.use)) try { ok.push(prepare(await file(t.file), t)); } catch (x) { missing.push(`${name}: ${t.file} (${x.message})`); } if (ok.length) effects[name] = { ...e, takes: ok }; else missing.push(`${name}: no usable take`); }
  current = { names: Object.keys(effects), effects, missing, take }; return current;
}

/** One effect, ready to mix. opts: dur seconds · pitch ratio · seed · tune: MIDI → nearest note of the chord (only takes with a clear note follow it, by at most 3 semitones). */
export function take(name, { dur, pitch = 1, seed = 1, tune } = {}) {
  const e = current?.effects[name]; if (!e) return synth(name, { dur, pitch, seed, tune });
  const n = e.takes.length, h = k => hash1(seed * 7.13 + k * 31.7 + name.length), t = e.takes[(((Math.round(seed) - 1) % n) + n) % n]; let ratio = pitch * (1 + (e.vary || 0) * (2 * h(1) - 1));
  if (tune && t.note !== null) { const m = t.note + 12 * Math.log2(pitch), d = tune(m) - m; ratio = Math.abs(d) <= 3 ? pitch * 2 ** (d / 12) : ratio; }
  let b = varispeed(t.buf, ratio); if (b === t.buf) b = copy(b); // never touch the stored take
  let A = t.anchor / ratio, [B0, B1] = t.body.map(v => v / ratio); const all = b[0].length / SR, D = dur ?? e.dur ?? null, swap = h(2) > 0.5; let fin = t.fin, fout = clamp((all - A) * 0.3, 0.01, 0.25);
  if (e.fit === 'pair') { // heartbeat: the same thump twice, `dur` apart, the second softer and a little lower
    const gap = D ?? 0.29, c = varispeed(b, 0.93), o = [0, 1].map(() => new Float32Array(Math.max(b[0].length, S(gap) + c[0].length))); fades(c, 0.004, fout); fades(b, fin, fout); mixInto(o, b); mixInto(o, c, gap + A - A / 0.93, e.second ?? 0.62); b = o;
  } else if (D !== null) {
    const lead = (e.lead || 0) * D, pre = A - B0, post = B1 - A, before = e.lead ? lead : pre, after = e.fit === 'rise' ? post : D - lead; // how long the parts before and after the anchor should last
    if (e.fit !== 'cut') { // longer: stretch the body. The first 60 ms after an attack stay as they are.
      const keep = e.lead ? 0 : Math.min(0.06, post * 0.3), map = [[0, 0]], add = (o, i) => { const l = map[map.length - 1]; if (S(o) > l[0]) map.push([S(o), S(i)]); }, up = Math.max(pre, before), down = Math.max(post, after), a = B0 + up;
      if (up > pre * 1.04 || down > post * 1.04) { add(B0, B0); add(a, A); add(a + keep, A + keep); add(a + down, B1); add(a + down + all - B1, all); b = stretch(b, map, seed); A = a; B1 = a + down; }
    }
    // shorter: trim with long fades, so it still sounds like a whole gesture
    let from = 0, to = b[0].length / SR; if (e.lead && before < A - 0.02 && before < pre) { from = Math.max(0, A - before - 0.1 * before); fin = before * 0.7; } if (A + after < B1 - 0.02 && e.fit !== 'rise') { to = Math.min(to, A + after + 0.12 * D); fout = Math.max(0.01, (to - A) * 0.45); }
    if (from > 0 || to < b[0].length / SR) { b = b.map(c => c.slice(S(from), S(to))); A -= S(from) / SR; }
  }
  if (swap) b = [b[1], b[0]];
  if (e.fit !== 'pair') fades(b, Math.min(fin, Math.max(0.0015, e.lead ? 9 : A + 0.002)), fout); else fades(b, 0.001, 0.01);
  if (e.fit === 'rise') for (const c of b) for (let i = 0, n = S(A); i < n; i++) c[i] *= db(-12 * (1 - (i / n) ** 2)); // the takes hover near their top; this makes them climb all the way to the event, as the synthesized one does
  if (e.rule === 'middle') A = middle(b); // a stretched pass leans a little differently, so ask again
  const g = db(LEVEL - level(b)), p = peak(b) * g, k = p > CEILING ? g * CEILING / p : g; for (const c of b) for (let i = 0; i < c.length; i++) c[i] *= k;
  return { buffer: b, anchor: A, offset: (e.lead || 0) * (D ?? 0) - A, gain: GAIN, source: 'bank', file: t.file, capped: p > CEILING ? 20 * Math.log10(p / CEILING) : 0 };
}
/** The synthesized version in the same clothes. It starts at the hit time, as sfx.js promises. */
function synth(name, o) {
  if (!SFX[name]) throw new Error(`no sound effect "${name}"`); const opts = {}; for (const k in o) if (o[k] !== undefined) opts[k] = o[k]; const b = make(name, opts), g = 1 / GAIN, c = b.map(x => x.map(v => v * g)), p = peak(c); if (p > CEILING) for (const x of c) for (let i = 0; i < x.length; i++) x[i] *= CEILING / p;
  return { buffer: c, anchor: name === 'swell' ? o.dur ?? 2 : name === 'whoosh' ? 0.42 * (o.dur ?? 1.6) : 0, offset: 0, gain: GAIN, source: 'synth', file: null, capped: 0 };
}
