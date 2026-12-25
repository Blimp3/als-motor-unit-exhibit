// Soma engine: the mixing desk. The narration comes first: music and effects make room for it, smoothly, only as far as needed. Then the whole programme is brought to its loudness.
//   const r = await mixdown({ music, sfx, voice, log });      // stereo at 48 kHz; voice as readWav returns it, or null
// Everything is worked out from the sounds themselves. Nothing here knows the film, so another narration needs no new settings.
import { clamp, lerp, smooth } from '../math.js';
import { SR, stereo, db, toDb, gain, copy, mixInto, biquad, filter, highpass, gainTrace, applyGain, deEss, reverbFx, loudness, truePeak, limit, envelope, resample, dcBlock, width, drawSpectrogram, drawWave } from './dsp.js';

/** The one small room that effects and voice share, so they seem to be in the same place. */
export const ROOM = { t60: 1.5, size: .7, pre: .012, hi: .4, damp: 3600, seed: 31, cut: 140 };
/** Everything you may want to turn, in one place. */
export const MIX = {
  target: -14, ceiling: -1.2,         // loudness of the finished film (LUFS) and its highest true peak (dBTP; -1.2 leaves the video's sound compression some air)
  voice: {
    level: -13.4,                     // loudness of the narration itself, LUFS. It carries the programme, so this sits close to the target
    cutBelow: 58,                     // Hz. Rumble only: the voice's own low tone begins near 80
    turn: [200, .7],                  // all-pass filter, Hz and width: evens out the lopsided wave of a deep voice, so peaks shrink without any compression. Changes no level at any pitch
    ride: { over: .9, share: .3, up: 3, down: 1.5 }, // a slow hand on the voice: soft endings come up, loud openings down, by `share` of their distance from the usual level, at most up / down dB
    press: { threshold: -20, ratio: 2, knee: 12, attack: .015, release: .22, window: .015 }, // light compressor
    ess: { f: 6800, q: .8, threshold: -30, ratio: 3, range: 6 },                            // softens only the sharpest S sounds, by at most `range` dB
    burst: { above: 3, most: 3, over: .6, back: .5 }, // a first word that bursts out: what is more than `above` dB louder than the voice usually is (averaged over `over` seconds) comes down by the excess, at most `most` dB, and returns over `back` seconds
    ends: { share: .3, most: 3, into: .25, out: .12 }, // the last sounds of a phrase (see words.end) come up by `share` of what they are softer than usual, at most `most` dB, within `into` seconds, and `out` seconds after the word all is as before
    peak: -1.6,                       // the voice's own limiter, dBTP, so that a loud syllable never pushes the music down in the last step
    room: -27,                        // the shared room around the voice, dB under the voice. null = none
  },
  music: 3, sfx: 3,                    // faders, dB
  // One loudspeaker (phone, tablet) plays left and right added together, and what is opposite in the two vanishes. No band of music or effects loses more than `most` dB there: where it would, the middle comes up (at most `lift` dB) and the sides go down, so that in stereo the level stays. near: averaged over so many seconds.
  mono: { most: 2.5, lift: 3, near: .4 },
  cross: [180, 900, 3000],            // Hz: borders of the bands in which music and effects make room: low tone, body, words, S sounds and air
  // While someone speaks, whatever comes closer than `margin` dB to the voice in its band is turned down by `share` of the excess, so loud scenes stay a little louder than quiet ones.
  // The voice's level: its usual one, or up to `soft` dB less where it is softer (averaged over `near` seconds). most: not turned down further by this rule. tilt: bands may differ by this much. over: how long the bed's level is averaged (s). hold: the deepest value within this many seconds before and after counts, so a short sound is turned down as a whole and keeps its shape.
  // into / out: how long the fader takes before and after speech (s). rest: a pause of rest[0] seconds or less keeps the bed down, one of rest[1] or more lets it come back fully. rate: the fader never moves faster than this (dB per second); it leaves earlier and comes back later instead. calm: it does not come up for less than so many seconds, but stays down.
  underMusic: { margin: [9, 16, 15, 14], share: .8, soft: 7, near: 3.2, most: 14, tilt: 4, over: 3, hold: 0, into: 1.1, out: 1.2, rest: [1, 3], rate: 16 },
  // The bed's level above is an average over seconds, so one plucked note can still land on a soft word. Each such word gets its own dip in the music and in the effects: least = dB that every word keeps over each of them (300 to 3500 Hz), most = deepest dip, into / out = seconds before and after the word, calm = as above.
  // end: a voice sinks at the end of a phrase, and a strong vowel hides that in the average of the word. So the last `last` seconds that can be heard (not more than `quiet` dB under the voice's usual level) of a word before a pause of `pause` seconds or more are held `least` dB over music and over effects as well.
  // rise: where the story wants the music to be heard rising (`front`), it comes back this much sooner after a phrase: out and calm in seconds. Everywhere else that would make the music jump up and down in short pauses.
  words: { least: 8, most: 6, into: .8, out: 1, calm: 1.6, end: { last: .12, quiet: 20, pause: .08, least: 7, most: 10, into: 1.2, out: 1 }, rise: { out: .3, calm: .4 } },
  underSfx: { margin: [-4, 9, 8, 7], share: 1, soft: 6, near: .7, most: 14, tilt: 6, over: .3, hold: .5, into: .4, out: .6, rest: [.6, 2.4], rate: 24, calm: 1.2 },
};
const HOP = SR / 100, frames = n => Math.ceil(n / HOP) + 1, dbp = p => 10 * Math.log10(p + 1e-14);
const channel = (w, n) => { const m = new Float32Array(n), C = w.channels.map(c => resample(c, w.rate)); for (const c of C) for (let i = 0; i < Math.min(n, c.length); i++) m[i] += c[i] / C.length; return m; };
/** Mean power of every 10 ms, averaged over the channels. */
export function power(b) { const n = b[0].length, o = new Float64Array(frames(n)); for (const c of b) for (let i = 0; i < n; i++) o[(i / HOP) | 0] += c[i] * c[i]; for (let i = 0; i < o.length; i++) o[i] /= HOP * b.length; return o; }
/** Average over about `sec` seconds around each moment (two running means, so it moves without corners). */
function around(a, sec, signed = false) { const w = Math.max(1, Math.round(sec * 50)) | 1, h = w >> 1; for (let k = 0; k < 2; k++) { const o = new Float64Array(a.length); let s = 0; for (let i = -h; i < a.length; i++) { s += a[i + h] ?? 0; if (i - h - 1 >= 0) s -= a[i - h - 1]; if (i >= 0) o[i] = (signed ? s : Math.max(0, s)) / w; } a = o; } return a; }
/** The highest value within h steps before and after each moment. */
const highest = (a, h) => a.map((_, i) => { let m = -Infinity; for (let j = Math.max(0, i - h); j <= Math.min(a.length - 1, i + h); j++) if (a[j] > m) m = a[j]; return m; });
/** 1 for every 10 ms that lies in one of the stretches R. */
const mask = (R, n) => { const m = new Uint8Array(n); for (const [a, z] of R) for (let i = Math.max(0, Math.round(a * 100)); i < Math.min(n, z * 100); i++) m[i] = 1; return m; };
/** Level of a voice (mean powers): usual = over all speech; level[i] = around that moment, counting speech only, so pauses do not make it drop. Far from speech it is the usual one. */
function local(p, inside, sec) { let s = 0, m = 0; for (let i = 0; i < p.length; i++) if (inside[i]) { s += p[i]; m++; } const usual = s / Math.max(1, m), A = around(p.map((v, i) => (inside[i] ? v : 0)), sec), W = around(Float64Array.from(inside), sec); return { usual, level: A.map((v, i) => (v + usual * .02) / (W[i] + .02)) }; }
/** A fader curve that never moves faster than `rate` dB per second and is nowhere higher than d. In place. */
const glide = (d, rate) => { const s = rate / 100; for (let i = 1; i < d.length; i++) d[i] = Math.min(d[i], d[i - 1] + s); for (let i = d.length - 2; i >= 0; i--) d[i] = Math.min(d[i], d[i + 1] + s); return d; };
/** The same curve without the peaks that last less than `sec` seconds. */
const settle = (d, sec) => { const h = Math.round(sec * 50); return highest(highest(d.map(v => -v), h).map(v => -v), h); };
/** x through a fader (d: dB every 10 ms, straight lines in between), added to y. fresh: replaces y instead; then x and y may be the same. */
function fader(y, x, d, fresh = false) { for (let i = 0; i < x.length; i += HOP) { const f = i / HOP, a = db(d[f]), s = (db(d[Math.min(f + 1, d.length - 1)]) - a) / HOP, e = Math.min(x.length, i + HOP); for (let j = i; j < e; j++) { const v = x[j] * (a + s * (j - i)); y[j] = fresh ? v : y[j] + v; } } }

