// Measures every ElevenLabs take and draws a contact picture per effect. Nothing here changes a sound.
//   python tools/soma.py script film/audio/eleven/sfx/measure.js                     all effects: out/bank/measure.json and out/bank/<name>.png
//   python tools/soma.py script film/audio/eleven/sfx/measure.js --args '{"only":["node","step"],"draw":false}'
//   five effects have eight takes; --args '{"only":["node"],"takes":[5,6,7,8]}' looks at some of them (picture: out/bank/node-5-8.png)
// Words used here and in bank.json, all in seconds from the first decoded sample at 48 kHz:
//   start   first sound: the 2 ms level rises above the noise before it and within 46 dB of the loudest moment
//   attack  the main hit: the 4 ms level first reaches half (-6 dB) of the peak of the main event
//   peak    loudest 20 ms (ear-weighted)        middle  half of the energy has passed (for sounds that pass by)
//   end     last moment within 50 dB of the loudest one
import { SR, copy, toDb, biquad, filter, fft, peak as peakOf, loudness, drawSpectrogram, drawWave } from '../../../../engine/audio/dsp.js';
import { TAU } from '../../../../engine/math.js';

export const NAMES = ['whoosh', 'impact', 'sparkle', 'pulse', 'node', 'synapse', 'step', 'fuse', 'bind', 'contract', 'clump', 'stall', 'release', 'grow', 'fade', 'twitch', 'heartbeat', 'title', 'swell', 'drop', 'shimmer'];
export const ONE = ['node', 'step', 'fuse', 'synapse', 'bind', 'clump', 'impact', 'heartbeat']; // each take should be a single sound (heartbeat: one lub-dub)
export const DIR = 'film/audio/eleven/sfx/';
/** Takes of an effect on disk: four, and four more with longer clips for the five effects whose first half-second clips were weak. */
export const TAKES = name => (['node', 'step', 'fuse', 'pulse', 'release'].includes(name) ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2, 3, 4]);

