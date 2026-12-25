// Soma engine: instruments. Each one is a function (note) → stereo clip, computed from physics-like recipes; nothing is sampled.
// note = { m: MIDI number or 'F#3', dur: seconds held, vel: 0..1, seed, ...own options }. Clips ring on past `dur`.
// Two engines do nearly all the work:
//   ensemble()  several slightly different players on band-limited wave tables   → pad, strings, cello, choir, glassPad, bass
//   modal()     a set of decaying partials, like a struck or plucked body        → felt, harp, kalimba, glass, pizz, wood, drum
import { clamp, lerp, rng, TAU } from '../math.js';
import { SR, TABLE, db, hz, midi, mono, stereo, panGains, waveTable, wander, adsr, white, pink, biquad, filter, lowpass, highpass, svf, shape, fades, gain, mixInto, saturate, normalise } from './dsp.js';

const bump = (f, c, w) => { const x = Math.log(f / c) / w; return Math.exp(-x * x); };   // bell on a log-frequency axis
const roll = (f, fc, p = 2) => 1 / (1 + Math.pow(f / fc, p));                              // soft low-pass curve

/** N players on two cross-fadable wave tables (dark ↔ bright).
 *  env(t) level, tone(t) 0 dark..1 bright, cents = spread of tuning, drift = slow pitch wander in cents, vib = [Hz, cents, delay s],
 *  spread = stereo width, from = pitch (MIDI) to slide in from. core = share of the energy given to one steady centre player: it stops the
 *  others from cancelling each other out on low notes. Level is about -14 dBFS RMS at vel 1, whatever the player count. */
export function ensemble({ m, dur, vel = 0.6, release = 0.5, env, tone = () => 0.5, dark, bright, players = 6, cents = 7, drift = 4, vib = [5, 0, 0.4], spread = 0.8, from = null, glide = 0.05, seed = 1, shimmer = 0.15, tables = 3, core = 0.35 }) {
  m = midi(m); const o = stereo(dur + release + 0.02), n = o[0].length, f = hz(m), r = rng(seed * 31 + 7), B = 64, A = [], Z = [];
  for (let i = 0; i < Math.min(tables, players); i++) { A.push(waveTable(f, dark, seed * 9 + i)); Z.push(waveTable(f, bright, seed * 9 + i)); }
  for (let p = 0; p < players; p++) {
    const a = A[p % A.length], z = Z[p % Z.length], lead = p === 0, others = players - 1, u = others > 1 ? (p - 1) / (others - 1) * 2 - 1 : 0.7, det = lead ? 0 : u * cents + (r() - 0.5) * cents * 0.4, [gl, gr] = panGains(lead ? 0 : (((p * 0.618) % 1) * 2 - 1) * spread), g = 0.2 * vel * (others ? Math.sqrt(lead ? core : (1 - core) / others) : 1), s = seed + p * 13.7;
    const vr = vib[0] * (0.92 + 0.16 * r()), vp = TAU * r(), vd = vib[2] * (0.8 + 0.5 * r()), late = players > 1 ? r() * 0.035 : 0;
    const incAt = t => { const vb = Math.sin(vp + TAU * vr * t + 0.7 * wander(t, 0.6, s + 3)) * vib[1] * clamp((t - vd) / 0.7), slide = from === null ? 0 : (midi(from) - m) * 100 * Math.exp(-t / glide); return TABLE / SR * f * Math.pow(2, (det + drift * wander(t, 0.35, s) + vb + slide) / 1200); };
    const envAt = t => (t < late ? 0 : env(t - late)) * g * (1 + shimmer * wander(t, 0.8, s + 5)), toneAt = t => clamp(tone(t) + 0.12 * wander(t, 0.5, s + 9) + (vib[1] ? 0.05 * Math.sin(vp + TAU * vr * t) : 0));
    let ph = r() * TABLE, inc = incAt(0), e = envAt(0), q = toneAt(0); const L = o[0], R = o[1];
    for (let i = 0; i < n; i += B) {
      const t = (i + B) / SR, i2 = incAt(t), e2 = envAt(t), q2 = toneAt(t), di = (i2 - inc) / B, de = (e2 - e) / B, dq = (q2 - q) / B, end = Math.min(n, i + B);
      if (e > 1e-7 || e2 > 1e-7) for (let j = i; j < end; j++) { const k = ph | 0, x = ph - k, va = a[k] + (a[k + 1] - a[k]) * x, vz = z[k] + (z[k + 1] - z[k]) * x, v = (va + (vz - va) * q) * e; L[j] += v * gl; R[j] += v * gr; ph += inc; if (ph >= TABLE) ph -= TABLE; inc += di; e += de; q += dq; }
      inc = i2; e = e2; q = q2;
    }
  }
  return o;
}

