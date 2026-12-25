// Measures the score as it came: loudness, bands, tonality, notes, attacks, clicks. Writes out/music/measure.json; nothing here is needed to play the film.
//   python tools/soma.py script film/audio/eleven/music/measure.js
import { SR, fft, filter, copy, loudness, truePeak, peak, toDb } from '/engine/audio/dsp.js';
import { decode } from '/engine/audio/music.js';
import { SHOTS } from '/film/timing.js';
const BANDS = [[20, 60], [60, 120], [120, 250], [250, 500], [500, 1000], [1000, 2000], [2000, 4000], [4000, 8000], [8000, 12000], [12000, 16000], [16000, 20000], [20000, 24000]];
/** Every 0.1 s: power per band, 12 pitch classes, spectral flatness 300-8000 Hz, energy above the local floor (tonal share), flux. */
export function frames(b, { N = 16384, hop = 4800 } = {}) {
  const n = b[0].length, win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)), out = [], re = new Float64Array(N), im = new Float64Array(N), K = N / 2, wsum = win.reduce((s, v) => s + v * v, 0), f = k => k * SR / N;
  for (let t = 0; t * hop < n; t++) {
    const at = t * hop - N / 2, P = new Float64Array(K);
    for (let i = 0; i < N; i++) { const j = at + i; re[i] = j >= 0 && j < n ? b[0][j] * win[i] : 0; im[i] = j >= 0 && j < n ? b[1][j] * win[i] : 0; } fft(re, im); // left in the real part, right in the imaginary one
    for (let k = 1; k < K; k++) P[k] = (re[k] ** 2 + im[k] ** 2 + re[N - k] ** 2 + im[N - k] ** 2) / (N * wsum) ; // |L|²+|R|² per bin, mean power
    const bands = BANDS.map(([a, z]) => { let s = 0; for (let k = Math.ceil(a * N / SR); k < Math.min(K, z * N / SR); k++) s += P[k]; return +(10 * Math.log10(s / 2 + 1e-15)).toFixed(1); });
    const tone = BANDS.map(([a, z]) => { const k0 = Math.ceil(a * N / SR), k1 = Math.min(K, Math.floor(z * N / SR)); let tot = 0, fl = 0; const W = 24; for (let k = k0; k < k1; k += W) { const s = Array.from(P.subarray(k, Math.min(k1, k + W))).sort((x, y) => x - y), m = s[s.length >> 2] / 0.2877; for (const v of s) { tot += v; fl += Math.min(v, m * 1); } } return +(10 * Math.log10(fl / 2 + 1e-15)).toFixed(1); }); // floor: the lower quartile of 70 Hz pieces, scaled to the mean of a noise with that quartile
    const chroma = new Float64Array(12); for (let k = Math.ceil(65 * N / SR); k < 2000 * N / SR; k++) if (P[k] > P[k - 1] && P[k] >= P[k + 1]) { const a = Math.log(P[k - 1] + 1e-20), c = Math.log(P[k] + 1e-20), e = Math.log(P[k + 1] + 1e-20), d = 0.5 * (a - e) / (a - 2 * c + e), m = 69 + 12 * Math.log2(f(k + d) / 440), q = Math.round(m); if (Math.abs(m - q) < 0.4) chroma[((q % 12) + 12) % 12] += Math.sqrt(P[k - 1] + P[k] + P[k + 1]); }
    out.push({ bands, tone, chroma: [...chroma].map(v => +(v * 1e6).toFixed(2)) });
  }
  return out;
}
/** Fast energy (5 ms) above 100 Hz, for attacks and steps, in dB. */
export const quick = b => { const h = 240, n = Math.floor(b[0].length / h), o = new Float32Array(n); for (let k = 0; k < n; k++) { let s = 0; for (const c of b) for (let i = k * h; i < k * h + h; i++) s += c[i] * c[i]; o[k] = 10 * Math.log10(s / (2 * h) + 1e-14); } return o; };
/** Clicks: samples whose second difference is far above the ones around them. */
export function clicks(b, ratio = 14) {
  const out = []; b.forEach((x, c) => { const n = x.length, W = 1024; let e = 0; const d = new Float32Array(n); for (let i = 1; i < n - 1; i++) d[i] = Math.abs(x[i + 1] - 2 * x[i] + x[i - 1]); const pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + d[i]; let last = -1e9; for (let i = W; i < n - W; i++) { const m = (pre[i - 8] - pre[i - W] + pre[i + W] - pre[i + 9]) / (2 * W - 17) + 2e-7; if (d[i] > ratio * m && i - last > 480) { out.push({ t: +(i / SR).toFixed(4), ch: c, ratio: +(d[i] / m).toFixed(1), step: +d[i].toExponential(2) }); last = i; } } }); return out.sort((a, z) => z.ratio - a.ratio);
}
export default async ({ job, log, save }) => {
  const b = await decode(job.args.file || '/film/audio/eleven/music/the-message-1.mp3'), n = b[0].length, l = loudness(b), t0 = performance.now(); await log(`length ${n} samples = ${(n / SR).toFixed(4)} s, sample peak ${toDb(peak(b)).toFixed(2)} dB, true peak ${toDb(truePeak(b)).toFixed(2)} dBTP, ${l.integrated.toFixed(2)} LUFS integrated, range ${l.range.toFixed(1)} LU`);
  let lr = 0, ll = 0, rr = 0; for (let i = 0; i < n; i++) { lr += b[0][i] * b[1][i]; ll += b[0][i] ** 2; rr += b[1][i] ** 2; } await log(`left/right correlation ${(lr / Math.sqrt(ll * rr)).toFixed(2)}, balance ${(10 * Math.log10(ll / rr)).toFixed(2)} dB`);
  const F = frames(b); await log(`frames ${F.length} in ${((performance.now() - t0) / 1000).toFixed(1)} s`); const cl = clicks(b); await log(`second-difference outliers: ${cl.length}, worst ${JSON.stringify(cl.slice(0, 12))}`);
  let first = 0, last = n - 1; while (Math.max(Math.abs(b[0][first]), Math.abs(b[1][first])) < 1e-4) first++; while (Math.max(Math.abs(b[0][last]), Math.abs(b[1][last])) < 1e-4) last--; let zero = 0, z0 = 0, runs = []; for (let i = 0; i < n; i++) { if (Math.abs(b[0][i]) + Math.abs(b[1][i]) < 2e-6) { if (!zero) z0 = i; zero++; } else { if (zero > 2400) runs.push([+(z0 / SR).toFixed(3), +(i / SR).toFixed(3)]); zero = 0; } } if (zero > 2400) runs.push([+(z0 / SR).toFixed(3), +(n / SR).toFixed(3)]);
  await log(`first sound (-80 dB) at ${(first / SR).toFixed(3)} s, last at ${(last / SR).toFixed(3)} s, digital silence ${JSON.stringify(runs)}`);
  await save('out/music/measure.json', new Blob([JSON.stringify({ samples: n, loud: { ...l }, bandsHz: BANDS, frames: F, quick: [...quick(b)].map(v => +v.toFixed(1)), clicks: cl.slice(0, 200), first: first / SR, last: last / SR, zero: runs, shots: SHOTS })], { type: 'application/json' }));
};
