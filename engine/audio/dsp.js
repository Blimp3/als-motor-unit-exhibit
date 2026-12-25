// Soma engine: signal processing for sound. Own code, no Web Audio graph, so every render is identical.
// Convention: mono = Float32Array, stereo = [left, right], 48 kHz, times in seconds. Functions named `...Fx` return only the
// processed (wet) signal; everything else works in place and returns its input, so calls can be chained.
import { clamp, lerp, rng, noise3, TAU } from '../math.js';

export const SR = 48000;
export const db = x => Math.pow(10, x / 20);                          // decibels → gain
export const toDb = a => 20 * Math.log10(Math.max(a, 1e-12));         // gain → decibels
export const hz = m => 440 * Math.pow(2, (m - 69) / 12);              // MIDI number → Hz
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'F#3' → 54, 'Bb2' → 46, numbers pass through. C4 = 60. */
export const midi = s => { if (typeof s === 'number') return s; const [, l, a, o] = /^([A-G])(#|b)?(-?\d)$/.exec(s); return 12 * (+o + 1) + NOTE[l] + (a === '#' ? 1 : a === 'b' ? -1 : 0); };

// ---- buffers ---------------------------------------------------------------------------------
export const mono = sec => new Float32Array(Math.max(1, Math.ceil(sec * SR)));
export const stereo = sec => [mono(sec), mono(sec)];
export const like = b => Array.isArray(b) ? b.map(c => new Float32Array(c.length)) : new Float32Array(b.length);
export const copy = b => Array.isArray(b) ? b.map(c => c.slice()) : b.slice();
const each = (b, f) => { Array.isArray(b) ? b.forEach(f) : f(b, 0); return b; };
export const gain = (b, g) => each(b, c => { for (let i = 0; i < c.length; i++) c[i] *= g; });
/** Equal-power pan: -1 left .. 1 right → [gl, gr]. The centre keeps unity gain. */
export const panGains = p => { const a = (clamp(p, -1, 1) + 1) * Math.PI / 4; return [Math.cos(a) * Math.SQRT2, Math.sin(a) * Math.SQRT2]; };
/** Add a stereo (or mono) clip into a stereo buffer at `t` seconds. Stereo clips keep their own image and are balanced by pan. */
export function mixInto(dst, src, t = 0, g = 1, pan = 0) {
  const at = Math.round(t * SR), pg = panGains(pan), S = Array.isArray(src) ? src : [src, src];
  for (let c = 0; c < 2; c++) { const d = dst[c], s = S[c], k = g * (Array.isArray(src) ? Math.min(1.2, pg[c]) : pg[c]), a = Math.max(0, -at), n = Math.min(s.length, d.length - at); for (let i = a; i < n; i++) d[at + i] += s[i] * k; }
  return dst;
}
/** Cosine fades at both ends, so nothing ever starts or stops with a click. */
export const fades = (b, fin = 0.002, fout = 0.01) => each(b, c => {
  const n = c.length, a = Math.min(n, Math.round(fin * SR)), z = Math.min(n, Math.round(fout * SR));
  for (let i = 0; i < a; i++) c[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / a);
  for (let i = 0; i < z; i++) c[n - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / z);
});
export const peak = b => { let m = 0; each(b, c => { for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > m) m = a; } }); return m; };
export const rms = b => { let s = 0, n = 0; each(b, c => { for (let i = 0; i < c.length; i++) s += c[i] * c[i]; n += c.length; }); return Math.sqrt(s / Math.max(1, n)); };
/** Scale a clip so its peak is p. Used to give every sound effect a known level. */
export const normalise = (b, p = 0.8) => { const m = peak(b); return m > 0 ? gain(b, p / m) : b; };
/** Mid/side width: 0 mono, 1 unchanged. `below` folds the lows to the middle (Hz). */
export function width(s, w = 1, below = 0) {
  const [L, R] = s, n = L.length, k = below ? 1 - Math.exp(-TAU * below / SR) : 0; let z1 = 0, z2 = 0;
  for (let i = 0; i < n; i++) { const m = (L[i] + R[i]) * 0.5; let d = (L[i] - R[i]) * 0.5 * w; if (k) { z1 += k * (d - z1); z2 += k * (z1 - z2); d -= z2; } L[i] = m + d; R[i] = m - d; }
  return s;
}