/** Decaying partials: modes = [{ f Hz, a amplitude, t decay to -60 dB in s, pan, ph phase }]. `attack` rounds the start (s), `dur` + `damp` stop it early like a damper. */
export function modal(modes, { dur = 60, damp = 0.12, attack = 0.002, tail = 90 } = {}) {
  let len = 0; for (const k of modes) { k.n = k.f > SR * 0.45 || k.a === 0 ? 0 : Math.min(dur + damp * 1.4, k.t * Math.max(10, tail + 20 * Math.log10(Math.abs(k.a))) / 60); len = Math.max(len, k.n); }
  const o = stereo(len + 0.01), [L, R] = o;
  for (const k of modes) {
    const w = TAU * k.f / SR, r = Math.pow(10, -3 / (k.t * SR)), c = 2 * r * Math.cos(w), d = r * r, p = k.ph ?? 0, [gl, gr] = panGains(k.pan ?? 0), N = Math.min(L.length, Math.ceil(k.n * SR)); let y1 = k.a / r * Math.sin(p - w), y2 = k.a / (r * r) * Math.sin(p - 2 * w);
    for (let i = 0; i < N; i++) { const y = c * y1 - d * y2; y2 = y1; y1 = y; L[i] += y * gl; R[i] += y * gr; }
  }
  if (len > dur) { const a = Math.round(dur * SR), k = Math.pow(10, -3 / (damp * SR)); for (const x of o) { let g = 1; for (let i = a; i < x.length; i++) { x[i] *= g; g *= k; } } }
  return fades(o, attack, 0.008);
}
/** Short filtered noise: fingers, felt, bow hair, skin. */
export const tap = (sec, lo, hi, seed, decay = sec / 3) => { const b = white(sec, seed); highpass(b, lo); lowpass(b, hi); return shape(b, t => Math.exp(-t / decay) * clamp(t / 0.0015)); };

// ---- struck and plucked ----------------------------------------------------------------------
/** Felt piano, close-miked. Inharmonic strings in detuned pairs with a fast first decay and a slow after-sound, a soft hammer whose felt opens up with velocity,
 *  and a little of the wood and mechanism. pedal = false lets the damper fall at `dur`. */
