// Soma engine: sound effects, all synthesized. Close, soft and organic: skin, fluid, fibre, small glass and wood. No lasers, no beeps.
// Every effect is a function (opts) → stereo clip whose loudest moment has the same loudness, so `g` in a shot's hit list means the same for all.
// opts: dur seconds · pitch ratio · seed · tune: MIDI number → nearest note of the current chord (render-audio.js passes it, so effects stay in key).
// Each sound starts at its hit time. The exception is `swell`, which starts there and PEAKS at t + dur.
import { clamp, lerp, rng, TAU } from '../math.js';
import { SR, mono, stereo, hz, db, white, pink, biquad, filter, lowpass, highpass, svf, shape, fades, gain, mixInto, saturate, wander, panGains } from './dsp.js';
import { modal, tap, ensemble, glass, kalimba, drum, pulse as heart, glassPad, wood } from './instruments.js';

const same = m => m, semis = p => 12 * Math.log2(p || 1);
/** Sine whose pitch follows f(t), with level a(t). The building block for thumps, bubbles and falls. */
function tone(sec, f, a, h2 = 0) { const o = mono(sec); let p = 0; for (let i = 0; i < o.length; i++) { const t = i / SR; p += TAU * f(t) / SR; o[i] = (Math.sin(p) + h2 * Math.sin(2 * p + 0.5)) * a(t) * Math.min(1, (sec - t) / (sec * 0.3)); } return fades(o, 0.0015, 0.006); }
/** Bubble: a tiny resonating air pocket. Its pitch rises as it shrinks, which is what makes a drop sound wet. */
const bubble = (f, len = 0.05, rise = 1.4) => tone(len * 5, t => f * (1 + rise * Math.min(1, t / (len * 3))), t => Math.exp(-t / len) * clamp(t / 0.0025));
/** Decorrelated noise pair with a shared centre, like air moving close to two ears. */
function air(sec, seed, wide = 0.6) { const c = pink(sec, seed), a = pink(sec, seed + 1), b = pink(sec, seed + 2); for (let i = 0; i < c.length; i++) { const m = c[i] * (1 - wide); a[i] = a[i] * wide + m; b[i] = b[i] * wide + m; } return [a, b]; }
/** Many little contacts: random impulses, `rate(t)` per second, sent across the stereo field by pan(t). */
function grains(sec, rate, seed, { level = () => 1, pan = () => 0, wide = 0.6 } = {}) { const o = stereo(sec), r = rng(seed); let t = 0; while ((t += -Math.log(1 - r()) / Math.max(1, rate(t))) < sec - 0.002) { const i = Math.floor(t * SR), a = (0.25 + 0.75 * r() * r()) * level(t) * (r() < 0.5 ? -1 : 1), [l, k] = panGains(pan(t) + (r() - 0.5) * wide), w = 3 + Math.floor(r() * 14); for (let j = 0; j < w; j++) { const e = a * Math.sin(Math.PI * (j + 0.5) / w) * (j & 1 && r() < 0.3 ? -1 : 1); o[0][i + j] += e * l; o[1][i + j] += e * k; } } return o; }
/** Set the loudest 50 ms (ear-weighted) to `level` dBFS. */
function even(o, level = -14) { const k = o.map(c => filter(c.slice(), [biquad('highshelf', 1500, 0.7, 4), biquad('highpass', 70)])), W = SR / 20, n = o[0].length; let m = 1e-9; for (let i = 0; i < n; i += W / 2) { let s = 0; for (const c of k) for (let j = i; j < Math.min(n, i + W); j++) s += c[j] * c[j]; m = Math.max(m, s / (2 * W)); } return gain(o, db(level) / Math.sqrt(m)); }
const bell = (t, a, b, p = 2) => Math.pow(Math.sin(Math.PI * clamp((t - a) / (b - a))), p);