// ---- control curves --------------------------------------------------------------------------
/** Value of a breakpoint list [[t, v, bend?], ...] at t. bend: 'exp' (equal ratios, for gain and Hz), 'lin', default smooth cosine. */
export function curveAt(pts, t) {
  if (typeof pts === 'number') return pts; const n = pts.length; if (t <= pts[0][0]) return pts[0][1]; if (t >= pts[n - 1][0]) return pts[n - 1][1];
  let i = 1; while (t > pts[i][0]) i++; const [a, x] = pts[i - 1], [b, y, bend] = pts[i], u = (t - a) / (b - a || 1e-9);
  return bend === 'lin' ? lerp(x, y, u) : bend === 'exp' ? x * Math.pow(Math.max(y, 1e-5) / Math.max(x, 1e-5), u) : lerp(x, y, 0.5 - 0.5 * Math.cos(Math.PI * u));
}
const CB = 32; // control block: slow things are evaluated every 32 samples and joined by straight lines
/** Multiply a buffer by a gain curve: function of seconds or breakpoint list. */
export function shape(b, f) {
  const fn = typeof f === 'function' ? f : t => curveAt(f, t);
  return each(b, c => { let g = fn(0); for (let i = 0; i < c.length; i += CB) { const h = fn((i + CB) / SR), d = (h - g) / CB, e = Math.min(c.length, i + CB); for (let j = i; j < e; j++) { c[j] *= g; g += d; } g = h; } });
}
/** Attack / decay / sustain / release as a function of seconds. `len` = time until release. */
export const adsr = (a, d, s, r, len) => t => { const on = t < a ? 0.5 - 0.5 * Math.cos(Math.PI * t / a) : s + (1 - s) * Math.exp(-(t - a) * 4 / Math.max(d, 1e-4)); if (t <= len) return on; const u = (t - len) / r; return u >= 1 ? 0 : (len < a ? 0.5 - 0.5 * Math.cos(Math.PI * len / a) : on) * Math.pow(0.5 + 0.5 * Math.cos(Math.PI * u), 1.6); };
/** Smooth random walk between -1 and 1, `rate` turns per second. */
export const wander = (t, rate, seed) => clamp(noise3(t * rate + 17.3 * seed, seed * 7.71, 3.3) * 1.6, -1, 1);

// ---- noise -----------------------------------------------------------------------------------
export function white(sec, seed = 1) { const b = mono(sec), r = rng(seed); for (let i = 0; i < b.length; i++) b[i] = r() * 2 - 1; return b; }
export function pink(sec, seed = 1) { // Paul Kellet's three-pole approximation
  const b = white(sec, seed); let p0 = 0, p1 = 0, p2 = 0;
  for (let i = 0; i < b.length; i++) { const w = b[i]; p0 = 0.99765 * p0 + w * 0.099046; p1 = 0.963 * p1 + w * 0.2965164; p2 = 0.57 * p2 + w * 1.0526913; b[i] = (p0 + p1 + p2 + w * 0.1848) * 0.25; }
  return b;
}

// ---- FFT and band-limited waves --------------------------------------------------------------
const tw = {}; // twiddle tables by size
/** In-place complex FFT, power-of-two length. */
export function fft(re, im) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  const T = tw[n] ||= Float64Array.from({ length: n }, (_, i) => i < n / 2 ? Math.cos(TAU * i / n) : -Math.sin(TAU * (i - n / 2) / n)), h2 = n / 2;
  for (let len = 2; len <= n; len <<= 1) { const h = len >> 1, s = n / len; for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) { const c = T[k * s], d = T[h2 + k * s], a = i + k, b = a + h, x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } }
}
export const TABLE = 4096;
/** One cycle of a wave holding only the harmonics that fit below 17 kHz at pitch f0, so it can never alias. amp(n, hz) gives each harmonic's level.
 *  RMS is normalised to 1, which keeps dark and bright tables equally loud. The phase set comes from `seed`: tables that share it can be cross-faded. */