/** MP3 → [left, right] at 48 kHz. */
export async function decode(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); const a = await new OfflineAudioContext(2, SR, SR).decodeAudioData(await r.arrayBuffer());
  return [a.getChannelData(0).slice(), a.getChannelData(a.numberOfChannels > 1 ? 1 : 0).slice()];
}
/** The ear-weighted copy that sfx.js uses to level its effects. */
export const ear = b => filter(copy(b), [biquad('highshelf', 1500, 0.7, 4), biquad('highpass', 70)]);
/** Mean power of both channels in a window of `win` seconds, one value every `hop` samples, centred. */
export function power(b, win, hop = 12) {
  const n = b[0].length, W = Math.max(1, Math.round(win * SR)), c = new Float64Array(n + 1); for (let i = 0; i < n; i++) c[i + 1] = c[i] + (b[0][i] ** 2 + b[1][i] ** 2) / 2;
  const o = new Float64Array(Math.ceil(n / hop)); for (let k = 0; k < o.length; k++) { const a = Math.max(0, k * hop - (W >> 1)), z = Math.min(n, a + W); o[k] = (c[z] - c[a]) / W; } return o;
}
const dB = p => 10 * Math.log10(p + 1e-12), argmax = a => { let m = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[m]) m = i; return m; };
/** Loudest 50 ms, ear-weighted, dBFS: the ruler of sfx.js, so the desk levels there keep their meaning. */
export const level50 = b => dB(Math.max(...power(ear(b), 0.05, 48)));
/** Separate events in a take: peaks of the 8 ms level within 24 dB of the loudest, with a dip of at least `dip` dB between neighbours. */
export function events(b, dip = 9, floor = 24) {
  const p = power(ear(b), 0.008), L = Array.from(p, dB), top = Math.max(...L), T = 12 / SR, ev = []; let low = -200, pk = -1;
  for (let i = 0; i < L.length; i++) {
    if (pk < 0) { if (L[i] < low) low = L[i]; else if (L[i] > low + dip && L[i] > top - floor) pk = i; }
    else if (L[i] > L[pk]) pk = i; else if (L[i] < L[pk] - dip) { ev.push({ t: +(pk * T).toFixed(3), db: +(L[pk] - top).toFixed(1) }); low = L[i]; pk = -1; }
  }
  if (pk >= 0) ev.push({ t: +(pk * T).toFixed(3), db: +(L[pk] - top).toFixed(1) }); return ev;
}
export function measure(b) {
  const T = 12 / SR, n = b[0].length, dur = n / SR, w = ear(b), p2 = power(b, 0.002), p4 = power(b, 0.004), p20 = power(w, 0.02), P = dB(Math.max(...p2)), ev = events(b), r = x => +x.toFixed(4);
  let s = 0; while (s < p2.length && dB(p2[s]) < Math.max(P - 46, -72)) s++;
  // Main event: the loudest one. Its attack is searched backwards from its own peak, so a small sound before it is not mistaken for it.
  const main = ev.reduce((a, e) => (e.db > a.db ? e : a), ev[0]), m0 = Math.round(main.t / T), a0 = Math.max(0, m0 - Math.round(0.012 / T)), z0 = Math.min(p4.length, m0 + Math.round(0.012 / T)); let q = a0; for (let i = a0; i < z0; i++) if (p4[i] > p4[q]) q = i;
  let a = q; while (a > 0 && p4[a - 1] > p4[q] / 4) a--; let a20 = a; while (a20 > 0 && p4[a20 - 1] > p4[q] / 100) a20--;
  let e = p20.length - 1; const top = dB(p20[argmax(p20)]); while (e > 0 && dB(p20[e]) < top - 50) e--;
  let E = 0; for (let i = 0; i < p20.length; i++) E += p20[i]; let mid = 0, acc = 0; while (mid < p20.length && (acc += p20[mid]) < E / 2) mid++;
  const dc = b.map(c => c.reduce((x, y) => x + y, 0) / n), sp = peakOf(b), l = loudness(b), k = p20.length - 1; let LR = 0, LL = 1e-12, RR = 1e-12; for (let i = 0; i < n; i++) { LR += b[0][i] * b[1][i]; LL += b[0][i] ** 2; RR += b[1][i] ** 2; }
  // Spectral centre and the share of the power under 120 Hz and above 5 kHz, over the whole take.
  const N = 4096, re = new Float64Array(N), im = new Float64Array(N); let c0 = 0, c1 = 0, lo = 0, hi = 0; for (let i = 0; i + 256 < n; i += N / 2) { for (let j = 0; j < N; j++) { re[j] = i + j < n ? (b[0][i + j] + b[1][i + j]) * (0.5 - 0.5 * Math.cos(TAU * j / N)) : 0; im[j] = 0; } fft(re, im); for (let j = 1; j < N / 2; j++) { const v = re[j] ** 2 + im[j] ** 2, f = j * SR / N; c0 += v; c1 += v * f; if (f < 120) lo += v; if (f > 5000) hi += v; } }
  return { length: r(dur), start: r(s * T), rise20: r(a20 * T), attack: r(a * T), peak: r(argmax(p20) * T), middle: r(mid * T), end: r(Math.min(dur, e * T + 0.01)), events: ev, level50: +level50(b).toFixed(2), lufsMomentary: +l.momentaryMax.toFixed(1), lufsIntegrated: isFinite(l.integrated) ? +l.integrated.toFixed(1) : null,
    samplePeakDb: +toDb(sp).toFixed(2), dc: +Math.max(...dc.map(Math.abs)).toExponential(1), centreHz: Math.round(c1 / (c0 || 1)), below120: +(lo / (c0 || 1)).toFixed(2), above5k: +(hi / (c0 || 1)).toFixed(2), correlation: +(LR / Math.sqrt(LL * RR)).toFixed(2), tailDb: +(dB(p20[Math.max(0, k - Math.round(0.012 / T))]) - top).toFixed(1), headDb: +(dB(p20[Math.round(0.01 / T)]) - top).toFixed(1) };
}

