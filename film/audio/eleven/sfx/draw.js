// Contact picture of finished sounds, as the player returns them. The white line is the hit time t of the shot file, the orange one the anchor.
//   python tools/soma.py script film/audio/eleven/sfx/draw.js --args '{"out":"out/bank/_after.png","list":[["pulse",1,1.4],["swell",4,2]]}'     [name, seed, dur?, pitch?]
import { SR, peak, drawWave, drawSpectrogram } from '../../../../engine/audio/dsp.js';
import { loadBank, take } from '../../../../engine/audio/bank.js';
import { crestOf } from './anchor.js';
export default async ({ job, log, save }) => {
  await loadBank(); const { list, out = 'out/bank/_after.png', cols = 3 } = job.args, W = Math.floor(1500 / cols), H = 150, cv = new OffscreenCanvas(W * cols, H * Math.ceil(list.length / cols)), g = cv.getContext('2d'); g.fillStyle = '#05060c'; g.fillRect(0, 0, cv.width, cv.height); g.font = '12px system-ui';
  for (const [i, [name, seed, dur, pitch]] of list.entries()) {
    const c = take(name, { seed, dur, pitch }), x = (i % cols) * W, y = Math.floor(i / cols) * H, w = W - 8, sec = c.buffer[0].length / SR; drawWave(g, c.buffer, { x, y, w, h: 70, scale: 0.95 / peak(c.buffer) }); drawSpectrogram(g, c.buffer, { x, y: y + 70, w, h: 72, lo: 40, hi: 16000, top: -20, range: 75, N: 1024 });
    for (const [t, col] of [[c.anchor, '#ff9a3c'], [-c.offset, '#ffffff']]) if (t >= -0.001 && t <= sec) { g.fillStyle = col; g.fillRect(x + t / sec * w, y, 1.5, H - 8); } g.fillStyle = '#fff'; g.fillText(`${name} ${seed}${dur ? ' dur ' + dur : ''}${pitch ? ' pitch ' + pitch : ''}  ${sec.toFixed(2)} s  anchor ${c.anchor.toFixed(3)}  offset ${c.offset.toFixed(3)}  peak ${peak(c.buffer).toFixed(2)}`, x + 4, y + 12);
    if (name === 'swell') await log(`swell ${seed} dur ${dur} crest - anchor ${((crestOf(c.buffer) - c.anchor) * 1000).toFixed(0)} ms`);
  } await save(out, await cv.convertToBlob({ type: 'image/png' }));
};