export function felt({ m, dur = 4, vel = 0.5, seed = 1, pedal = true, open = 0, noise = 1 }) {
  m = midi(m); const f0 = hz(m), r = rng(seed * 17 + m), B = 0.00009 * Math.pow(2, (m - 45) / 12), cut = (520 + 2300 * Math.pow(vel, 1.25)) * Math.pow(2, (m - 60) / 40) * (1 + open), T = 13 * Math.pow(2, -(m - 38) / 17), modes = [];
  for (let n = 1; n <= 48; n++) {
    const f = n * f0 * Math.sqrt(1 + B * n * n); if (f > 11000) break;
    const colour = db(4.5 * Math.sin(f * 0.0131 + 1.7) * Math.sin(f * 0.0037)); // uneven soundboard
    const a = Math.abs(Math.sin(n * Math.PI * 0.117)) / Math.sin(Math.PI * 0.117) / Math.pow(n, 0.75) * Math.exp(-Math.pow(f / cut, 1.15)) * colour * Math.min(1, Math.pow(f / 90, 1.2)); if (a < 2e-5) continue;
    const t = T / (1 + Math.pow(f / 1500, 1.1)) + 0.05, pan = clamp((m - 62) / 60 + (r() - 0.5) * 0.7, -0.7, 0.7), de = (0.35 + 0.5 * r()) * f / 1731 * 0.8; // about 0.5 to 1 cent
    modes.push({ f: f - de / 2, a: a * 0.62, t: t * 0.42, pan, ph: 0 }, { f: f + de / 2, a: a * 0.34, t: t * 1.15, pan: -pan * 0.6, ph: 0.35 });
  }
  const amp = 0.3 * Math.pow(vel, 1.15) * Math.pow(2, (m - 60) / 48); for (const k of modes) k.a *= amp;
  const o = modal(modes, { dur: pedal ? Math.max(dur, 0.2) + 5 : dur, damp: pedal ? 1.6 : 0.22, attack: 0.0045 - 0.0025 * vel });
  if (noise > 0) { // hammer thump in the wood, and the brush of felt
    const g = noise * 0.055 * Math.pow(vel, 0.9), body = modal([[84, 0.13], [131, 0.1], [196, 0.075], [287, 0.05], [412, 0.035]].map(([f, t], i) => ({ f: f * (0.97 + 0.06 * r()), a: g / (1 + i * 0.6), t, pan: (r() - 0.5) * 0.5, ph: 0 })), { attack: 0.002 });
    mixInto(o, body, 0, 1); mixInto(o, tap(0.05, 180, 1400 + 1500 * vel, seed + m, 0.009), 0, g * 0.5, clamp((m - 62) / 60, -0.5, 0.5));
  }
  return o;
}
/** Harp / soft nylon string. */
export function harp({ m, dur = 3, vel = 0.5, seed = 1, damp = 0 }) {
  m = midi(m); const f0 = hz(m), r = rng(seed * 23 + m), cut = (900 + 2600 * vel) * Math.pow(2, (m - 60) / 30), T = 4.6 * Math.pow(2, -(m - 50) / 20), modes = [];
  for (let n = 1; n <= 36; n++) { const f = n * f0 * Math.sqrt(1 + 0.00005 * n * n); if (f > 12000) break; const a = Math.abs(Math.sin(n * Math.PI * 0.31)) / Math.pow(n, 1.25) * Math.exp(-f / cut) * (1 + 0.35 * bump(f, 210, 0.4)), t = T / (1 + Math.pow(f / 1300, 0.9)) + 0.03; if (a < 2e-5) continue; const pan = (r() - 0.5) * 0.6;
    modes.push({ f, a: a * 0.7, t: t * 0.6, pan, ph: 0 }, { f: f * 1.0003 + 0.12, a: a * 0.3, t: t * 1.2, pan: -pan, ph: 0.3 }); }
  for (const k of modes) k.a *= 0.42 * Math.pow(vel, 1.1);
  const o = modal(modes, { dur: damp ? dur : 60, damp: damp || 1, attack: 0.0016 }); return mixInto(o, tap(0.03, 600, 4200, seed * 3 + m, 0.005), 0, 0.03 * vel);
}
/** Kalimba: warm tine with a wooden box under it. */
export function kalimba({ m, vel = 0.5, seed = 1 }) {
  m = midi(m); const f = hz(m), r = rng(seed * 29 + m), T = 1.7 * Math.pow(2, -(m - 62) / 24), a = 0.36 * Math.pow(vel, 1.1), hi = 0.4 + vel;
  const o = modal([{ f, a, t: T }, { f: f * 1.0011, a: a * 0.35, t: T * 1.3, pan: 0.4 }, { f: f * 2.01, a: a * 0.07, t: T * 0.5, pan: -0.3 }, { f: f * 5.42, a: a * 0.075 * hi, t: 0.16, pan: 0.3 }, { f: f * 8.9, a: a * 0.03 * hi, t: 0.07, pan: -0.4 }, { f: 165 + 12 * r(), a: a * 0.22, t: 0.09 }, { f: 322 + 20 * r(), a: a * 0.12, t: 0.06 }], { attack: 0.0014 });
  return mixInto(o, tap(0.02, 900, 5200, seed + m, 0.0035), 0, 0.05 * vel);
}
/** Glassy mallet: vibraphone-like bar (1 : 4 : 10) with a wine-glass partial and slow beating. soft = 0..1 rounds the strike. */
export function glass({ m, vel = 0.5, seed = 1, soft = 0.5, long = 1 }) {
  m = midi(m); const f = hz(m), r = rng(seed * 37 + m), T = 4.4 * long * Math.pow(2, -(m - 72) / 20), a = 0.26 * Math.pow(vel, 1.1), h = (1 - 0.75 * soft) * (0.35 + vel), b = 0.7 + r() * 0.9, p = () => (r() - 0.5) * 1.1;
  return modal([{ f: f - b / 2, a: a * 0.6, t: T, pan: -0.45 }, { f: f + b / 2, a: a * 0.5, t: T * 0.9, pan: 0.45, ph: 0.6 }, { f: f * 2.002, a: a * 0.08, t: T * 0.6, pan: p() }, { f: f * 2.74, a: a * 0.1 * h, t: T * 0.3, pan: p() }, { f: f * 4.003, a: a * 0.24 * h, t: T * 0.24, pan: p() }, { f: f * 6.2, a: a * 0.05 * h, t: 0.22, pan: p() }, { f: f * 10.1, a: a * 0.045 * h, t: 0.09, pan: p() }], { attack: 0.0015 + 0.006 * soft });
}
/** Plucked low string, for a walking bass. */
export function pizz({ m, vel = 0.5, seed = 1 }) {
  m = midi(m); const f0 = hz(m), r = rng(seed * 41 + m), modes = []; for (let n = 1; n <= 20; n++) { const f = n * f0 * (1 + 0.0002 * n * n), a = Math.abs(Math.sin(n * Math.PI * 0.22)) / Math.pow(n, 1.2) * Math.exp(-f / (420 + 900 * vel)) * (1 + bump(f, 100, 0.5) + 0.6 * bump(f, 230, 0.4)); if (f < 5000 && a > 1e-4) modes.push({ f, a: a * 0.5 * Math.pow(vel, 1.1), t: (0.9 * Math.pow(2, -(m - 38) / 24)) / (1 + f / 700) + 0.03, pan: (r() - 0.5) * 0.35 }); }
  return mixInto(modal(modes, { attack: 0.0025 }), tap(0.03, 150, 1600, seed + m, 0.006), 0, 0.05 * vel);
}
/** Small wooden tick. pitch is a ratio. */
export function wood({ vel = 0.5, pitch = 1, seed = 1 }) {
  const r = rng(seed * 43), a = 0.22 * vel; return mixInto(modal([[610, 0.05, 1], [1270, 0.032, 0.6], [2210, 0.02, 0.35 * vel], [3650, 0.012, 0.2 * vel]].map(([f, t, g]) => ({ f: f * pitch * (0.97 + 0.06 * r()), a: a * g, t, pan: (r() - 0.5) * 0.4, ph: r() })), { attack: 0.0008 }), tap(0.012, 800, 5000, seed, 0.002), 0, 0.05 * vel);
}
/** Soft orchestral bass drum. */
export function drum({ vel = 0.6, f = 52, seed = 1, long = 1 }) {
  const a = 0.5 * Math.pow(vel, 1.1), o = modal([[1, 1.5, 1], [1.59, 0.7, 0.45], [2.14, 0.42, 0.28], [2.65, 0.3, 0.2], [3.5, 0.18, 0.12]].map(([k, t, g], i) => ({ f: f * k, a: a * g, t: t * long, pan: i ? (i & 1 ? 0.25 : -0.25) : 0 })), { attack: 0.006 });
  mixInto(o, modal([{ f: f * 1.5, a: a * 0.35, t: 0.12 }], { attack: 0.004 })); return mixInto(o, tap(0.09, 60, 260 + 900 * vel, seed, 0.02), 0, 0.22 * vel);
}
/** Heartbeat-like pulse, felt more than heard: two soft thumps. gap = seconds between them. */
export function pulse({ vel = 0.5, gap = 0.27, seed = 1, second = 0.62 }) {
  const o = stereo(gap + 0.75), one = (t, g, f) => {
    const n = mono(0.6); let p = 0; for (let i = 0; i < n.length; i++) { const s = i / SR; p += TAU * f * (1 + 0.9 * Math.exp(-s / 0.022)) / SR; n[i] = (Math.sin(p) + 0.22 * Math.sin(2 * p + 0.4) + 0.08 * Math.sin(3 * p)) * Math.exp(-s / 0.085) * clamp(s / 0.006); }
    mixInto(o, fades(n, 0.001, 0.05), t, g * 0.42); mixInto(o, tap(0.12, 50, 190, seed + t * 100, 0.03), t, g * 0.35);
  }; one(0, vel, 47); if (second > 0) one(gap, vel * second, 56); return o;
}
/** Brush on skin: a soft sweep of noise. */
export function brush({ vel = 0.4, dur = 0.22, seed = 1, bright = 1 }) {
  const o = [white(dur, seed), white(dur, seed + 1)]; highpass(o, 1800); svf(o, 'bp', 4200 * bright, 0.6); return gain(shape(o, t => Math.pow(clamp(t / (dur * 0.3)), 1.5) * Math.exp(-Math.max(0, t - dur * 0.3) * 5 / dur) * clamp((dur - t) / 0.02)), 0.16 * vel);
}