export const SFX = {
  /** Air passing the ears: the dives between scales. */
  whoosh({ dur = 1.6, pitch = 1, seed = 1 }) {
    const o = air(dur, seed), mid = u => Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 2); svf(o, 'bp', t => pitch * lerp(210, 1050, mid(t / dur)), 0.75);
    const low = air(dur, seed + 5, 0.3); lowpass(low, 170); mixInto(o, low, 0, 1.1); const side = seed & 1 ? 1 : -1;
    o.forEach((c, k) => shape(c, t => { const u = t / dur, e = Math.pow(mid(u), 1.3) * (1 + 0.22 * wander(t, 8, seed)), p = side * (k ? 1 : -1) * (u - 0.5) * 1.1; return e * (1 + p * 0.55); })); return lowpass(o, 5200);
  },
  /** Soft weight landing. A big skin drum in a warm room, not an explosion. */
  impact({ dur = 2, pitch = 1, seed = 1 }) { const o = stereo(dur), f = 46 * pitch; mixInto(o, drum({ vel: 0.9, f, seed, long: dur / 2 })); mixInto(o, tone(dur, t => f * (0.85 + 0.75 * Math.exp(-t / 0.05)), t => 0.4 * Math.exp(-t / 0.32), 0.3)); mixInto(o, tap(0.16, 90, 620, seed + 3, 0.035), 0, 0.35); return saturate(o, 1.6); },
  /** A scatter of tiny glass, tuned to the chord. */
  sparkle({ dur = 1.3, pitch = 1, seed = 1, tune = same }) { const o = stereo(dur + 1.2), r = rng(seed * 5 + 1), n = Math.round(8 + dur * 7); for (let i = 0; i < n; i++) { const t = Math.pow(r(), 1.5) * dur; mixInto(o, glass({ m: tune(86 + r() * 17 + semis(pitch)), vel: 0.16 + 0.3 * r() * (1 - t / dur / 2), soft: 0.55, long: 0.35, seed: seed * 50 + i }), t, 1, (r() - 0.5) * 1.7); } return o; },
  /** Nerve impulse close by: a skin-soft thup, a crackle of static that crosses the ears, a breath of rising tone. */
  pulse({ dur = 0.5, pitch = 1, seed = 1, tune = same }) {
    const o = stereo(dur + 0.25), side = seed & 1 ? 1 : -1, w = t => bell(t, 0, dur, 1.4) * (1 - 0.4 * t / dur); mixInto(o, tone(0.22, t => 62 + 95 * Math.exp(-t / 0.018), t => Math.exp(-t / 0.05), 0.25), 0, 0.5);
    const g = grains(dur, t => 90 + 520 * w(t), seed + 11, { level: w, pan: t => side * (t / dur - 0.5) * 1.3, wide: 0.5 }); svf(g, 'bp', t => pitch * lerp(1300, 3100, Math.min(1, t / dur)), 0.9); mixInto(o, g, 0, 1.7);
    const m = tune(74 + semis(pitch)); mixInto(o, ensemble({ m, dur, vel: 0.3, release: 0.2, players: 3, cents: 9, from: m - 7, glide: dur * 0.22, seed, env: w, tone: () => 0.3, dark: n => (n === 1 ? 1 : 0.05), bright: n => 1 / (n * n) })); return o;
  },
  /** One node of Ranvier: a very small tick. */
  node({ pitch = 1, seed = 1 }) { const r = rng(seed * 3), o = modal([[1720, 0.045, 1], [2840, 0.028, 0.55], [4350, 0.016, 0.25], [690, 0.03, 0.5]].map(([f, t, a]) => ({ f: f * pitch * (0.98 + 0.04 * r()), t, a: a * 0.2, pan: (r() - 0.5) * 0.3 })), { attack: 0.0012 }); return mixInto(o, tap(0.012, 900, 4500, seed, 0.0022), 0, 0.05); },
  /** One contact speaking: a plucked tine with a drop of fluid in front of it. */
  synapse({ pitch = 1, seed = 1, tune = same }) { const r = rng(seed * 7), o = stereo(0.9); mixInto(o, kalimba({ m: tune(69 + Math.floor(r() * 12) + semis(pitch)), vel: 0.45, seed })); mixInto(o, bubble(620 * pitch * (0.85 + 0.3 * r()), 0.016, 0.9), 0, 0.1); return shape(o, t => Math.min(1, Math.exp(-(t - 0.25) / 0.2))); },
  /** A motor protein's footfall: felt on fibre. */
  step({ pitch = 1, seed = 1 }) { const r = rng(seed * 11), k = pitch * (seed & 1 ? 1.09 : 0.94) * (0.98 + 0.04 * r()); return mixInto(modal([[236, 0.05, 1], [508, 0.03, 0.5], [1130, 0.014, 0.22], [1980, 0.008, 0.1]].map(([f, t, a]) => ({ f: f * k, t, a: a * 0.3 })), { attack: 0.0016 }), tap(0.022, 260, 2600, seed + 2, 0.005), 0, 0.09); },
  /** A vesicle opening into the gap: wet, round, small. */
  fuse({ pitch = 1, seed = 1 }) { const r = rng(seed * 13), o = stereo(0.42), f = 430 * pitch * (0.85 + 0.4 * r()); mixInto(o, bubble(f, 0.034, 1.7), 0, 0.55, -0.1); mixInto(o, bubble(f * 1.63, 0.02, 1.2), 0.028 + 0.02 * r(), 0.25, 0.3); mixInto(o, bubble(f * 2.4, 0.012, 0.8), 0.06 + 0.03 * r(), 0.12, -0.35); mixInto(o, tone(0.12, () => 118, t => Math.exp(-t / 0.025)), 0, 0.22); return mixInto(o, tap(0.03, 700, 3600, seed, 0.006), 0, 0.12); },
  /** Transmitter meeting receptor: two small glasses touch. */
  bind({ pitch = 1, seed = 1, tune = same }) { const o = stereo(1.5), m = tune(86 + semis(pitch)); mixInto(o, glass({ m, vel: 0.5, soft: 0.25, long: 0.5, seed })); mixInto(o, glass({ m: tune(m + 5), vel: 0.32, soft: 0.35, long: 0.4, seed: seed + 9 }), 0.045); return mixInto(o, tap(0.015, 2000, 7000, seed, 0.0025), 0, 0.03); },
  /** Muscle shortening: fibres take up tension. Slow creaks through a soft body, and a low tone that leans upward. */
  contract({ dur = 1.3, pitch = 1, seed = 1, tune = same }) {
    const o = stereo(dur + 0.3), e = t => Math.pow(clamp(t / (dur * 0.35)), 1.3) * Math.pow(clamp((dur - t) / (dur * 0.5)), 1.2), g = grains(dur, t => lerp(26, 80, clamp(t / dur * 1.6)), seed, { level: e, wide: 0.9 });
    const body = stereo(dur); for (const [f, q, a] of [[165, 9, 1], [298, 11, 0.8], [505, 12, 0.5], [860, 10, 0.28]]) mixInto(body, filter(g.map(c => c.slice()), biquad('bandpass', f * pitch, q)), 0, a); mixInto(o, body, 0, 5);
    const n = air(dur, seed + 4, 0.7); svf(n, 'bp', t => pitch * lerp(120, 340, t / dur), 0.8); shape(n, t => e(t) * (0.8 + 0.35 * wander(t, 14, seed))); mixInto(o, n, 0, 0.55);
    const m = tune(41 + semis(pitch)); return mixInto(o, ensemble({ m, dur, vel: 0.7, release: 0.3, from: m - 1.2, glide: dur * 0.4, players: 3, cents: 6, seed, env: e, tone: t => 0.25 + 0.5 * e(t), dark: (n, f) => Math.pow(n, -1.8), bright: (n, f) => Math.pow(n, -1) / (1 + f / 600) }));
  },
  /** Protein sticking to protein: dull, padded, slightly wet. */
  clump({ pitch = 1, seed = 1 }) { const r = rng(seed * 17), o = stereo(0.85); mixInto(o, modal([[71, 0.26, 1], [118, 0.15, 0.55], [193, 0.08, 0.3], [330, 0.04, 0.14]].map(([f, t, a]) => ({ f: f * pitch * (0.97 + 0.06 * r()), t, a: a * 0.5 })), { attack: 0.005 })); mixInto(o, tap(0.12, 70, 420, seed, 0.028), 0, 0.45); for (let i = 0; i < 4; i++) mixInto(o, bubble(pitch * (170 + 150 * r()), 0.022, -0.22), 0.05 + i * 0.05 + 0.04 * r(), 0.1, (r() - 0.5) * 0.9); return lowpass(o, 1400); },
  /** Transport running down: a soft ratchet whose steps come later and lower, over fading friction. */
  stall({ dur = 1.9, pitch = 1, seed = 1 }) { const o = stereo(dur + 0.3), r = rng(seed * 19); let t = 0.01, s = dur * 0.055, i = 0; while (t < dur) { const u = t / dur; mixInto(o, wood({ vel: 0.75 * (1 - 0.55 * u), pitch: pitch * lerp(0.82, 0.42, u) * (0.98 + 0.04 * r()), seed: seed + i }), t, 1, i & 1 ? 0.25 : -0.25); mixInto(o, tap(0.06, 140, 900 - 500 * u, seed + 40 + i, 0.018), t, 0.17 * (1 - 0.5 * u)); t += s; s *= 1.27; i++; } const n = air(dur, seed + 2, 0.6); svf(n, 'bp', t => pitch * lerp(460, 130, Math.sqrt(t / dur)), 1.3); shape(n, t => clamp(t / 0.05) * Math.pow(1 - t / dur, 1.4) * (0.7 + 0.5 * wander(t, 11 * (1 - 0.7 * t / dur), seed))); return mixInto(o, n, 0, 0.3); },
  /** A nerve ending letting go: small threads parting, then slack. */
  release({ dur = 1.1, pitch = 1, seed = 1 }) { const o = stereo(dur + 0.35), e = t => Math.exp(-t / (dur * 0.3)) * clamp(t / 0.02), a = grains(dur, t => 30 + 420 * Math.exp(-t / (dur * 0.22)), seed, { level: e, wide: 1.1 }), b = a.map(c => c.slice()); svf(a, 'bp', t => pitch * lerp(2500, 1300, t / dur), 0.7); svf(b, 'bp', t => pitch * lerp(760, 360, t / dur), 1.2); mixInto(o, a, 0, 1); mixInto(o, b, 0, 1.5); return mixInto(o, tone(0.5, t => 52 + 60 * Math.exp(-t / 0.07), t => Math.exp(-t / 0.13), 0.2), 0.03, 0.34); },
  /** New growth: chord tones opening upward through glass and air. */
  grow({ dur = 3, pitch = 1, seed = 1, tune = same }) { const o = stereo(dur + 1.6), r = rng(seed * 23), n = Math.round(6 + dur * 6); for (let i = 0; i < n; i++) { const u = (i + r() * 0.7) / n; mixInto(o, glass({ m: tune(66 + 30 * u + semis(pitch)), vel: 0.12 + 0.26 * Math.sin(Math.PI * Math.min(0.9, u + 0.1)), soft: 0.7, long: 0.45, seed: seed * 40 + i }), u * dur, 1, 1.3 * Math.sin(i * 2.4)); } for (const [m, d] of [[74, 0], [81, 0.3], [86, 0.55]]) mixInto(o, glassPad({ m: tune(m + semis(pitch)), dur: dur * (1 - d), attack: dur * (1 - d) * 0.7, release: 1.2, vel: 0.12, seed: seed + m }), dur * d); const a = air(dur, seed + 6, 0.8); svf(a, 'bp', t => lerp(700, 3200, t / dur), 0.8); shape(a, t => bell(t, 0, dur, 1.6)); return mixInto(o, a, 0, 0.05); },
  /** Power or pressure draining away: a tone that sinks and closes. */
  fade({ dur = 2.4, pitch = 1, seed = 1, tune = same }) { const m = tune(62 + semis(pitch)), e = t => clamp(t / 0.18) * Math.pow(clamp(1 - t / dur), 1.3), o = ensemble({ m: m - 7, dur, vel: 0.5, release: 0.05, from: m, glide: dur * 0.42, players: 5, cents: 12, drift: 9, seed, env: e, tone: t => 0.65 * (1 - t / dur), dark: n => Math.pow(n, -2.4), bright: (n, f) => Math.pow(n, -1.2) / (1 + f / 1500) }); const a = air(dur, seed + 3, 0.8); svf(a, 'bp', t => lerp(1100, 260, t / dur), 0.9); shape(a, e); return mixInto(o, a, 0, 0.12); },
  /** Fasciculation: a few loose flutters under the skin. */
  twitch({ dur = 0.5, pitch = 1, seed = 1 }) { const o = stereo(dur + 0.4), r = rng(seed * 29); let t = 0; for (let i = 0; i < 4 && t < dur; i++) { const v = 0.7 - 0.13 * i; mixInto(o, tone(0.2, s => pitch * (64 + 38 * Math.exp(-s / 0.012)), s => Math.exp(-s / 0.032), 0.4), t, 0.5 * v, (r() - 0.5) * 0.5); mixInto(o, tap(0.05, 160, 1100, seed + i, 0.011), t, 0.16 * v, (r() - 0.5) * 0.8); t += dur * (0.13 + 0.17 * r()); } return o; },
  /** Lub-dub heard through a chest. */
  heartbeat({ pitch = 1, seed = 1, dur = 0.29 }) { const o = heart({ vel: 0.9, gap: dur, seed, second: 0.66 }); for (const [t, g] of [[0, 1], [dur, 0.6]]) mixInto(o, tap(0.14, 60, 300 * pitch, seed + t * 50, 0.03), t, 0.3 * g); return lowpass(o, 700); },
  /** The title opening: low bloom, open fifth, dust of glass. */
  title({ dur = 4, pitch = 1, seed = 1, tune = same }) { const o = stereo(dur + 1), e = t => Math.pow(clamp(t / 0.5), 1.3) * Math.pow(clamp(1 - t / dur), 1.6), rich = { release: 0.05, players: 6, cents: 8, env: e, tone: t => 0.6 * Math.exp(-t / 1.2), dark: n => Math.pow(n, -2.2), bright: (n, f) => Math.pow(n, -1.2) / (1 + f / 1400) }; [38, 45, 50, 57].forEach((m, i) => mixInto(o, ensemble({ m: tune(m + semis(pitch)), dur, vel: 0.5 - 0.06 * i, seed: seed + i, ...rich }))); mixInto(o, drum({ vel: 0.5, f: 44, seed, long: 1.4 }), 0, 0.7); mixInto(o, SFX.sparkle({ dur: 1.6, seed: seed + 4, tune }), 0.15, 0.35); const a = air(dur, seed + 8, 0.9); svf(a, 'bp', t => lerp(500, 1600, Math.min(1, t)), 0.6); shape(a, e); return mixInto(o, a, 0, 0.12); },
  /** A breath of harmony that grows and stops: put it before an event. Peaks at t + dur. */
  swell({ dur = 2, pitch = 1, seed = 1, tune = same }) { const o = stereo(dur + 0.35), e = t => (t < dur ? Math.pow(t / dur, 2.6) : Math.pow(Math.cos(Math.PI / 2 * clamp((t - dur) / 0.3)), 2)); [50, 57, 62, 69].forEach((m, i) => mixInto(o, ensemble({ m: tune(m + semis(pitch)), dur: dur + 0.3, vel: 0.4 - 0.05 * i, release: 0.03, players: 5, cents: 10, seed: seed + i, env: e, tone: t => 0.15 + 0.6 * e(t), dark: n => Math.pow(n, -2.1), bright: (n, f) => Math.pow(n, -1.1) / (1 + f / 2000) }))); const a = air(dur + 0.3, seed + 7, 0.9); svf(a, 'bp', t => lerp(300, 2400, clamp(t / dur)), 0.7); shape(a, e); return mixInto(o, a, 0, 0.4); },
  /** The floor going away: a deep, soft fall. */
  drop({ dur = 2.4, pitch = 1, seed = 1 }) { const o = stereo(dur), f = t => pitch * (31 + 52 * Math.exp(-t / (dur * 0.24))); mixInto(o, tone(dur, f, t => clamp(t / 0.03) * Math.pow(1 - t / dur, 1.5), 0.35), 0, 0.6); const a = air(dur, seed, 0.5); svf(a, 'lp', t => 90 + 500 * Math.exp(-t / (dur * 0.2)), 0.8); shape(a, t => clamp(t / 0.05) * Math.pow(1 - t / dur, 2)); mixInto(o, a, 0, 0.7); return saturate(o, 2); },
};
SFX.shimmer = o => SFX.grow({ dur: 1.7, ...o });