export function waveTable(f0, amp, seed = 1) {
  const re = new Float64Array(TABLE), im = new Float64Array(TABLE), r = rng(seed), N = Math.min(TABLE / 2 - 1, Math.max(1, Math.floor(17000 / f0))); let e = 0;
  for (let n = 1; n <= N; n++) { const a = amp(n, n * f0), p = TAU * r(); re[n] = a * Math.cos(p); im[n] = a * Math.sin(p); e += a * a / 2; }
  fft(re, im); const o = new Float32Array(TABLE + 1), k = 1 / Math.sqrt(e || 1); for (let i = 0; i < TABLE; i++) o[i] = re[i] * k; o[TABLE] = o[0]; return o;
}
/** Harmonic recipes for waveTable. */
export const waves = { sine: n => (n === 1 ? 1 : 0), saw: n => 1 / n, square: n => (n & 1 ? 1 / n : 0), tri: n => (n & 1 ? 1 / (n * n) : 0) };
/** Plain oscillator: f is Hz or a function of seconds. For richer tones use instruments.js `ensemble`. */
export function osc(sec, f, amp = waves.sine, seed = 1) {
  const o = mono(sec), fn = typeof f === 'function' ? f : () => f; let top = 1; for (let t = 0; t <= sec; t += sec / 32 + 1e-9) top = Math.max(top, fn(t));
  const T = waveTable(top, amp, seed); let p = 0, a = fn(0) * TABLE / SR;
  // The table's phases are random, so start at a rising zero crossing: no click even with a hard attack.
  for (let i = 0, best = 9; i < TABLE; i++) { const v = Math.abs(T[i]); if (T[i + 1] > T[i] && v < best) { best = v; p = i; } }
  for (let i = 0; i < o.length; i += CB) { const b = fn((i + CB) / SR) * TABLE / SR, d = (b - a) / CB, e = Math.min(o.length, i + CB); for (let j = i; j < e; j++) { const q = p | 0; o[j] = T[q] + (T[q + 1] - T[q]) * (p - q); p += a; if (p >= TABLE) p -= TABLE; a += d; } a = b; }
  return gain(o, Math.SQRT1_2);
}

// ---- filters ---------------------------------------------------------------------------------
/** Biquad coefficients (Audio EQ Cookbook). type: lowpass highpass bandpass notch peak lowshelf highshelf allpass. g in dB. */
export function biquad(type, f, q = Math.SQRT1_2, g = 0) {
  const w = TAU * clamp(f, 5, SR * 0.49) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, g / 40), s = 2 * Math.sqrt(A) * al; let b;
  if (type === 'lowpass') b = [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al];
  else if (type === 'highpass') b = [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + al, -2 * c, 1 - al];
  else if (type === 'bandpass') b = [al, 0, -al, 1 + al, -2 * c, 1 - al];
  else if (type === 'notch') b = [1, -2 * c, 1, 1 + al, -2 * c, 1 - al];
  else if (type === 'allpass') b = [1 - al, -2 * c, 1 + al, 1 + al, -2 * c, 1 - al];
  else if (type === 'peak') b = [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A];
  else if (type === 'lowshelf') b = [A * (A + 1 - (A - 1) * c + s), 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - s), A + 1 + (A - 1) * c + s, -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - s];
  else if (type === 'highshelf') b = [A * (A + 1 + (A - 1) * c + s), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - s), A + 1 - (A - 1) * c + s, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - s];
  else throw new Error('biquad type ' + type);
  return [b[0] / b[3], b[1] / b[3], b[2] / b[3], b[4] / b[3], b[5] / b[3]];
}
/** Run biquads (one or a list) over a buffer, in place. */
export function filter(b, coefs) {
  const list = typeof coefs[0] === 'number' ? [coefs] : coefs;
  return each(b, x => { for (const [b0, b1, b2, a1, a2] of list) { let z1 = 0, z2 = 0; for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; } } });
}
export const lowpass = (b, f, q) => filter(b, biquad('lowpass', f, q));
export const highpass = (b, f, q) => filter(b, biquad('highpass', f, q));
/** State-variable filter (trapezoidal), safe to sweep fast. f: Hz, function of seconds, or breakpoints. type lp | bp | hp. */
export function svf(b, type, f, q = 0.8) {
  const fn = typeof f === 'function' ? f : t => curveAt(f, t), k = 1 / q, M = 16;
  return each(b, x => {
    let s1 = 0, s2 = 0, g = 0, a1 = 0, a2 = 0, a3 = 0;
    for (let i = 0; i < x.length; i++) {
      if (i % M === 0) { g = Math.tan(Math.PI * clamp(fn(i / SR), 10, 20000) / SR); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }
      const v0 = x[i], v3 = v0 - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
      x[i] = type === 'lp' ? v2 : type === 'bp' ? v1 * k : v0 - k * v1 - v2;
    }
  });
}
/** Split into low / mid / high with 4th-order Linkwitz-Riley crossovers. The three bands add back up to a flat response. */
export function split3(b, f1, f2) {
  const lp = f => [biquad('lowpass', f), biquad('lowpass', f)], hp = f => [biquad('highpass', f), biquad('highpass', f)];
  const lo = filter(copy(b), lp(f1)), up = filter(copy(b), hp(f1)), mid = filter(copy(up), lp(f2)), hi = filter(up, hp(f2)); filter(lo, biquad('allpass', f2)); return [lo, mid, hi];
}
export const dcBlock = b => highpass(b, 16);