/** Voice chain for a finished recording: takes the mono narration, returns { dry: stereo, wet: stereo, key: mono, ends, notes }. key: the voice without the lift of `ends`; music and effects make room by it, so the lift is all gain. words: the narration's words; ends: for each of them its last audible part, [from, to) in steps of 10 ms, or null when the voice goes on without a pause. Deliberately little: no tone control, light compression, soft S sounds. */
export function voiceChain(x, cfg = MIX, words = null) {
  const V = cfg.voice, v = [x], stereoLevel = b => loudness(b).integrated + 10 * Math.log10(2); dcBlock(v); const came = loudness(v).integrated; if (!isFinite(came)) return null;
  gain(v, db(-20 - came)); filter(v, [biquad('highpass', V.cutBelow, .7), biquad('allpass', ...V.turn), biquad('allpass', ...V.turn)]); // work at a known level, whatever came in
  if (V.ride) { const R = speechIn(v[0]), p = power(filter(copy(v), [biquad('highpass', 60), biquad('highshelf', 1500, .7, 4)])), l = local(p, mask(R, p.length), V.ride.over), ref = dbp(l.usual), d = Float64Array.from(l.level, x => clamp(V.ride.share * (ref - dbp(x)), -V.ride.down, V.ride.up)); fader(v[0], v[0], around(d, .3, true), true); }
  const g = gainTrace(v, V.press); applyGain(v, g); deEss(v, V.ess);
  if (V.burst) { const { above, most, over, back } = V.burst, p = power(filter(copy(v), [biquad('highpass', 60), biquad('highshelf', 1500, .7, 4)])), top = dbp(local(p, mask(speechIn(v[0]), p.length), over).usual) + above, d = around(p, over).map(x => clamp(dbp(x) - top, 0, most)); if (d.some(x => x > 0)) fader(v[0], v[0], around(highest(d, Math.round(back * 50)), back).map(x => -x), true); }
  let peakCut = 0, ends = []; for (let i = 0; i < 3; i++) { gain(v, db(V.level - stereoLevel(v))); peakCut = Math.min(peakCut, toDb(limit(v, { ceiling: V.peak, look: .004, release: .06 }).minGain)); } const key = v[0].slice();
  if (words?.length && cfg.words?.end) { const p = power(cutTo(v, MIDDLE)), usual = overall(p, words), d = new Float64Array(p.length); ends = words.map((w, i) => ending(p, w, words[i + 1], usual, cfg.words.end));
    if (V.ends) { const { share, most, into, out } = V.ends; ends.forEach((e, i) => { if (e) hump(d, e[0], steps(words[i], p.length)[1], clamp(share * (dbp(usual) - dbp(avg(p, ...e))), 0, most), into, out); }); fader(v[0], v[0], d, true); limit(v, { ceiling: V.peak, look: .004, release: .06 }); } }
  const dry = [v[0], v[0].slice()]; let wet = null; if (V.room != null) { wet = reverbFx(dry, { ...ROOM, cut: 200 }); const e = b => power(b).reduce((s, p) => s + p, 0); gain(wet, db(V.room) * Math.sqrt(e(dry) / e(wet))); }
  return { dry, wet, key, ends, notes: { came, press: g, peakCut } };
}
/** Stretches of speech in a mono narration: [[from, to], ...] in seconds. Holes shorter than a third of a second belong to the speech. */
export function speechIn(key) {
  const p = power([key]), top = [...p].filter(v => v > 1e-9).sort((a, b) => a - b), on = top.length ? top[Math.floor(top.length * .8)] * 10 ** -2.8 : 1, R = []; let a = -1;
  for (let i = 0; i <= p.length; i++) { if (i < p.length && p[i] > on) { if (a < 0) a = i; } else if (a >= 0) { const l = R[R.length - 1]; if (l && a - l[1] < 33) l[1] = i; else R.push([a, i]); a = -1; } } return R.filter(r => r[1] - r[0] > 4).map(r => [r[0] / 100 - .03, r[1] / 100 + .06]);
}
/** 1 while someone speaks, 0 in the open, every 10 ms. A pause between two stretches opens only as far as its length allows, so short pauses never make the bed jump up and down. */
export function presence(R, n, { into, out, rest }) {
  const s = new Float64Array(frames(n)), hill = u => .5 - .5 * Math.cos(Math.PI * clamp(u)); if (!R.length) return s;
  for (let i = 0, k = 0; i < s.length; i++) { const t = i / 100; while (k < R.length && t > R[k][1]) k++; if (k < R.length && t >= R[k][0]) { s[i] = 1; continue; } // k: the next stretch
    const a = k ? R[k - 1][1] : -1e9, b = k < R.length ? R[k][0] : 1e9, gap = b - a, up = Math.min(out, gap * .6), down = Math.min(into, gap * .4); s[i] = 1 - smooth(rest[0], rest[1], gap) * Math.min(hill((t - a) / up), hill((b - t) / down)); }
  return s;
}
/** Split into bands at the frequencies `at` (4th-order Linkwitz-Riley). Added together again they give the original level at every pitch. */
function split(b, at) { const twice = (t, f) => [biquad(t, f), biquad(t, f)], out = []; let rest = copy(b); for (const f of at) { for (const o of out) filter(o, biquad('allpass', f)); out.push(filter(copy(rest), twice('lowpass', f))); rest = filter(rest, twice('highpass', f)); } return [...out, rest]; }
/** Keep one band safe for a single loudspeaker, in place: see MIX.mono. */
function foldable(b, { most, lift, near }) {
  const [m, s] = [1, -1].map(k => b[0].map((v, i) => (v + k * b[1][i]) / 2)), M = around(power([m]), near), S = around(power([s]), near), r = 10 ** (most / 10) - 1, up = new Float64Array(M.length), side = new Float64Array(M.length); let any = false;
  for (let i = 0; i < M.length; i++) { const x = S[i] / (M[i] + 1e-14); if (x <= r) continue; any = true; const k = Math.min(10 ** (lift / 10), (1 + x) / (1 + r)); up[i] = 10 * Math.log10(k); side[i] = 10 * Math.log10(r * k / x); }
  if (any) { fader(m, m, up, true); fader(s, s, side, true); for (let i = 0; i < m.length; i++) { b[0][i] = m[i] + s[i]; b[1][i] = m[i] - s[i]; } } return b;
}
const MIDDLE = [300, 3500], cutTo = (b, [a, z]) => filter(copy(b), [biquad('highpass', a), biquad('highpass', a, 1), biquad('lowpass', z), biquad('lowpass', z, 1)]);
/** The 10 ms steps a word covers, at least 60 ms: [from, to). */
const steps = (w, n) => { const a = Math.max(0, Math.floor(w.start * 100)); return [a, Math.min(n, Math.max(a + 6, Math.ceil(w.end * 100)))]; };
const hill = u => .5 + .5 * Math.cos(Math.PI * clamp(u));
/** Raise the curve d to v between the steps a and z, with a slope of `into` seconds before and `out` seconds after. Never lowers it. */
function hump(d, a, z, v, into, out) { for (let i = Math.max(0, a - Math.round(into * 100)); i < Math.min(d.length, z + out * 100); i++) d[i] = Math.max(d[i], v * (i < a ? hill((a - i) / 100 / into) : i < z ? 1 : hill((i - z + 1) / 100 / out))); }
/** Mean power over all words. */
const overall = (p, words) => { let s = 0, n = 1e-9; for (const w of words) { const [a, z] = steps(w, p.length); for (let i = a; i < z; i++) { s += p[i]; n++; } } return s / n; };
/** The last part of a word that can be heard, as steps [from, to), or null when no pause follows. p: power of the voice in the band of the words, usual: its mean over all words. next: the word after it. */
function ending(p, w, next, usual, { last, quiet, pause }) { if (next && next.start - w.end < pause) return null; const [a, z] = steps(w, p.length), on = usual * 10 ** (-quiet / 10); for (let e = z; e > a + 3; e--) if (p[e - 1] + p[e - 2] + p[e - 3] > 3 * on) return [Math.max(a, e - Math.round(last * 100)), e]; return null; }
const avg = (p, a, z) => { let s = 0; for (let i = a; i < z; i++) s += p[i]; return s / (z - a); };
/** How far the end of each phrase stands above other sounds, 300 to 3500 Hz: [{ word, start, end, snr }] in dB, only for words that a pause follows. voice: mono, as it plays. others: stereo tracks. find: the voice in which the last audible part is looked for, for example the recording. */
export function phraseEnds(voice, others, words, { find = voice, ...o } = {}) {
  o = { ...MIX.words.end, ...o }; const V = power(cutTo([voice], MIDDLE)), F = power(cutTo([find], MIDDLE)), sum = others[0].map((c, k) => { const s = c.slice(); for (const b of others.slice(1)) for (let i = 0; i < s.length; i++) s[i] += b[k][i]; return s; }), B = power(cutTo(sum, MIDDLE)), usual = overall(F, words);
  return words.flatMap((w, i) => { const e = ending(F, w, words[i + 1], usual, o); return e ? [{ ...w, snr: dbp(avg(V, ...e)) - dbp(avg(B, ...e)) }] : []; });
}
/** Dips (dB, every 10 ms, 0 or less) that leave every word, and the end of every phrase, at least `least` dB over the bed as it is now. Returns { curve, words: how many words needed one }. */
function wordDips(bed, key, voice, words, ends, o, front = null) {
  const [K, V] = [key, voice].map(x => power(cutTo([x], MIDDLE))), B = power(cutTo(bed, MIDDLE)), quick = front && o.rise ? new Float64Array(K.length) : null, d = new Float64Array(K.length); let count = 0;
  const dip = (V, a, z, { least, most, into, out }) => { const need = z > a ? clamp(least - dbp(avg(V, a, z)) + dbp(avg(B, a, z)), 0, most) : 0; if (need < .1) return 0; hump(d, a, z, need, into, out); if (quick) hump(quick, a, z, need, into, V === K ? out : o.rise.out); return 1; };
  words.forEach((w, i) => { count += dip(K, ...steps(w, K.length), o) | (ends?.[i] ? dip(V, ...ends[i], o.end) : 0); }); const down = (d, calm) => { const c = d.map(v => -v); return calm ? settle(c, calm) : c; }, c = down(d, o.calm);
  if (quick) { const q = down(quick, o.rise.calm); for (let i = 0; i < c.length; i++) { const u = clamp(front(i / 100) / 3); if (u > 0) c[i] += u * (q[i] - c[i]); } } return { curve: c, words: count };
}
/** Let a bed (music or effects) make room for the voice, in place. Returns the fader curves in dB, every 10 ms: { all: the deepest band, bands: one per band, speech: 0..1, dipped: words that got their own dip }.
 *  front(t): dB by which the bed may come closer to the voice than `margin` at that moment, for a rise that the story wants to be heard. voice, words, ends, dips: the finished voice (mono), its words, their ends from voiceChain, and MIX.words. mono: MIX.mono. */
