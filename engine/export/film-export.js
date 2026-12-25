// Soma engine: film export in two steps. drawFrames() writes finished pictures to the disk without loss, in as many browsers as we like. encodeFilm() then
// reads all of them in order and encodes picture and sound in one single pass. No pieces are joined, so nothing can change where one worker ends and the next begins.
// A .frames file is: uint32 header length, JSON header { form, W, H, fps, clip, frames, bytes, sums }, SHA-256 of this JSON, then the packed frames. Finished files survive a crash or restart.
import { layout, parseBoxes } from './mp4.js';
import { Program } from '../gl.js';
import { readWav } from '../audio/wav.js';

const CODECS = [[1920 * 1088, 60, 'avc1.64002a'], [3840 * 2176, 30, 'avc1.640033'], [3840 * 2176, 60, 'avc1.640034']];
async function config(W, H, fps, qp) {
  if (!(qp >= 1 && qp <= 51)) throw new Error('--qp must be a number from 1 to 51'); const codec = CODECS.find(([px, f]) => W * H <= px && fps <= f)?.[2]; if (codec) for (const hw of ['prefer-hardware', 'no-preference', 'prefer-software']) { const c = { codec, width: W, height: H, framerate: fps, bitrateMode: 'quantizer', latencyMode: 'quality', hardwareAcceleration: hw, avc: { format: 'avc' } }; if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } throw new Error(`No H.264 encoder for ${W}x${H}@${fps}`);
}
const TV = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }, FLAT = `#version 300 es
void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}`;
/** The finished canvas as NV12 bytes in BT.709 "TV" range (black 16, white 235): the one form every player, television and editor reads the same way.
 *  Without this step the browser hands the encoder full-range colour. Four bytes go into each RGBA pixel, so one readPixels returns the whole frame.
 *  up: every row minus the row above it (mod 256), which packs to about half. This is a second step on the finished bytes, in whole numbers, so undoing it is exact. */
export function packer(gl, W, H, { up = false } = {}) {
  if (W % 4 || H % 2) throw new Error('the picture width must divide by 4 and the height by 2');
  const tex = (w, h, f) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, f, w, h); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); return t; };
  const w = W / 4, h = H * 3 / 2, vao = gl.createVertexArray(), buf = new Uint8Array(W * h), board = () => { const t = tex(w, h, gl.RGBA8), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f }; };
  const src = tex(W, H, gl.RGB8) /* the canvas has no alpha, so the copy may not have it either */, yuv = board(), low = up && board();
  const p = new Program(gl, FLAT, `#version 300 es
precision highp float;precision highp int;uniform sampler2D uSrc;uniform vec2 uSize;out vec4 o;const vec3 K=vec3(.2126,.7152,.0722);
vec3 px(int x,int y){ivec2 s=ivec2(uSize);return texelFetch(uSrc,ivec2(clamp(x,0,s.x-1),s.y-1-y),0).rgb;}
float Y(int x,int y){return (16.+219.*dot(px(x,y),K))/255.;}
vec2 C(int x,int y){vec3 c=(px(x-1,y)+2.*px(x,y)+px(x+1,y)+px(x-1,y+1)+2.*px(x,y+1)+px(x+1,y+1))/8.;float l=dot(c,K);return (128.+224.*vec2((c.b-l)/1.8556,(c.r-l)/1.5748))/255.;}/* chroma sits on the left column, as H.264 expects */
void main(){ivec2 q=ivec2(gl_FragCoord.xy);int x=q.x*4,H=int(uSize.y);if(q.y<H)o=vec4(Y(x,q.y),Y(x+1,q.y),Y(x+2,q.y),Y(x+3,q.y));else{int y=(q.y-H)*2;o=vec4(C(x,y),C(x+2,y));}}`, 'nv12');
  const m = up && new Program(gl, FLAT, `#version 300 es
precision highp float;precision highp int;uniform highp sampler2D uSrc;uniform vec2 uSize;out vec4 o;ivec4 at(ivec2 q){return ivec4(texelFetch(uSrc,q,0)*255.+.5);}
void main(){ivec2 q=ivec2(gl_FragCoord.xy);ivec4 a=at(q);if(q.y!=0&&q.y!=int(uSize.y))a=(a-at(q-ivec2(0,1)))&255;o=vec4(a)/255.;}`, 'minus the row above');
  const pass = (prog, tex, to) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, w, h); prog.use().set('uSrc', { tex }).set('uSize', [W, H]); gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  return () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H); for (const k of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST]) gl.disable(k); pass(p, src, yuv.f); if (m) pass(m, yuv.t, low.f); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf); gl.bindFramebuffer(gl.FRAMEBUFFER, null); const e = gl.getError(); if (e) throw new Error('colour step: WebGL error 0x' + e.toString(16)); return buf; };
}
/** Stops before an hour is wasted: right graphics card, H.264 encoder, and an AAC encoder if there is sound. Also run at the start of every worker. rate: samples a second of the sound that is to be encoded, 0 or nothing = none. */
export async function checkMachine({ gl, W, H, fps, qp, part, rate }) {
  const x = gl?.getExtension('WEBGL_debug_renderer_info'), name = x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'unknown'; if (/swiftshader|basic render|llvmpipe|software/i.test(name)) throw new Error('drawing in software, not on the graphics card: ' + name); if (part) return { cfg: null, name };      // a computer that only draws a part needs no encoder
  const cfg = await config(W, H, fps, qp); if (cfg.hardwareAcceleration !== 'prefer-hardware') throw new Error('no H.264 encoder on the graphics card');
  if (rate && !(await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: 192000 })).supported) throw new Error(`this browser cannot write AAC sound with ${rate} samples a second`); return { cfg, name };
}

