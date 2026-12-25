// The browser's side of tools/encode.py. Both read stored frames (out/frames/<film>/, made with --keep-frames or --part) with readFrames, exactly as our own encoder does.
//   python tools/soma.py script tests/encode_frames.js --args "dir=out/frames/x out=out/sums.json"       the SHA-256 of every unpacked picture. tests/encode_test.py compares them with what reaches ffmpeg
//   python tools/soma.py script tests/encode_frames.js --args "dir=out/frames/x qp=20,24,28"             how good is our OWN encoder? Same measure (PSNR) as tools/encode.py, so --crf can be chosen against --qp.
//                                                                                                         every=5: measure each fifth picture only. All pictures are encoded, nothing is saved but out=<file>.json
import { readFrames, helpers } from '../engine/export/film-export.js';
const TV = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }, dB = (square, points) => square ? +Math.min(100, 10 * Math.log10(65025 * points / square)).toFixed(2) : 100;

async function planOf(dir) {
  const names = [...new Set([...(await (await fetch(`/${dir}/`)).text()).matchAll(/href="([^"]+\.frames)"/g)].map(m => decodeURIComponent(m[1])))].sort(), ranges = []; if (!names.length) throw new Error('no frames in ' + dir); let h;
  for (const name of names) { const get = async (a, z) => (await fetch(`/${dir}/${name}`, { headers: { Range: `bytes=${a}-${z}` } })).arrayBuffer(), n = new DataView(await get(0, 3)).getUint32(0); h = JSON.parse(new TextDecoder().decode(await get(4, 3 + n))); ranges.push({ name, a: h.frames[0], b: h.frames[h.frames.length - 1] + 1, clip: h.clip }); }
  return { dir, ranges, W: h.W, H: h.H, fps: h.fps, n: ranges.reduce((s, r) => s + r.b - r.a, 0) };
}
/** The settings of encodeFilm() in engine/export/film-export.js: constant quality, a key frame every two seconds, the encoder of the graphics card if there is one. */
async function config(W, H, fps) {
  const codec = [[1920 * 1088, 60, 'avc1.64002a'], [3840 * 2176, 30, 'avc1.640033'], [3840 * 2176, 60, 'avc1.640034']].find(([p, f]) => W * H <= p && fps <= f)[2];
  for (const hardwareAcceleration of ['prefer-hardware', 'no-preference', 'prefer-software']) { const c = { codec, width: W, height: H, framerate: fps, bitrateMode: 'quantizer', latencyMode: 'quality', hardwareAcceleration, avc: { format: 'avc' } }; if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } throw new Error('this browser has no H.264 encoder with a fixed quality');
}
async function own(plan, qp, every) {
  const { W, H, fps } = plan, px = W * H, cfg = await config(W, H, fps), stamp = i => Math.round(i * 1e6 / fps), kept = new Map(), rows = []; let bytes = 0, err = null, busy = 0, i = 0, set = false; const fail = e => { err ||= e; };
  const measure = async f => { const k = Math.round(f.timestamp * fps / 1e6), a = kept.get(k); kept.delete(k); if (!a) { f.close(); return; } busy++; const b = new Uint8Array(f.allocationSize()), form = f.format, L = await f.copyTo(b); f.close(); if (form !== 'NV12' && form !== 'I420') throw new Error('decoded pictures come as ' + form);
    let y = 0, c = 0; for (let r = 0; r < H; r++) for (let x = 0, p = r * W, q = L[0].offset + r * L[0].stride; x < W; x++) { const d = a[p + x] - b[q + x]; y += d * d; }
    for (let r = 0; r < H / 2; r++) for (let x = 0, p = px + r * W; x < W; x++) { const d = a[p + x] - (form === 'NV12' ? b[L[1].offset + r * L[1].stride + x] : b[L[1 + x % 2].offset + r * L[1 + x % 2].stride + (x >> 1)]); c += d * d; } rows.push({ k, y, c }); busy--; };
  const dec = new VideoDecoder({ error: fail, output: f => { measure(f).catch(fail); } }), enc = new VideoEncoder({ error: fail, output: (c, m) => { if (m?.decoderConfig && !set) { set = true; dec.configure({ ...m.decoderConfig, hardwareAcceleration: 'prefer-software' }); } bytes += c.byteLength; dec.decode(c); } }); enc.configure(cfg); const crew = helpers(2);
  for await (const { data } of readFrames(plan, crew)) { if (i % every === 0) kept.set(i, data); const fr = new VideoFrame(data, { format: 'NV12', codedWidth: W, codedHeight: H, colorSpace: TV, timestamp: stamp(i), duration: stamp(1) }); enc.encode(fr, { keyFrame: i % (2 * fps) === 0, avc: { quantizer: qp } }); fr.close(); i++; const t = performance.now(); while ((enc.encodeQueueSize > 3 || dec.decodeQueueSize > 8 || busy > 6) && !err) { await new Promise(r => setTimeout(r, 1)); if (performance.now() - t > 60000) throw new Error('encoder or decoder does not go on'); } if (err) throw err; }
  await enc.flush(); await dec.flush(); while (busy && !err) await new Promise(r => setTimeout(r, 5)); enc.close(); dec.close(); crew.end(); if (err) throw err; if (rows.length !== Math.ceil(i / every)) throw new Error(`${rows.length} pictures came back of ${Math.ceil(i / every)}`);
  const sum = k => rows.reduce((s, r) => s + r[k], 0), low = (k, n) => { const r = rows.reduce((a, b) => b[k] > a[k] ? b : a); return [dB(r[k], n), plan.ranges[0].a + r.k]; }; return { qp, hardware: cfg.hardwareAcceleration, pictures: rows.length, MBeach: +(bytes / i / 1e6).toFixed(4), Mbit: +(bytes * 8 * fps / i / 1e6).toFixed(1), luma: dB(sum('y'), px * rows.length), chroma: dB(sum('c'), px / 2 * rows.length), worstLuma: low('y', px), worstChroma: low('c', px / 2) };
}
export default async function ({ job: { args }, log, save }) {
  const plan = await planOf(args.dir), out = { ...plan, sums: [], own: [] };
  if (args.qp) for (const qp of [args.qp].flat()) { const r = await own(plan, qp, args.every || 1); out.own.push(r); await log(`our own encoder (${r.hardware}), --qp ${qp}: ${r.MBeach} MB each, ${r.Mbit} Mbit/s, ${r.pictures} pictures measured: luma ${r.luma} dB (worst ${r.worstLuma[0]} dB at picture ${r.worstLuma[1]}), chroma ${r.chroma} dB (worst ${r.worstChroma[0]} dB at picture ${r.worstChroma[1]})`); }
  else { const crew = helpers(2); for await (const { f, data } of readFrames(plan, crew)) out.sums.push([f, Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), x => x.toString(16).padStart(2, '0')).join('')]); crew.end(); await log(`${out.sums.length} pictures unpacked by the browser`); }
  if (args.out) await save(args.out, new Blob([JSON.stringify(out)]));
}