/** Desk settings per effect: level at g = 1 (dB, on top of the shared loudness) and how much room it gets. */
export const DESK = {
  whoosh: [-5, .25], impact: [1, .3], sparkle: [-9, .5], pulse: [-4, .3], node: [-5, .35], synapse: [-6, .35], step: [-6, .2], fuse: [-5, .25], bind: [-7, .45], contract: [-5, .2], clump: [-2, .2], stall: [-5, .25], release: [-5, .2],
  grow: [-8, .5], fade: [-7, .4], twitch: [-4, .15], heartbeat: [-1, .1], title: [-3, .4], swell: [-5, .4], drop: [0, .2], shimmer: [-8, .5],
};
const cache = new Map();
/** Make one effect, evenly levelled and safe at both ends. Repeated identical requests are cached. */
export function make(name, opts = {}, key = null) {
  if (!SFX[name]) throw new Error(`no sound effect "${name}". Known: ${Object.keys(SFX).join(', ')}`); const k = key && name + key; if (k && cache.has(k)) return cache.get(k);
  const o = {}; for (const i of ['dur', 'pitch', 'seed', 'tune']) if (opts[i] !== undefined) o[i] = opts[i]; const b = SFX[name](o); highpass(b, 24); fades(b, 0.0008, 0.02); even(b); if (k) cache.set(k, b); return b;
}