// ---- delay, chorus, saturation ---------------------------------------------------------------
/** Echoes that cross from side to side. damp = Hz of the low-pass inside the loop. */
export function delayFx(s, { time = 0.45, feedback = 0.4, damp = 2600, cut = 180, cross = 1 } = {}) {
  const n = s[0].length, o = [new Float32Array(n), new Float32Array(n)], D = Math.round(time * SR), a = 1 - Math.exp(-TAU * damp / SR), h = 1 - Math.exp(-TAU * cut / SR), l = [0, 0], u = [0, 0];
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) { let x = i >= D ? s[c][i - D] + feedback * lerp(o[c][i - D], o[1 - c][i - D], cross) : 0; l[c] += a * (x - l[c]); u[c] += h * (l[c] - u[c]); o[c][i] = l[c] - u[c]; }
  return o;
}
/** Slow multi-voice chorus. Returns the wet signal only; left and right move in opposite directions, so it folds to mono safely. */
export function chorusFx(s, { rate = 0.31, depth = 0.0035, base = 0.014, voices = 3 } = {}) {
  const n = s[0].length, o = like(s);
  for (let c = 0; c < 2; c++) for (let v = 0; v < voices; v++) {
    const x = s[c], y = o[c], ph = TAU * (v / voices + c * 0.25), r = rate * (1 + v * 0.17); let d = (base + depth * Math.sin(ph)) * SR;
    for (let i = 0; i < n; i += CB) { const e = (base * (1 + v * 0.3) + depth * Math.sin(ph + TAU * r * (i + CB) / SR)) * SR, k = (e - d) / CB, m = Math.min(n, i + CB); if (i === 0) d = e; for (let j = i; j < m; j++) { const p = j - d; if (p >= 0) { const q = p | 0; y[j] += (x[q] + (x[q + 1] - x[q]) * (p - q)) / voices; } d += k; } d = e; }
  }
  return o;
}
/** Soft tape-like saturation, y = tanh(drive x) / drive. First-order antiderivative anti-aliasing keeps it clean without oversampling. */
export const saturate = (b, drive = 1.5) => each(b, x => {
  const F = v => { const a = Math.abs(v); return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2; }; let p = 0, Fp = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i] * drive, Fv = F(v), d = v - p; x[i] = (Math.abs(d) > 1e-4 ? (Fv - Fp) / d : Math.tanh((v + p) / 2)) / drive; p = v; Fp = Fv; }
});

// ---- reverb ----------------------------------------------------------------------------------
/** Lush stereo hall: pre-delay, input diffusers, early reflections (tapped half way through them, so they never slap), then 16 delay lines feeding each other through a Hadamard matrix
 *  (energy-preserving, so the tail is dense and never rings). Each line has its own decay per band and a slow wobble.
 *  t60 = decay of the mids in seconds, lo / hi = decay of lows and highs relative to it, damp = where the highs begin (Hz). Returns wet only. */