// ---- sustained -------------------------------------------------------------------------------
const swellEnv = (a, dur, r, s = 0.85) => adsr(a, 1.5, s, r, dur);
/** Warm analogue-style pad. tone = 0 dark .. 1 open, or a function of seconds. */
export const pad = ({ m, dur, vel = 0.5, attack = 1.4, release = 2.2, tone = 0.3, seed = 1, players = 7, cents = 8, level = () => 1 }) => ensemble({ m, dur, vel, release, seed, players, cents, drift: 5, spread: 0.95, shimmer: 0.3, core: 0.45, env: ((e) => t => e(t) * level(t))(swellEnv(attack, dur, release, 0.9)), tone: typeof tone === 'function' ? tone : t => tone + 0.12 * wander(t, 0.18, seed),
  dark: (n, f) => Math.pow(n, -2.1) * roll(f, 700), bright: (n, f) => Math.pow(n, -1.25) * roll(f, 2100) });
const fiddle = f => 0.55 + 0.9 * bump(f, 285, 0.3) + 0.8 * bump(f, 480, 0.28) + 0.55 * bump(f, 1050, 0.4) + 0.75 * bump(f, 2500, 0.45), bigBox = f => 0.5 + 0.9 * bump(f, 105, 0.35) + 0.8 * bump(f, 205, 0.3) + 0.6 * bump(f, 420, 0.35) + 0.45 * bump(f, 950, 0.4) + 0.5 * bump(f, 2100, 0.45);
function bowNoise(o, m, vel, env, seed, g) { const n = [pink(o[0].length / SR, seed + 71), pink(o[0].length / SR, seed + 72)], f = clamp(hz(midi(m)) * 6, 1200, 4200); svf(n, 'bp', f, 0.7); shape(n, env); return mixInto(o, n, 0, g * vel); }
/** String section, from a whisper to a full swell. press = 0 airy (sul tasto) .. 1 strained. */
export function strings({ m, dur, vel = 0.5, attack = 0.7, release = 0.9, tone = 0.35, press = 0.3, seed = 1, players = 8, vib = 13, level = null }) {
  const body = midi(m) < 55 ? bigBox : fiddle, e0 = swellEnv(attack, dur, release, 0.92), env = level ? t => e0(t) * level(Math.min(t, dur)) : e0, tn = typeof tone === 'function' ? tone : t => tone * (0.55 + 0.45 * env(t));
  const o = ensemble({ m, dur, vel, release, seed, players, cents: 9, drift: 4, vib: [5.3, vib, 0.5], spread: 0.85, shimmer: 0.22, tables: 4, env, tone: tn, dark: (n, f) => Math.pow(n, -1.7) * roll(f, 1100) * body(f), bright: (n, f) => Math.pow(n, -1.05 + 0.2 * press) * roll(f, 4200) * body(f) });
  return bowNoise(o, m, vel, env, seed, 0.035 + 0.05 * press);
}
/** Solo cello for melodies. from = previous pitch, to slide out of it. */
export function cello({ m, dur, vel = 0.6, attack = 0.13, release = 0.35, tone = 0.45, press = 0.35, from = null, vib = 19, seed = 1, level = null }) {
  const e0 = adsr(attack, 0.6, 0.86, release, dur), env = level ? t => e0(t) * level(Math.min(t, dur)) : e0;
  const o = ensemble({ m, dur, vel: vel * 0.9, release, seed, players: 2, tables: 2, core: 0.8, cents: 1.6, drift: 5, vib: [5.1, vib, 0.35], spread: 0.22, shimmer: 0.1, from, glide: 0.045, env, tone: t => tone * (0.6 + 0.4 * env(t)) + 0.25 * Math.exp(-t / 0.08), dark: (n, f) => Math.pow(n, -1.35) * roll(f, 1300) * bigBox(f), bright: (n, f) => Math.pow(n, -0.75 + 0.15 * press) * roll(f, 3600) * bigBox(f) });
  return bowNoise(o, m, vel, env, seed, 0.05 + 0.06 * press);
}
const vowel = fs => f => fs.reduce((s, [c, b, a]) => s + a / (1 + Math.pow((f - c) / b, 2)), 0.012), OO = vowel([[330, 110, 1], [780, 130, 0.22], [2350, 220, 0.02]]), AH = vowel([[620, 150, 1], [1060, 170, 0.5], [2650, 300, 0.085], [3300, 300, 0.05]]), MM = vowel([[250, 90, 1], [1000, 200, 0.05], [2100, 250, 0.015]]);
/** Wordless choir. open = 0 hum/"oo" .. 1 "ah", number or function of seconds. */
export function choir({ m, dur, vel = 0.5, attack = 1.1, release = 1.3, open = 0.3, seed = 1, players = 9, hum = false }) {
  const env = swellEnv(attack, dur, release, 0.9), op = typeof open === 'function' ? open : t => open * (0.5 + 0.5 * env(t)), src = n => Math.pow(n, -0.85);
  const o = ensemble({ m, dur, vel, release, seed, players, cents: 13, core: 0.2, drift: 8, vib: [5.0, 17, 0.6], spread: 0.95, shimmer: 0.25, tables: 4, env, tone: op, dark: (n, f) => src(n) * (hum ? MM : OO)(f), bright: (n, f) => src(n) * AH(f) });
  const air = [pink(o[0].length / SR, seed + 5), pink(o[0].length / SR, seed + 6)]; filter(air, [biquad('bandpass', 1500, 0.5), biquad('peak', 2900, 1.2, 8)]); shape(air, env); return mixInto(o, air, 0, 0.05 * vel);
}
/** Bowed glass / harmonics: nearly pure, very high, slow. */
export const glassPad = ({ m, dur, vel = 0.4, attack = 1.6, release = 2, seed = 1, players = 5 }) => ensemble({ m, dur, vel: vel * 0.7, release, seed, players, cents: 5, drift: 6, vib: [4.2, 5, 0.8], spread: 1, shimmer: 0.45, env: swellEnv(attack, dur, release, 0.95), tone: t => 0.3 + 0.3 * wander(t, 0.3, seed), dark: n => (n === 1 ? 1 : 0.02 / n), bright: n => (n === 1 ? 1 : n === 2 ? 0.18 : n === 3 ? 0.1 : 0.03 / n) });
/** Soft round bass, with just enough overtones for small speakers. */
export function bass({ m, dur, vel = 0.6, attack = 0.09, release = 0.5, tone = 0.35, sustain = 0.45, seed = 1 }) {
  const o = ensemble({ m, dur, vel: vel * 1.15, release, seed, players: 1, tables: 1, drift: 2, spread: 0, shimmer: 0.06, env: adsr(attack, 5, sustain, release, dur), tone: t => tone * (0.5 + 0.5 * Math.exp(-t / 0.7)), dark: (n, f) => [0, 1, 0.22, 0.07][n] || 0.05 / (n * n) * roll(f, 400), bright: (n, f) => [0, 1, 0.55, 0.32, 0.16][n] || 0.5 / (n * n) * roll(f, 900) });
  return saturate(o, 1.7);
}
/** Air: a slow breath. from/to = centre of the band in Hz, dir 'in' rises and stops, 'out' starts and falls away. */
export function breath({ dur = 2.4, vel = 0.4, seed = 1, from = 700, to = 1500, dir = 'out' }) {
  const o = [pink(dur, seed), pink(dur, seed + 1)], f = t => lerp(from, to, t / dur); svf(o, 'bp', f, 0.55); highpass(o, 240); lowpass(o, 6500);
  const e = dir === 'in' ? t => Math.pow(clamp(t / (dur * 0.8)), 1.6) * Math.pow(clamp((dur - t) / (dur * 0.2)), 1.2) : t => Math.pow(clamp(t / (dur * 0.22)), 1.4) * Math.pow(clamp((dur - t) / (dur * 0.78)), 1.8);
  shape(o, t => e(t) * (1 + 0.2 * wander(t, 5, seed))); return gain(o, 0.5 * vel);
}
export const INSTRUMENTS = { felt, harp, kalimba, glass, pizz, wood, drum, pulse, brush, pad, strings, cello, choir, glassPad, bass, breath };