/** Four takes under each other: waveform (scaled to its own peak), level in dB, spectrogram, and the marks. */
export function picture(name, takes, marks = null) {
  const W = 1500, H = 250, cv = new OffscreenCanvas(W, H * takes.length + 24), g = cv.getContext('2d'); g.fillStyle = '#05060c'; g.fillRect(0, 0, W, cv.height); g.font = '13px system-ui'; g.fillStyle = '#fff'; g.fillText(`${name}   blue start · white attack · orange peak · green middle · red end · small yellow ticks = separate events   (level curve: top 0 dB, bottom -60 dB below the loudest)`, 6, 16);
  takes.forEach(({ b, m, k = 0, note = '' }, i) => {
    const y = 24 + i * H, D = b[0].length / SR, X = t => t / D * W, short = D < 1; drawWave(g, b, { y, w: W, h: 96, scale: 0.95 / Math.max(1e-6, peakOf(b)) }); drawSpectrogram(g, b, { y: y + 98, w: W, h: 138, lo: 40, hi: 18000, top: -24, range: 72, N: short ? 1024 : 2048 });
    const p = power(ear(b), 0.008), top = dB(Math.max(...p)); g.strokeStyle = '#ffd86bcc'; g.lineWidth = 1; g.beginPath(); for (let k = 0; k < p.length; k += 4) { const v = y + Math.min(95, (top - dB(p[k])) / 60 * 95); k ? g.lineTo(X(k * 12 / SR), v) : g.moveTo(0, v); } g.stroke();
    for (const [k, c] of [['start', '#59a8ff'], ['attack', '#ffffff'], ['peak', '#ff9b3d'], ['middle', '#4fe08a'], ['end', '#ff4d5e']]) { g.fillStyle = c; g.fillRect(X(m[k]), y, 1.5, 236); } g.fillStyle = '#ffe600'; for (const e of m.events) g.fillRect(X(e.t) - 1, y + 90, 3, 10);
    g.fillStyle = '#9fb0c8'; for (let t = 0; t < D; t += short ? 0.1 : 0.25) { g.fillRect(X(t), y + 236, 1, 6); g.fillText(t.toFixed(short ? 1 : 2), X(t) + 3, y + 247); } g.fillStyle = '#fff'; g.fillText(`take ${k || i + 1}  ${m.samplePeakDb} dBFS  centre ${m.centreHz} Hz  events ${m.events.length}  tail ${m.tailDb} dB  ${note}`, 6, y + 12);
  });
  return cv.convertToBlob({ type: 'image/png' });
}

export default async function ({ job, log, save }) {
  const a = job.args || {}, all = {}, t0 = performance.now(); let n = 0;
  for (const name of a.only || NAMES) {
    const T = []; for (const k of a.takes || TAKES(name)) { const b = await decode(`/${DIR}${name}-${k}.mp3`), m = measure(b); T.push({ b, m, k }); n++; } all[name] = T.map(t => t.m);
    for (const { m, k } of T) await log(`${(name + '-' + k).padEnd(12)} len ${m.length.toFixed(2)} start ${m.start.toFixed(3)} rise ${m.rise20.toFixed(3)} att ${m.attack.toFixed(3)} peak ${m.peak.toFixed(3)} mid ${m.middle.toFixed(3)} end ${m.end.toFixed(3)} L50 ${m.level50} M ${m.lufsMomentary} I ${m.lufsIntegrated} pk ${m.samplePeakDb} dc ${m.dc} c ${m.centreHz} <120 ${m.below120} >5k ${m.above5k} corr ${m.correlation} head ${m.headDb} tail ${m.tailDb} ev ${m.events.map(e => e.t.toFixed(2) + '/' + e.db.toFixed(0)).join(' ')}`);
    if (a.draw !== false) await save(`out/bank/${name}${a.takes ? `-${a.takes[0]}-${a.takes.at(-1)}` : ''}.png`, await picture(name, T));
  }
  if (!a.only) await save('out/bank/measure.json', new Blob([JSON.stringify(all, null, 1)])); await log(`${n} takes decoded and measured in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
