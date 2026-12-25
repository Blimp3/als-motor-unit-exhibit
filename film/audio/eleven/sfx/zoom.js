// Close-up of raw takes: waveform, 3 ms level curve (top 0 dB, bottom -48 dB) and spectrogram of a short window. For choosing windows in build.js; changes nothing.
//   python tools/soma.py script film/audio/eleven/sfx/zoom.js --args '{"out":"out/bank/_zoom.png","list":[["node-5",0,0.15],["fuse-6",0,0.3]]}'     [file, from, to]
import { SR, peak, drawWave, drawSpectrogram, toDb } from '../../../../engine/audio/dsp.js';
import { decode, DIR } from './measure.js';
import { envelopeOf } from './anchor.js';
export default async ({ job, log, save }) => {
  const { list, out = 'out/bank/_zoom.png', cols = 2, lo = 40, hi = 18000 } = job.args, W = Math.floor(1500 / cols), H = 230, cv = new OffscreenCanvas(W * cols, H * Math.ceil(list.length / cols)), g = cv.getContext('2d'); g.fillStyle = '#05060c'; g.fillRect(0, 0, cv.width, cv.height); g.font = '12px system-ui';
  for (const [i, [f, a, z]] of list.entries()) {
    const raw = await decode(`/${DIR}${f}.mp3`), b = raw.map(c => c.slice(Math.round(a * SR), Math.round(z * SR))), x = (i % cols) * W, y = Math.floor(i / cols) * H, w = W - 8, X = t => x + (t - a) / (z - a) * w, e = envelopeOf(raw), A = Math.round(a * SR), n = b[0].length; let m = 0, hot = 0; for (let j = A; j < A + n; j++) m = Math.max(m, e[j]); for (const c of b) for (const v of c) if (Math.abs(v) > 0.97) hot++;
    drawWave(g, b, { x, y, w, h: 110, scale: 0.95 / peak(b) }); drawSpectrogram(g, b, { x, y: y + 112, w, h: 96, lo, hi, top: -20, range: 70, N: 512 });
    g.strokeStyle = '#ffd86b'; g.beginPath(); for (let k = 0; k < w; k++) { const v = y + Math.min(109, -10 * Math.log10((e[A + Math.floor(k / w * n)] || 0) / m + 1e-9) / 48 * 110); k ? g.lineTo(x + k, v) : g.moveTo(x, v); } g.stroke();
    const st = [0.005, 0.01, 0.02, 0.05, 0.1, 0.25].find(s => (z - a) / s <= 16); g.fillStyle = '#9fb0c8'; for (let t = Math.ceil(a / st - 1e-6) * st; t < z; t += st) { g.fillRect(X(t), y + 208, 1, 6); g.fillText((+t.toFixed(3)).toString(), X(t) + 2, y + 222); } g.fillStyle = '#fff'; g.fillText(`${f}  peak ${toDb(peak(b)).toFixed(1)} dBFS  samples over 0.97: ${hot}`, x + 4, y + 12);
  } await save(out, await cv.convertToBlob({ type: 'image/png' }));
};