export function makeRoom(bed, key, R, o, cross = MIX.cross, { front = null, voice = null, words = null, ends = null, dips = null, mono = null } = {}) {
  const n = bed[0].length, S = presence(R, n, o), B = split(bed, cross).map(b => (mono ? foldable(b, mono) : b)), inside = mask(R, S.length), V = split([key], cross).map(b => local(power(b), inside, o.near)), L = B.map(b => around(power(b), o.over)), D = B.map(() => new Float64Array(S.length)), all = new Float64Array(S.length);
  const depth = L.map((l, k) => { const u = dbp(V[k].usual), d = Float64Array.from(S, (_, i) => clamp(o.share * (dbp(l[i]) + o.margin[k] - (front ? front(i / 100) : 0) - clamp(dbp(V[k].level[i]), u - o.soft, u)), 0, o.most)); return o.hold ? around(highest(d, Math.round(o.hold * 100)), o.hold * .5) : d; });
  for (let i = 0; i < S.length; i++) { const m = Math.max(...depth.map(d => d[i])); depth.forEach((d, k) => { D[k][i] = -S[i] * Math.max(d[i], m - o.tilt); }); all[i] = -S[i] * m; } if (o.calm) for (const d of [...D, all]) d.set(settle(d, o.calm)); const slow = () => { if (o.rate) for (const d of [...D, all]) glide(d, o.rate); }; slow();
  const play = () => bed.forEach((y, c) => { y.fill(0); B.forEach((b, k) => fader(y, b[c], D[k])); }); play(); let dipped = 0;
  if (words?.length && dips) { const w = wordDips(bed, key, voice || key, words, ends, dips, front); dipped = w.words; if (dipped) { for (let i = 0; i < S.length; i++) { for (let k = 1; k < D.length; k++) D[k][i] += w.curve[i]; all[i] += w.curve[i]; } slow(); play(); } } // the lowest band stays: it covers no word, and the music keeps its ground
  return { all, bands: D, speech: S, dipped };
}
/** Loudness and the last safety net. No compressor here: the parts are already where they belong, and a compressor on the sum is what makes music breathe with the voice. */
export function master(b, { target = MIX.target, ceiling = MIX.ceiling } = {}) {
  highpass(b, 24); width(b, 1, 100); let g = target - loudness(b).integrated, out, l, res; for (let i = 0; i < 5; i++) { out = gain(copy(b), db(g)); res = limit(out, { ceiling, release: .1 }); l = loudness(out); if (Math.abs(l.integrated - target) < .03) break; g += target - l.integrated; }
  return { out, gain: g, reduction: toDb(res.minGain), loudness: l, truePeak: toDb(truePeak(out)) };
}