export function reverbFx(s, { t60 = 3.6, lo = 1.1, hi = 0.35, damp = 3200, pre = 0.022, size = 1, mod = 0.6, early = 0.5, cut = 110, seed = 5 } = {}) {
  const n = s[0].length, oL = new Float32Array(n), oR = new Float32Array(n), eL = new Float32Array(n), eR = new Float32Array(n), r = rng(seed), N = 16;
  const prime = v => { v = Math.max(3, Math.round(v)) | 1; for (; ; v += 2) { let ok = true; for (let d = 3; d * d <= v; d += 2) if (v % d === 0) { ok = false; break; } if (ok) return v; } };
  // Diffusers: short all-pass delays, different on each side.
  const AP = [4.77, 7.31, 11.9, 17.3].flatMap((ms, i) => [0, 1].map(c => ({ c, b: new Float32Array(prime(ms * SR / 1000 * size * (c ? 1.07 : 0.97))), i: 0, g: i < 2 ? 0.7 : 0.6 })));
  // Lines from 27 to 97 ms, spaced by equal ratios and nudged so no two share a common period.
  const len = Array.from({ length: N }, (_, i) => prime(SR * size * 0.027 * Math.pow(3.6, (i + r() * 0.6) / (N - 0.4)))), M = 1 << 14, MASK = M - 1, buf = new Float32Array(N * M);
  const gm = new Float64Array(N), kl = new Float64Array(N), kh = new Float64Array(N), zl = new Float64Array(N), zh = new Float64Array(N), sgL = new Float64Array(N), sgR = new Float64Array(N), al = 1 - Math.exp(-TAU * 220 / SR), ah = 1 - Math.exp(-TAU * damp / SR);
  for (let i = 0; i < N; i++) { const g = T => Math.pow(10, -3 * len[i] / SR / T); gm[i] = g(t60); kl[i] = g(t60 * lo) - gm[i]; kh[i] = g(t60 * hi); sgL[i] = (i & 1 ? -1 : 1) * (i & 4 ? -1 : 1) / 4; sgR[i] = (i & 2 ? -1 : 1) * (i & 8 ? -1 : 1) / 4; }
  const taps = Array.from({ length: 14 }, (_, i) => ({ d: Math.round(SR * size * (0.004 + 0.058 * Math.pow((i + r()) / 14, 1.25))), g: (r() < 0.5 ? -1 : 1) * 0.5 * Math.exp(-i * 0.13), c: i & 1 }));
  const P = Math.round(pre * SR), dl = new Float64Array(N), ph = Array.from({ length: N }, () => TAU * r()), rt = Array.from({ length: N }, () => 0.13 + 0.55 * r()), hp = biquad('highpass', cut, 0.6), h = [0, 0, 0, 0], V = new Float64Array(N * CB), A = new Float64Array(CB), B = new Float64Array(CB); let w = 0, el = 0, er = 0;
  const modAt = (k, i) => len[k] + mod * 9 * Math.sin(ph[k] + TAU * rt[k] * i / SR); for (let k = 0; k < N; k++) dl[k] = modAt(k, 0);
  // Every delay is longer than one 32-sample block, so whole blocks can run line by line. That is what makes it fast. (Keep size above 0.1.)
  for (let s0 = 0; s0 < n; s0 += CB) {
    const nb = Math.min(CB, n - s0);
    for (let i = 0; i < nb; i++) {
      const q = s0 + i - P; let a = q >= 0 ? s[0][q] : 0, b = q >= 0 ? s[1][q] : 0;
      const y = hp[0] * a + h[0]; h[0] = hp[1] * a - hp[3] * y + h[1]; h[1] = hp[2] * a - hp[4] * y; a = y; const z = hp[0] * b + h[2]; h[2] = hp[1] * b - hp[3] * z + h[3]; h[3] = hp[2] * b - hp[4] * z; b = z;
      for (let k = 0; k < AP.length; k++) { const D = AP[k], x = D.c ? b : a, o = D.b[D.i], y = o - D.g * x; D.b[D.i] = x + D.g * y; if (++D.i === D.b.length) D.i = 0; if (D.c) b = y; else a = y; if (k === 3) { el += 0.4 * (a - el); er += 0.4 * (b - er); eL[s0 + i] = el; eR[s0 + i] = er; } }
      A[i] = a; B[i] = b;
    }
    for (let k = 0; k < N; k++) {
      let d = dl[k], l = zl[k], g = zh[k]; const e = modAt(k, s0 + CB), dd = (e - d) / CB, o = k * M, v = k * CB, m = gm[k], u = kh[k], t = kl[k], sl = sgL[k], sr = sgR[k];
      for (let i = 0; i < nb; i++) { const p = w + i - d + M, j = p | 0, x0 = buf[o + (j & MASK)], x = x0 + (buf[o + ((j + 1) & MASK)] - x0) * (p - j); d += dd; l += al * (x - l); g += ah * (x - g); const y = m * g + u * (x - g) + t * l; V[v + i] = y; oL[s0 + i] += y * sl; oR[s0 + i] += y * sr; } // mids g, highs x - g, extra lows l
      dl[k] = e; zl[k] = l; zh[k] = g;
    }
    for (let m = 1; m < N; m <<= 1) for (let k = 0; k < N; k += m << 1) for (let j = k; j < k + m; j++) { const a = j * CB, b = (j + m) * CB; for (let i = 0; i < nb; i++) { const x = V[a + i], y = V[b + i]; V[a + i] = x + y; V[b + i] = x - y; } }
    for (let k = 0; k < N; k++) { const o = k * M, v = k * CB, X = k & 1 ? B : A, g = k & 2 ? -0.5 : 0.5; for (let i = 0; i < nb; i++) buf[o + ((w + i) & MASK)] = V[v + i] * 0.25 + X[i] * g; }
    w = (w + nb) & MASK;
  }
  if (early > 0) for (const { d, g, c } of taps) { const x = c ? eR : eL, y = c ? oR : oL, z = c ? oL : oR, D = d, e = g * early; for (let i = D; i < n; i++) { y[i] += x[i - D] * e; z[i] += x[i - D] * e * 0.35; } }
  return [oL, oR];
}

