// Soma engine: the recorded score. Reads a music.json, lays its parts on the film's clock, joins them and rides the level.
//   const music = await loadMusic('/film/audio/eleven/music.json', { duration: DURATION });   // [left, right] at 48 kHz, or null when there is no music.json: then use the code-made score
// music.json:
//   parts  [{ file, at, from, to, fadeIn, fadeOut, gain }]   file: next to music.json · at: film time of the part's first sample · from, to: seconds inside the file · fades: seconds · gain: dB
//          Two parts that overlap, one fading out while the other fades in, make an equal-power cross-fade: right for two different passages. (The same passage over itself would swell by up to 3 dB.)
//   ride   [[film time, dB], ...]                            the fader. Passes exactly through every point, smooth between them, never beyond its neighbours. Held before the first and after the last.
//   air    { hz, curve: [[film time, dB], ...] }             optional treble shelf (6 dB per octave), for stretches lifted so far that hiss would come up with the music. At 0 dB the samples pass untouched.
//   tune   [pitch class, ...]                                notes (0 = C ... 11 = B) that fit the whole score, for effects that follow the music: see loadTuning
//   front  [[film time, dB], ...]                            optional: where the music may step forward while someone speaks. The mixer lets it come this many dB closer to the voice there; without it, a rise in `ride` is mostly taken back under speech. See loadFront
// The same file and the same parts always give the same samples. Nothing is limited or normalised here: peak() of the result is the caller's to check.
import { SR, db } from './dsp.js';

const BLOCK = 32; // the fader is worked out every 32 samples (0.7 ms) and joined by straight lines
/** Smooth line through points [[t, v], ...] without overshoot (monotone cubic, Fritsch and Carlson). Returns a function of t. */
export function through(pts) {
  const n = pts.length; if (!n) return () => 0; pts.forEach((p, i) => { if (!p.every(Number.isFinite) || (i && p[0] <= pts[i - 1][0])) throw new Error(`curve point ${i} (${p}) is out of order or not a number`); });
  const h = [], s = [], m = new Array(n).fill(0); for (let i = 0; i < n - 1; i++) { h.push(pts[i + 1][0] - pts[i][0]); s.push((pts[i + 1][1] - pts[i][1]) / h[i]); }
  for (let i = 1; i < n - 1; i++) if (s[i - 1] * s[i] > 0) { const a = 2 * h[i] + h[i - 1], b = h[i] + 2 * h[i - 1]; m[i] = (a + b) / (a / s[i - 1] + b / s[i]); }
  let k = 1; return t => { if (t <= pts[0][0]) return pts[0][1]; if (t >= pts[n - 1][0]) return pts[n - 1][1]; if (t < pts[k - 1][0]) k = 1; while (t > pts[k][0]) k++;
    const [a, x] = pts[k - 1], y = pts[k][1], d = h[k - 1], u = (t - a) / d, v = 1 - u; return (1 + 2 * u) * v * v * x + u * v * v * d * m[k - 1] + u * u * (3 - 2 * u) * y - u * u * v * d * m[k]; };
}
/** Calls f(i, gain) for every sample, gain following a curve in dB. */
function follow(curve, n, f) { let g = db(curve(0)); for (let i = 0; i < n; i += BLOCK) { const z = db(curve((i + BLOCK) / SR)), d = (z - g) / BLOCK, e = Math.min(n, i + BLOCK); for (let j = i; j < e; j++) f(j, g + d * (j - i)); g = z; } }