/** Octave bands of speech and how much each one matters for understanding (ANSI S3.5, octave-band method). */
export const OCTAVES = [[250, .0617], [500, .1671], [1000, .2373], [2000, .2648], [4000, .2142], [8000, .0549]];
/** How well each word stands out. words: [{ word, start, end }]. For every word: { sii, snr, from }.
 *  sii: simplified speech intelligibility index, 0..1: the voice's usual spectrum against everything else during the word. Above 0.75 counts as good.
 *  snr: the word itself against everything else, 300 to 3500 Hz, dB. */
export function wordClarity(voice, others, words) {
  const n = voice[0].length, sum = [0, 1].map(c => { const o = new Float32Array(n); for (const b of others) for (let i = 0; i < n; i++) o[i] += b[c][i]; return o; }), bands = [...OCTAVES.map(([f]) => [f / Math.SQRT2, f * Math.SQRT2]), MIDDLE];
  const run = b => bands.map(q => { const p = power(cutTo(b, q)), c = new Float64Array(p.length + 1); for (let i = 0; i < p.length; i++) c[i + 1] = c[i] + p[i]; return c; }), V = run([voice[0]]), O = run(sum), mean = (c, a, z) => (c[z] - c[a]) / (z - a), W = words.map(w => { const [a, z] = steps(w, V[0].length - 1); return { ...w, a, z }; });
  const len = W.reduce((s, w) => s + w.z - w.a, 0), usual = OCTAVES.map((_, k) => W.reduce((s, w) => s + V[k][w.z] - V[k][w.a], 0) / len);
  return W.map(({ a, z, ...w }) => ({ ...w, sii: OCTAVES.reduce((s, [, i], k) => s + i * clamp((dbp(usual[k]) - dbp(mean(O[k], a, z)) + 15) / 30), 0), snr: dbp(mean(V[6], a, z)) - dbp(mean(O[6], a, z)) }));
}
/** The whole desk. voice: result of readWav, or null. music, sfx: stereo at 48 kHz (not changed). words: [{ word, start, end }] of the narration: the music makes room for each of them, and they are in the report. front: (seconds) → dB, see makeRoom, or null. */
export async function mixdown({ music, sfx, voice = null, words = null, front = null, log = () => {}, cfg = MIX }) {
  const n = music[0].length, M = gain(copy(music), db(cfg.music)), X = gain(copy(sfx), db(cfg.sfx)), V = voice && voiceChain(channel(voice, n), cfg, words), out = stereo(n / SR), f = (v, d = 1) => v.toFixed(d); let duck = null, R = [];
  if (V) { R = speechIn(V.key); duck = { music: makeRoom(M, V.key, R, cfg.underMusic, cfg.cross, { front, voice: V.dry[0], words, ends: V.ends, dips: cfg.words, mono: cfg.mono }), sfx: makeRoom(X, V.key, R, cfg.underSfx, cfg.cross, { voice: V.dry[0], words, ends: V.ends, dips: cfg.words, mono: cfg.mono }) }; }
  else if (cfg.mono) for (const b of [M, X]) { const B = split(b, cfg.cross).map(x => foldable(x, cfg.mono)); b.forEach((y, c) => { y.fill(0); for (const x of B) for (let i = 0; i < n; i++) y[i] += x[c][i]; }); }
  mixInto(out, M); mixInto(out, X); if (V) { mixInto(out, V.dry); if (V.wet) mixInto(out, V.wet); }
  const m = master(out, cfg), k = db(m.gain); for (const b of [M, X, V?.dry]) if (b) gain(b, k);
  if (V) {
    const deep = a => { let s = 0, c = 0, d = 0; a.all.forEach((v, i) => { if (a.speech[i] === 1) { s -= v; c++; d = Math.max(d, -v); } }); return `${f(s / c)} dB on average, ${f(d)} at most`; }, press = V.notes.press.filter((_, i) => i % 480 === 0).map(toDb).filter(v => v < -.05).sort();
    await log(`voice: came in at ${f(V.notes.came)} LUFS, compressor ${f(-press[press.length >> 1] || 0)} dB typical and ${f(-Math.min(0, ...press))} at most, its own limiter ${f(-V.notes.peakCut)} dB at most`); await log(`making room under speech: music ${deep(duck.music)}${duck.music.dipped ? `, ${duck.music.dipped} words with a dip of their own` : ''}; effects ${deep(duck.sfx)}`);
    if (words?.length) { const w = wordClarity(V.dry, [M, X], words), low = [...w].sort((a, b) => a.sii - b.sii); await log(`clarity of ${w.length} words (0 to 1, good from 0.75): lowest ${low.slice(0, 4).map(x => `"${x.word}" ${f(x.start)} s ${f(x.sii, 2)}`).join(', ')}, median ${f(low[low.length >> 1].sii, 2)}`); }
  }
  await log(`master: ${f(m.loudness.integrated, 2)} LUFS integrated, true peak ${f(m.truePeak, 2)} dBTP, range ${f(m.loudness.range)} LU, loudest moment ${f(m.loudness.momentaryMax)}, short-term ${f(m.loudness.shortMax)}, limiter at most ${f(-m.reduction)} dB, make-up ${f(m.gain)} dB`);
  return { mix: m.out, meters: m, parts: { music: M, sfx: X, voice: V?.dry || null }, duck, speech: R };
}
/** 60 Hz loudness envelopes (0..1) for visuals, as they sound in the finished mix. */
export const levels = (parts, duration, rate = 60) => ({ rate, duration, scale: '0 = -54 dBFS, 1 = -8 dBFS', music: envelope(parts.music, rate), voice: parts.voice ? envelope(parts.voice, rate) : new Array(Math.ceil(duration * rate)).fill(0), sfx: envelope(parts.sfx, rate) });