/** The form of the stored frames. tools/soma.py knows the same word: change both together, and old files are drawn again. */
export const FORM = 'nv12-bt709-tv, minus the row above, deflate-raw / 2';
/** Helper threads. Packing one 1080p frame costs a thread about 0.2 s, and the one that draws should not have to wait for it. The checksum covers the packed bytes, so Python can check a file without opening it. */
const HELPER = `const hex = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)).subarray(0, 16), x => x.toString(16).padStart(2, '0')).join('');
const through = async (s, b) => { const w = s.writable.getWriter(); w.write(b).catch(() => {}); w.close().catch(() => {}); return new Uint8Array(await new Response(s.readable).arrayBuffer()); };   // one single write: the result may not depend on how the bytes arrive
onmessage = async ({ data: { id, b, sum, W, H } }) => { try {
  if (!sum) { const o = await through(new CompressionStream('deflate-raw'), b); postMessage({ id, b: o, sum: await hex(o) }, [o.buffer]); return; }
  if (await hex(b) !== sum) throw new Error('its checksum is wrong'); const o = await through(new DecompressionStream('deflate-raw'), b), y = W * H; if (o.length !== y * 1.5) throw new Error('it has the wrong length');
  for (const [a, z] of [[0, y], [y, y * 1.5]]) for (let i = a + W; i < z; i++) o[i] += o[i - W]; postMessage({ id, b: o }, [o.buffer]);
} catch (e) { postMessage({ id, err: String(e?.message || e) }); } };`;
export function helpers(n) {
  const url = URL.createObjectURL(new Blob([HELPER], { type: 'text/javascript' })), open = new Map(); let id = 0;
  const all = Array.from({ length: n }, () => { const w = new Worker(url); w.onmessage = ({ data: d }) => { const [yes, no] = open.get(d.id); open.delete(d.id); d.err ? no(new Error(d.err)) : yes(d); }; w.onerror = e => { for (const [, no] of open.values()) no(new Error('helper thread: ' + e.message)); }; return w; });
  return { do: (m, move = [m.b.buffer]) => new Promise((yes, no) => { open.set(++id, [yes, no]); all[id % n].postMessage({ ...m, id }, move); }), end() { all.forEach(w => w.terminate()); URL.revokeObjectURL(url); } };
}
const beats = () => { let n = 0, at = performance.now(); return async (k, now) => { n += k; if (n && (now || performance.now() - at > 2000)) { await fetch('/__beat', { method: 'POST', body: String(n) }); n = 0; at = performance.now(); } }; };