/** Build the track from decoded files. clips: { file: [left, right] at 48 kHz }. */
export function assemble(spec, clips, duration) {
  const parts = spec.parts || [], n = Math.round((duration ?? Math.max(...parts.map(p => p.at + p.to - p.from))) * SR), out = [new Float32Array(n), new Float32Array(n)]; if (!parts.length || !(n > 0)) throw new Error('music.json has no parts');
  parts.forEach((p, k) => {
    const src = clips[p.file]; if (!src) throw new Error(`part ${k}: ${p.file} is not loaded`); const a = Math.round(p.from * SR), len = Math.min(src[0].length, Math.round(p.to * SR)) - a, at = Math.round(p.at * SR), F = Math.max(1, Math.round((p.fadeIn ?? 0.01) * SR)), Z = Math.max(1, Math.round((p.fadeOut ?? 0.01) * SR)), g = db(p.gain ?? 0);
    if (!(a >= 0 && len > 0 && F + Z <= len)) throw new Error(`part ${k}: from ${p.from} to ${p.to} with fades ${p.fadeIn}, ${p.fadeOut} does not fit ${p.file}`);
    for (let i = Math.max(0, -at), e = Math.min(len, n - at); i < e; i++) { let v = g; if (i < F) v *= Math.sin(Math.PI / 2 * i / F); if (len - 1 - i < Z) v *= Math.sin(Math.PI / 2 * (len - 1 - i) / Z); out[0][at + i] += src[0][a + i] * v; out[1][at + i] += src[1][a + i] * v; }
  });
  if (spec.air?.curve?.length) { const k = Math.tan(Math.PI * spec.air.hz / SR), b = 1 / (1 + k), r = (1 - k) / (1 + k), cut = through(spec.air.curve); for (const c of out) { let x = 0, y = 0; follow(cut, n, (i, g) => { const v = c[i]; y = b * (v - x) + r * y; x = v; if (g !== 1) c[i] = v + (g - 1) * y; }); } } // y: what lies above hz
  if (spec.ride?.length) { const ride = through(spec.ride); follow(ride, n, (i, g) => { out[0][i] *= g; out[1][i] *= g; }); }
  return out;
}
export async function decode(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); const a = await new OfflineAudioContext(2, SR, SR).decodeAudioData(await r.arrayBuffer()); return [a.getChannelData(0).slice(), a.getChannelData(a.numberOfChannels > 1 ? 1 : 0).slice()]; }
const read = async base => { const r = await fetch(base); if (r.status === 404) return null; if (!r.ok) throw new Error(`${base.pathname}: HTTP ${r.status}`); return r.json(); };
/** (seconds, MIDI number) → nearest note that fits the recorded score, in the shape of tuneTo in score.js, or null when there is no music.json. The code-made score has other chords, so its own tuneTo is wrong for this one. */
export async function loadTuning(url = '/film/audio/eleven/music.json') { const J = await read(new URL(url, location.href)), P = J?.tune; if (!P?.length) return null; return (t, m) => { let b = m, d = 99; for (let k = Math.round(m) - 6; k <= m + 6; k++) if (P.includes(((k % 12) + 12) % 12) && Math.abs(k - m) < d) { d = Math.abs(k - m); b = k; } return b; }; }
/** (seconds) → dB: how far the recorded score may step forward under speech, for mixdown() in mix.js. null when there is no music.json or it has no `front`. */
export async function loadFront(url = '/film/audio/eleven/music.json') { const J = await read(new URL(url, location.href)); return J?.front?.length ? through(J.front) : null; }
/** The whole film's music as [left, right], or null when the json is not there. A json that is there but broken, or a missing sound file, is an error. spec: use this instead of the file's content (tests, trials); its files still sit next to url. */
export async function loadMusic(url = '/film/audio/eleven/music.json', { duration, spec } = {}) {
  const base = new URL(url, location.href); spec ||= await read(base); if (!spec) return null;
  const clips = {}; for (const f of new Set((spec.parts || []).map(p => p.file))) clips[f] = await decode(new URL(f, base));
  // A file that was cut off still decodes, and the rest of the film would be silent
  for (const p of spec.parts || []) if (clips[p.file][0].length < (p.to - .5) * SR) throw new Error(`${p.file} lasts only ${(clips[p.file][0].length / SR).toFixed(1)} s, but music.json uses it up to ${p.to} s. Is the file cut off?`);
  return assemble(spec, clips, duration);
}