// ---- dynamics --------------------------------------------------------------------------------
/** Gain-reduction trace of a compressor listening to `key` (mono or stereo). Returns gains, one per sample.
 *  threshold/knee/range in dB, look = seconds the gain moves ahead of the sound, hold keeps it down between syllables. */
export function gainTrace(key, { threshold = -24, ratio = 3, knee = 8, attack = 0.01, release = 0.15, hold = 0, range = 60, look = 0, window = 0.006 } = {}) {
  const K = Array.isArray(key) ? key : [key], n = K[0].length, g = new Float32Array(n), aw = 1 - Math.exp(-1 / (window * SR)), at = 1 - Math.exp(-1 / (attack * SR)), re = 1 - Math.exp(-1 / (release * SR)), H = Math.round(hold * SR), D = Math.round(look * SR); let e = 0, y = 0, h = 0;
  for (let i = 0; i < n; i++) {
    const j = i + D; let p = 0; if (j < n) for (const c of K) p += c[j] * c[j]; e += aw * (p / K.length - e);
    const x = 10 * Math.log10(e + 1e-12) - threshold, over = x <= -knee / 2 ? 0 : x >= knee / 2 ? x : (x + knee / 2) * (x + knee / 2) / (2 * knee), t = Math.min(range, over * (1 - 1 / ratio));
    if (t >= y) { y += at * (t - y); h = H; } else if (h > 0) h--; else y += re * (t - y);
    g[i] = Math.pow(10, -y / 20);
  }
  return g;
}
export const applyGain = (b, g, k = 1) => each(b, x => { for (let i = 0; i < x.length; i++) x[i] *= k === 1 ? g[i] : 1 + (g[i] - 1) * k; });
/** Compressor. key = another signal for side-chaining. makeup in dB. */
export const compress = (b, o = {}) => gain(applyGain(b, gainTrace(o.key || b, o)), db(o.makeup || 0));
/** De-esser: turns down only the band around f, only while it is loud. */
export function deEss(b, { f = 6800, q = 0.9, threshold = -34, ratio = 4, range = 9 } = {}) {
  const band = filter(copy(b), biquad('bandpass', f, q)), g = gainTrace(band, { threshold, ratio, range, attack: 0.001, release: 0.05, window: 0.002, knee: 6 }), B = Array.isArray(b) ? b : [b], C = Array.isArray(b) ? band : [band];
  B.forEach((x, c) => { for (let i = 0; i < x.length; i++) x[i] += C[c][i] * (g[i] - 1); }); return b;
}