/** Step one, in every worker: ask for a range { name, a, b, clip }, draw its frames, save the file, ask again. The scenes stay built, so one browser goes on for a long time.
 *  With a clip (the reel of transitions) the slate is painted onto the finished overlay. The frame itself is the one of the film: same time, same frame number. */
export async function drawFrames({ job, log, note, save, load, next, Engine, W, H, N }) {
  if (job.form !== FORM) throw new Error('tools/soma.py and engine/export/film-export.js do not name the same form of frames'); let r = await next(); if (!r) return;      // asked first: a browser that cannot build the scenes then counts as a failed try of this range
  const cv = new OffscreenCanvas(W, H), E = new Engine(cv, { width: W, height: H, shadowSize: 4096 }), mod = await load(job.film || 'film/film.js'), film = await mod.createFilm(E, { width: W, height: H, captions: job.captions !== false }); const { name: gpu } = await checkMachine({ gl: E.gl, W, H, fps: job.fps, qp: job.qp, part: job.part }); if (film.problems?.length) throw new Error(film.problems.join('; '));
  const pack = packer(E.gl, W, H, { up: true }), crew = helpers(2), beat = beats(), reel = r.clip && await load('engine/export/reel.js'), card = reel && new OffscreenCanvas(W, H).getContext('2d');
  const slated = (t, clip) => { card.clearRect(0, 0, W, H); const o = film.overlayAt?.(t); if (o) card.drawImage(o, 0, 0, W, H); reel.slate(card, { W, H }, clip, t); return card.canvas; };
  for (; r; r = await next()) {
    const { name, a, b, clip = null } = r, frames = [], ms = [], done = []; let packing = [];
    for (let f = a; f < b; f++) {
      const t0 = performance.now(), t = f / job.fps; await film.prepare?.(t); film.renderAt(t, { samples: N, frame: f, shutter: 0.5 / job.fps, ...(clip ? { overlay: slated(t, clip) } : {}) }); if (E.gl.isContextLost()) throw new Error('the graphics card dropped the picture at frame ' + f);
      const raw = pack().slice(); ms.push(+(performance.now() - t0).toFixed(1)); frames.push(f); packing.push(crew.do({ b: raw })); if (packing.length > 3) done.push(await packing.shift()); await beat(1, f === b - 1);
    }
    done.push(...await Promise.all(packing)); const ge = E.gl.getError(); if (ge || E.gl.isContextLost()) throw new Error('WebGL error 0x' + ge.toString(16));
    const head = new TextEncoder().encode(JSON.stringify({ form: FORM, W, H, fps: job.fps, clip, gpu, frames, bytes: done.map(d => d.b.length), sums: done.map(d => d.sum) })), n = new Uint8Array(4), seal = await crypto.subtle.digest('SHA-256', head); new DataView(n.buffer).setUint32(0, head.length);
    await save(`${job.dir}/${name}`, new Blob([n, head, seal, ...done.map(d => d.b)])); await note({ range: name, ms }); await log(`${name}: ${(ms.reduce((q, x) => q + x, 0) / ms.length).toFixed(0)} ms each, ${(done.reduce((q, d) => q + d.b.length, 0) / done.length / 1e6).toFixed(2)} MB each`);
  }
  crew.end();
}

/** Opens frame files in the order of the plan and hands out one frame after the other: { f, data }. Anything that is not exactly the planned next frame stops it.
 *  What is asked of the header is the same as in fault() of tools/soma.py. Change both together: a file that only one of them refuses would never be drawn again. */