/** Picture of a mix: spectrogram, the parts, loudness over time with the two faders, cues and lines. */
export async function report({ mix, parts, duck = null, marks = {}, lines = [], w = 2060, from = 0, to = null }) {
  const T = to ?? mix[0].length / SR, h = 1130, cv = new OffscreenCanvas(w, h), g = cv.getContext('2d'), X = t => (t - from) / (T - from) * w; g.fillStyle = '#05060c'; g.fillRect(0, 0, w, h); drawSpectrogram(g, mix, { w, h: 460, from, to: T, lo: 28, hi: 18000, top: -22, range: 72 });
  let y = 470; for (const [name, b, c] of [['mix', mix, '#e8edf5'], ['voice', parts.voice, '#ffc27a'], ['music', parts.music, '#7fd4ff'], ['effects', parts.sfx, '#a8f0a0']]) { if (b) drawWave(g, b, { y, w, h: 80, from, to: T, color: c, scale: 1.4 }); g.fillStyle = c; g.font = '13px system-ui'; g.fillText(name, 4, y + 12); y += 84; }
  const Y = l => y + 10 + Math.min(1, Math.max(0, (-6 - l) / 48)) * 290; for (let l = -10; l >= -50; l -= 10) { g.fillStyle = '#ffffff22'; g.fillRect(0, Y(l), w, 1); g.fillStyle = '#fff8'; g.fillText(l + ' LUFS', 4, Y(l) - 2); }
  const line = (c, n, f, width = 1.3) => { g.strokeStyle = c; g.lineWidth = width; g.beginPath(); let on = false; for (let i = 0; i < n; i++) { const [x, v] = f(i); if (x < -5 || x > w + 5) continue; on ? g.lineTo(x, v) : g.moveTo(x, v); on = true; } g.stroke(); };
  for (const [b, c] of [[parts.sfx, '#a8f0a088'], [parts.music, '#7fd4ff'], [parts.voice, '#ffc27a'], [mix, '#ffffff']]) { if (!b) continue; const m = loudness(b).momentary; line(c, m.length, i => [X(i * 0.1 + 0.2), Y(m[i])]); }
  if (duck) for (const [d, c] of [[duck.music, '#2f8fff'], [duck.sfx, '#3fbf50']]) line(c, d.all.length, i => [X(i / 100), y + 12 - d.all[i] * 5], 1.6); g.fillStyle = '#2f8fff'; g.fillText('faders of music (blue) and effects (green) while someone speaks, 5 pixels per dB, downwards', 90, y + 8);
  g.font = '10px system-ui'; Object.entries(marks).forEach(([k, t], i) => { if (t < from || t > T) return; g.fillStyle = '#ffffff44'; g.fillRect(X(t), 0, 1, h); g.fillStyle = '#fff'; g.fillText(k, X(t) + 2, 10 + (i % 5) * 11); }); for (const l of lines) { g.fillStyle = '#4fc98a'; g.fillRect(X(l.at), 460, X(l.by) - X(l.at), 5); }
  return cv.convertToBlob({ type: 'image/png' });
}