// ---- true peak, limiter, loudness (ITU-R BS.1770-4) ------------------------------------------
const TP = [[0.001708984375, 0.010986328125, -0.0196533203125, 0.033203125, -0.0594482421875, 0.1373291015625, 0.97216796875, -0.102294921875, 0.047607421875, -0.026611328125, 0.014892578125, -0.00830078125], [-0.0291748046875, 0.029296875, -0.0517578125, 0.089111328125, -0.16650390625, 0.465087890625, 0.77978515625, -0.2003173828125, 0.1015625, -0.0582275390625, 0.0330810546875, -0.0189208984375]].map(a => Float64Array.from(a));
TP.push(TP[1].slice().reverse(), TP[0].slice().reverse());
/** Per-sample true-peak envelope: the largest value of the 4x oversampled wave near each sample. `floor` skips quiet parts. */
function tpEnvelope(b, floor) {
  const n = b[0].length, o = new Float32Array(n);
  for (const x of b) { let near = 0, m = 0; for (let i = 0; i < n; i++) { const a = Math.abs(x[i]); if (a > m) m = a; if (a > floor) near = 12; if (a > o[i]) o[i] = a; if (near-- > 0 && i >= 11) for (let p = 0; p < 4; p++) { const h = TP[p]; let v = 0; for (let k = 0; k < 12; k++) v += h[k] * x[i - k]; v = Math.abs(v); const c = i - 6; if (v > o[c]) o[c] = v; if (v > o[c + 1]) o[c + 1] = v; } } }
  return o;
}
export const truePeak = b => { const B = Array.isArray(b) ? b : [b]; return peak(tpEnvelope(B, peak(B) * 0.45)); };
/** Look-ahead brick-wall limiter on true peaks. Gain glides down over `look` seconds before each peak and recovers over `release`. Returns {minGain}. */
export function limit(b, { ceiling = -1, look = 0.005, release = 0.12 } = {}) {
  const c = db(ceiling), n = b[0].length, env = tpEnvelope(b, c * 0.45), W = Math.round(look * SR), g = new Float32Array(n), re = 1 - Math.exp(-1 / (release * SR)); let y = 1, min = 1;
  for (let i = 0; i < n; i++) { const t = env[i] > c ? c / env[i] : 1; y = t < y ? t : y + re * (Math.min(1, t) - y); g[i] = Math.min(y, t); }
  // Sliding minimum over the look-ahead window, then two moving averages of half the window: smooth, and never above what each peak needs.
  const m = new Float32Array(n), dq = new Int32Array(n); let a = 0, z = 0; for (let i = n - 1; i >= 0; i--) { while (z > a && g[dq[z - 1]] >= g[i]) z--; dq[z++] = i; while (dq[a] > i + W) a++; m[i] = g[dq[a]]; }
  const avg = (x, w) => { const o = new Float32Array(n); let s = w * x[0]; for (let i = 0; i < n; i++) { s += x[i] - (i >= w ? x[i - w] : x[0]); o[i] = s / w; } return o; }, G = avg(avg(m, W >> 1), W >> 1);
  for (const x of b) for (let i = 0; i < n; i++) x[i] *= G[i]; for (let i = 0; i < n; i++) if (G[i] < min) min = G[i]; return { minGain: min };
}
/** Integrated loudness (LUFS), loudest momentary and short-term values, loudness range (LU), and the 10 Hz short-term curve. */
export function loudness(b) {
  const B = Array.isArray(b) ? b : [b], hop = SR / 10, H = Math.floor(B[0].length / hop), e = new Float64Array(H);
  for (const c of B) { const x = filter(c.slice(), [[1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585], [1, -2, 1, -1.99004745483398, 0.99007225036621]]); for (let h = 0; h < H; h++) { let s = 0; for (let i = h * hop; i < (h + 1) * hop; i++) s += x[i] * x[i]; e[h] += s / hop; } }
  const L = p => -0.691 + 10 * Math.log10(p + 1e-12), win = w => { const o = []; for (let h = w; h <= H; h++) { let s = 0; for (let k = h - w; k < h; k++) s += e[k]; o.push(s / w); } return o; }, mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const gated = (p, rel) => { const q = p.filter(x => L(x) > -70); if (!q.length) return []; const t = L(mean(q)) + rel; return q.filter(x => L(x) > t); }, M = win(4), S = win(30), lr = gated(S, -20).map(L).sort((x, y) => x - y), g = gated(M, -10);
  return { integrated: g.length ? L(mean(g)) : -Infinity, momentaryMax: Math.max(-99, ...M.map(L)), shortMax: Math.max(-99, ...S.map(L)), range: lr.length ? lr[Math.floor(lr.length * 0.95)] - lr[Math.floor(lr.length * 0.1)] : 0, momentary: M.map(L), short: S.map(L) };
}
/** Windowed-sinc sample-rate conversion, for recordings that are not 48 kHz. */
export function resample(x, from, to = SR) {
  if (from === to) return x; const k = to / from, n = Math.floor(x.length * k), o = new Float32Array(n), c = Math.min(1, k) * 0.96, W = Math.ceil(24 / c);
  for (let i = 0; i < n; i++) { const p = i / k, q = Math.floor(p); let s = 0; for (let j = Math.max(0, q - W + 1); j <= Math.min(x.length - 1, q + W); j++) { const d = p - j, u = Math.PI * d * c; s += x[j] * (Math.abs(d) < 1e-9 ? c : c * Math.sin(u) / u) * (0.5 + 0.5 * Math.cos(Math.PI * d / W)); } o[i] = s; }
  return o;
}
/** Loudness envelope at `rate` Hz, 0..1, where 0 = -54 dBFS and 1 = -8 dBFS (K-weighted, 60 ms window). For visuals. */
export function envelope(b, rate = 60) {
  const B = (Array.isArray(b) ? b : [b]).map(c => filter(c.slice(), [biquad('highshelf', 1500, 0.7, 4), biquad('highpass', 60)])), n = B[0].length, N = Math.ceil(n / SR * rate), o = [];
  for (let k = 0; k < N; k++) { const m = Math.round(k * SR / rate), a = Math.max(0, m - 1440), z = Math.min(n, m + 1440); let s = 0; for (const x of B) for (let i = a; i < z; i++) s += x[i] * x[i]; o.push(+clamp((10 * Math.log10(s / Math.max(1, (z - a) * B.length) + 1e-12) + 54) / 46).toFixed(3)); }
  return o;
}