export async function* readFrames({ dir, ranges, W, H, fps }, crew) {
  const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null), get = async r => {
    const bad = why => new Error(`${r.name} ${why}. Run the same command again: only this file is drawn again`), q = await fetch(`/${dir}/${r.name}`); if (!q.ok) throw bad('is missing'); const buf = await q.arrayBuffer(); let h, at;
    try { at = 4 + new DataView(buf).getUint32(0); const head = new Uint8Array(buf, 4, at - 4), seal = new Uint8Array(buf, at, 32); at += 32; if (String(new Uint8Array(await crypto.subtle.digest('SHA-256', head))) !== String(seal)) throw 0; h = JSON.parse(new TextDecoder().decode(head)); } catch { throw bad('is damaged at its beginning'); }
    if (h.form !== FORM || h.W !== W || h.H !== H || h.fps !== fps || !same(h.clip, r.clip)) throw bad('was made for another film'); if (h.frames.length !== r.b - r.a || h.frames.some((f, i) => f !== r.a + i) || h.bytes.length !== h.frames.length || h.sums.length !== h.frames.length || !h.bytes.every(n => Number.isInteger(n) && n > 0)) throw bad('does not hold the frames in its name');
    if (at + h.bytes.reduce((s, n) => s + n, 0) !== buf.byteLength) throw bad('is too short or too long'); return { h, buf, at, bad };
  };
  let ahead = get(ranges[0]);
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i], p = ranges[i - 1]; if (p && same(p.clip, r.clip) ? r.a !== p.b : r.clip && r.a !== r.clip.from || p?.clip && p.b !== p.clip.from + p.clip.count) throw new Error(`the frames are not in order: ${p?.name || 'the start'} is followed by ${r.name}`);
    const { h, buf, at, bad } = await ahead, q = []; ahead = ranges[i + 1] && get(ranges[i + 1]); ahead?.catch(() => {}); let k = 0, o = at;
    for (let d = 0; d < h.frames.length; d++) { while (k < h.frames.length && q.length < 6) { const f = h.frames[k], b = new Uint8Array(buf.slice(o, o += h.bytes[k])); const w = crew.do({ b, sum: h.sums[k++], W, H }).catch(e => { throw bad(`is damaged at frame ${f}: ${e.message}`); }); w.catch(() => {}); q.push(w); } yield { f: h.frames[d], data: (await q.shift()).b }; }
  }
}
/** All sound in one pass. cuts = [[from second, seconds], ...] of the finished mix, one behind the other. fade: seconds of soft edge at both ends of every cut. */
async function encodeAudio(wav, cuts, fade = 0) {
  const { rate, channels: ch } = wav, C = ch.length > 1 ? ch : [ch[0], ch[0]], at = cuts.map(([from, len]) => [Math.round(from * rate), Math.round(len * rate)]), n = at.reduce((s, x) => s + x[1], 0), all = [new Float32Array(n), new Float32Array(n)], samples = [], parts = [], k = Math.round(fade * rate), end = Math.max(...at.map(x => x[0] + x[1])); let asc = null, err = null, o = 0;
  if (C[0].length < end - rate * .05) throw new Error(`the sound file ends at ${(C[0].length / rate).toFixed(2)} s, but the film needs it until ${(end / rate).toFixed(2)} s`);
  for (const [from, len] of at) { for (let c = 0; c < 2; c++) { all[c].set(C[c].subarray(from, from + len), o); for (let i = 0; i < k; i++) { const g = .5 - .5 * Math.cos(Math.PI * (i + .5) / k); all[c][o + i] *= g; all[c][o + len - 1 - i] *= g; } } o += len; }
  const enc = new AudioEncoder({ error: e => { err = e; }, output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); parts.push(d); samples.push({ size: d.length }); if (m?.decoderConfig?.description) asc = new Uint8Array(m.decoderConfig.description); } });
  enc.configure({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: 192000 });
  for (let i = 0; i < n; i += 4096) { const m = Math.min(4096, n - i), d = new Float32Array(m * 2); for (let c = 0; c < 2; c++) d.set(all[c].subarray(i, i + m), c * m); const a = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: m, numberOfChannels: 2, timestamp: Math.round(i / rate * 1e6), data: d }); enc.encode(a); a.close(); if (enc.encodeQueueSize > 30) await new Promise(r => setTimeout(r, 1)); if (err) throw err; }
  await enc.flush(); enc.close(); if (err) throw err; return { rate, channels: 2, asc: asc || new Uint8Array([0x11, 0x90]), samples, parts, length: n / rate };
}
/** Step two, once: one encoder, set up once, constant quality, a key frame every 2 s, all frames in order. Encoded bytes go to the disk every 32 MB, so memory stays flat. Then the index is written and
 *  Python puts the file together from disk to disk. (Handing the whole film over as one upload fails somewhere between 0.5 and 0.8 GB.) The sound comes first: it is quick, and a missing or broken mix should not cost the picture pass. */
