// Pictures of the raw score: the quiet middle with the contrast turned up, the start and the end.  python tools/soma.py script film/audio/eleven/music/look.js
import { SR, drawSpectrogram } from '/engine/audio/dsp.js';
import { CUE, SHOTS } from '/film/timing.js';
import { decode } from '/engine/audio/music.js';
export default async ({ job, log, save }) => {
  const b = await decode('/film/audio/eleven/music/the-message-1.mp3');
  for (const [name, from, to, top, lo, hi] of job.args.views || [['quiet', 100, 175, -52, 40, 20000], ['end', 170, 206, -30, 40, 20000]]) {
    const w = 1900, h = 900, c = new OffscreenCanvas(w, h), g = c.getContext('2d'); drawSpectrogram(g, b, { w, h: h - 24, from, to, top, range: 60, lo, hi, N: 8192 }); g.font = '12px sans-serif'; g.fillStyle = '#000'; g.fillRect(0, h - 24, w, 24);
    const X = t => (t - from) / (to - from) * w; for (const f of [100, 200, 300, 440, 1000, 2000, 5000, 10000, 16000]) { const y = (h - 24) * (1 - Math.log(f / lo) / Math.log(hi / lo)); g.fillStyle = '#ffffff30'; g.fillRect(0, y, w, 1); g.fillStyle = '#fff'; g.fillText(f + '', 2, y - 2); }
    Object.entries(CUE).forEach(([k, t], i) => { if (t < from || t > to) return; g.fillStyle = '#ffffff60'; g.fillRect(X(t), 0, 1, h - 24); g.fillStyle = '#fff'; g.fillText(k, X(t) + 2, 12 + (i % 4) * 13); }); for (const s of SHOTS) if (s.start >= from && s.start < to) { g.fillStyle = '#47e0c4'; g.fillRect(X(s.start), h - 24, 1, 24); g.fillText(s.id, X(s.start) + 3, h - 8); }
    await save(`out/music/raw-${name}.png`, await c.convertToBlob());
  }
};