// ---- looking at sound ------------------------------------------------------------------------
/** Spectrogram drawn into a 2-D canvas context: log frequency from lo to hi Hz, colour = level over `range` dB below 0 dBFS. */
export function drawSpectrogram(g, b, { x = 0, y = 0, w = 1600, h = 400, from = 0, to = null, lo = 30, hi = 20000, top = -18, range = 78, N = 4096 } = {}) {
  const B = Array.isArray(b) ? b : [b], n = B[0].length, T = to ?? n / SR, img = g.createImageData(w, h), win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(TAU * i / N)), re = new Float64Array(N), im = new Float64Array(N);
  for (let c = 0; c < w; c++) {
    const at = Math.round((from + (T - from) * c / w) * SR) - N / 2; for (let i = 0; i < N; i++) { const j = at + i; let v = 0; if (j >= 0 && j < n) for (const q of B) v += q[j]; re[i] = v / B.length * win[i]; im[i] = 0; } fft(re, im);
    const mag = k => Math.hypot(re[k], im[k]) * 4 / N;
    for (let r = 0; r < h; r++) { const f0 = lo * Math.pow(hi / lo, 1 - (r + 1) / h), f1 = lo * Math.pow(hi / lo, 1 - r / h), k0 = f0 * N / SR, k1 = f1 * N / SR; let m = 0; if (k1 - k0 < 1) { const k = Math.floor(k0); m = lerp(mag(k), mag(k + 1), k0 - k); } else for (let k = Math.floor(k0); k < k1; k++) m = Math.max(m, mag(k));
      const u = clamp((toDb(m) - top + range) / range), p = (r * w + c) * 4; img.data[p] = 255 * clamp(u * 2.2 - 0.7); img.data[p + 1] = 255 * clamp(u * u * 1.25 - 0.12); img.data[p + 2] = 255 * clamp(u < 0.45 ? u * 1.5 : 0.75 - (u - 0.45) * 1.2 + Math.max(0, u - 0.85) * 5); img.data[p + 3] = 255; }
  }
  g.putImageData(img, x, y);
}
/** Waveform (min/max per pixel). */
export function drawWave(g, b, { x = 0, y = 0, w = 1600, h = 100, from = 0, to = null, color = '#7fd4ff', scale = 1 } = {}) {
  const B = Array.isArray(b) ? b : [b], n = B[0].length, T = to ?? n / SR; g.fillStyle = color;
  for (let c = 0; c < w; c++) { const a = Math.max(0, Math.floor((from + (T - from) * c / w) * SR)), z = Math.min(n, Math.ceil((from + (T - from) * (c + 1) / w) * SR)); let p = 0, q = 0; for (const s of B) for (let i = a; i < z; i++) { if (s[i] > p) p = s[i]; if (s[i] < q) q = s[i]; } const m = y + h / 2; g.fillRect(x + c, m - clamp(p * scale) * h / 2, 1, Math.max(1, (clamp(p * scale) + clamp(-q * scale)) * h / 2)); }
}