export async function encodeFilm({ job, log, note, save, next, W, H }) {
  const { ranges, cuts, fade } = await next(), { cfg } = await checkMachine({ W, H, fps: job.fps, qp: job.qp, rate: job.rate }), fps = job.fps, total = ranges.reduce((s, r) => s + r.b - r.a, 0), length = total / fps, stamp = i => Math.round(i * 1e6 / fps), gop = Math.round(fps * 2), V = [], beat = beats(), crew = helpers(4), t0 = performance.now(); let audio = null, aac = null, heard = null;
  if (job.audio) { const q = await fetch('/' + job.audio); if (!q.ok) throw new Error('no soundtrack at ' + job.audio + '. For a silent film say --audio ""'); const wav = await q.arrayBuffer(); heard = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', wav)), x => x.toString(16).padStart(2, '0')).join('') /* these are the bytes that are encoded, whatever happens to the file */; audio = await encodeAudio(readWav(wav), cuts, fade); audio.priming = await primingOf(audio); aac = `${job.dir}/film.aac`; await save(aac, new Blob(audio.parts)); audio.parts = null; let at = 0; for (const s of audio.samples) { s.file = aac; s.at = at; at += s.size; } if (Math.abs(audio.length - length) > .001) throw new Error(`the sound is ${audio.length} s, the picture ${length} s`); }
  let parts = [], held = 0, part = 0, avcC = null, configs = 0, err = null, i = 0, bytes = 0; const wrong = m => { err ||= new Error(m); }, file = () => `${job.dir}/film.v${String(part).padStart(3, '0')}`;
  const spill = async () => { const p = parts, f = file(); parts = []; held = 0; part++; await save(f, new Blob(p)); };
  const enc = new VideoEncoder({ error: e => { err ||= e; }, output: (c, meta) => {
    const n = V.length, d = new Uint8Array(c.byteLength), key = c.type === 'key'; c.copyTo(d); if (c.timestamp !== stamp(n)) wrong(`the encoder gave back the picture of ${c.timestamp} us as number ${n}`); if (n % gop === 0 && !key) wrong('no key frame at picture ' + n);
    if (meta?.decoderConfig?.description) { const s = meta.decoderConfig.colorSpace || {}, a = new Uint8Array(meta.decoderConfig.description).slice(); configs++; if (avcC && String(a) !== String(avcC)) wrong('the encoder changed its settings at picture ' + n); avcC ||= a; for (const k in TV) if (s[k] !== TV[k]) wrong(`the encoder says ${k} ${s[k]} at picture ${n}, not ${TV[k]}`); }
    V.push({ size: d.length, key: key ? 1 : 0, file: file(), at: held }); parts.push(d); held += d.length; bytes += d.length; } }); enc.configure(cfg);
  for await (const { data } of readFrames({ dir: job.dir, ranges, W, H, fps }, crew)) {
    const fr = new VideoFrame(data, { format: 'NV12', codedWidth: W, codedHeight: H, colorSpace: TV, timestamp: stamp(i), duration: stamp(1), transfer: [data.buffer] }); enc.encode(fr, { keyFrame: i % gop === 0, avc: { quantizer: job.qp } }); fr.close(); i++;
    while (enc.encodeQueueSize > 3 && !err) await new Promise(r => setTimeout(r, 1)); if (err) throw err; if (held > 32e6) await spill(); await beat(1);
  }
  await enc.flush(); enc.close(); crew.end(); if (err) throw err; if (i !== total || V.length !== total) throw new Error(`${total} frames planned, ${i} read, ${V.length} encoded`); if (!avcC) throw new Error('the encoder did not describe its stream'); await spill(); await beat(0, true);
  const { head, order } = layout({ video: { width: W, height: H, fps, avcC, color: TV, samples: V }, audio }), headFile = `${job.dir}/film.head`; parseBoxes(head.subarray(0, head.length - 16)); await save(headFile, new Blob([head]));
  const plan = [[headFile, 0, head.length]]; for (const [k, j] of order) { const s = k === 'v' ? V[j] : audio.samples[j], l = plan[plan.length - 1]; l[0] === s.file && l[1] + l[2] === s.at ? l[2] += s.size : plan.push([s.file, s.at, s.size]); }
  const r = await fetch('/__join?path=' + encodeURIComponent(job.out), { method: 'POST', body: JSON.stringify(plan) }); if (!r.ok) throw new Error('could not write ' + job.out);
  await note({ encode: { pictures: V.length, encoders: 1, partsOnDisk: part, configurations: configs, keyFrames: V.filter(v => v.key).length, pictureMB: +(bytes / 1e6).toFixed(2), msEach: +((performance.now() - t0) / total).toFixed(1), qp: job.qp, codec: cfg.codec, hardware: cfg.hardwareAcceleration, soundPackets: audio?.samples.length ?? 0, soundSha256: heard, priming: audio?.priming ?? null } });
  await log(`one pass over ${V.length} frames: ${W}x${H}, ${fps} fps, ${length.toFixed(2)} s, ${(plan.reduce((q, x) => q + x[2], 0) / 1e6).toFixed(1)} MB, ${((performance.now() - t0) / total).toFixed(1)} ms each, ${audio ? audio.samples.length + ' sound packets, priming ' + audio.priming : 'no sound'}`);
}
/** AAC encoders put silence in front. Measure it by decoding the first packets of a click so sound stays in sync. */
async function primingOf(a) {
  const n = 9600, src = new Float32Array(n * 2); src[4800] = src[n + 4800] = 0.9; const pk = []; let cfg = null;
  const e = new AudioEncoder({ error() {}, output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); pk.push([d, c.timestamp]); if (m?.decoderConfig) cfg = m.decoderConfig; } }); e.configure({ codec: 'mp4a.40.2', sampleRate: a.rate, numberOfChannels: 2, bitrate: 192000 }); e.encode(new AudioData({ format: 'f32-planar', sampleRate: a.rate, numberOfFrames: n, numberOfChannels: 2, timestamp: 0, data: src })); await e.flush();
  const out = [], d = new AudioDecoder({ error() {}, output: f => { const x = new Float32Array(f.numberOfFrames); f.copyTo(x, { planeIndex: 0, format: 'f32-planar' }); out.push(...x); f.close(); } }); d.configure({ codec: 'mp4a.40.2', sampleRate: a.rate, numberOfChannels: 2, description: cfg?.description || a.asc }); pk.forEach(([p], i) => d.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(i * 1024 / a.rate * 1e6), data: p }))); await d.flush();
  let best = 0, at = 4800; out.forEach((v, i) => { if (Math.abs(v) > best) { best = Math.abs(v); at = i; } }); return Math.max(0, at - 4800);
}
