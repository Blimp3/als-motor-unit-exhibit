// Do sound and picture of a finished MP4 stay together, from the first second to the last?
//   python tools/soma.py script tests/sync.js --args "file=out/x.mp4 from=74.5 mix=film/audio/mix.wav"     from = film second at which the file begins
// compares the sound in the file with the mix (time and level at the start, in the middle, at the end, at the last spoken word and at the end card), and checks the time stamps of the pictures.
// A film without an audio track fails; for one that is silent on purpose say "mix=". The proof for the way from picture to sound is a small film of our own with a
// flash and a click at the same moments, made by the same command as the real film. Three steps (30 = its length in seconds, take 206 to be sure about a slow drift):
//   python tools/soma.py script tests/sync.js --args "click=30"
//   python tools/soma.py film --film tests/sync.js --audio out/probes/click.wav --to 30 --size 320x180 --samples 1 --workers 1 --out out/probes/flash.mp4
//   python tools/soma.py script tests/sync.js --args "proof=out/probes/flash.mp4"
// The last step also plants errors, to show that this test would find them, and writes down how the colour bars come back (out/probes/bars.json).
// An offset above 0 means: the sound comes too late. People begin to notice about 40 ms early or 60 ms late.
import { parseBoxes } from '../engine/export/mp4.js';
import { readWav, writeWav } from '../engine/audio/wav.js';
import { fit, edge, power } from '../engine/audio/fit.js';
const LIMIT = 5, DRIFT = 2, LEVEL = 1;                                         // ms: an offset, and a change of the offset, that we do not accept; dB: a difference in level, left or right
const part = async (u, a, z) => { const r = await fetch('/' + u, { headers: { Range: `bytes=${a}-${z}` } }); if (r.status !== 206) throw new Error(`cannot read ${u} (${r.status})`); return { b: new Uint8Array(await r.arrayBuffer()), size: +r.headers.get('Content-Range').split('/')[1] }; };
const later = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]), ms = x => x == null ? 'not measured' : (x > 0 ? '+' : '') + x.toFixed(2) + ' ms';

/** The index of an MP4: for each track its samples with place, size, key flag and the second at which the film shows them. The edit list is already counted in. */
export async function open(file) {
  let at = 0, size = 1, moov = null; while (at < size && !moov) { const h = await part(file, at, at + 15), d = new DataView(h.b.buffer); size = h.size; let n = d.getUint32(0); if (n === 1) n = Number(d.getBigUint64(8)); if (String.fromCharCode(...h.b.subarray(4, 8)) === 'moov') moov = (await part(file, at, at + n - 1)).b; at += n || size; }
  if (!moov) throw new Error('no index in ' + file); const d = new DataView(moov.buffer), u = o => d.getUint32(o), tree = parseBoxes(moov)[0].children, movie = u(tree.find(b => b.type === 'mvhd').start + 20), out = { file, size };
  for (const trak of tree.filter(b => b.type === 'trak')) {
    const get = p => p.split('/').reduce((b, n) => b?.children?.find(c => c.type === n), trak), st = n => get('mdia/minf/stbl/' + n)?.start, md = get('mdia/mdhd').start, v1 = moov[md + 8] === 1, scale = u(md + (v1 ? 28 : 20)), kind = String.fromCharCode(...moov.subarray(get('mdia/hdlr').start + 16, get('mdia/hdlr').start + 20));
    let wait = 0, skip = 0, shown = null; const el = get('edts/elst')?.start; if (el) for (let i = 0, n = u(el + 12); i < n; i++) { const o = el + 16 + i * 12, m = d.getInt32(o + 4); if (moov[el + 8]) throw new Error('long edit lists are not read here'); if (m < 0) wait += u(o) / movie; else { if (shown === null) skip = m / scale; shown = (shown || 0) + u(o) / movie; } }
    const S = [], sz = st('stsz'), n = u(sz + 16), same = u(sz + 12), tt = st('stts'); for (let i = 0, k = 0, t = 0, r = 0; i < n; i++) { while (r >= u(tt + 16 + k * 8)) { k++; r = 0; } S.push({ i, size: same || u(sz + 20 + i * 4), t: t / scale - skip + wait, tick: t }); t += u(tt + 20 + k * 8); r++; }
    if (st('ctts')) throw new Error('tables that move packets in time (ctts) are not read here'); const ss = st('stss'); if (ss) for (let i = 0; i < u(ss + 12); i++) S[u(ss + 16 + i * 4) - 1].key = true; else S.forEach(s => { s.key = true; });
    const co = st('co64') ?? st('stco'), wide = st('co64') !== undefined, sc = st('stsc'), runs = u(sc + 12); for (let c = 0, i = 0, r = 0; c < u(co + 12); c++) { while (r + 1 < runs && c + 1 >= u(sc + 16 + (r + 1) * 12)) r++; let p = wide ? Number(d.getBigUint64(co + 16 + c * 8)) : u(co + 16 + c * 4); for (let k = u(sc + 20 + r * 12); k-- && i < n; i++) { S[i].at = p; p += S[i].size; } }
    const e = st('stsd') + 16, T = { kind, scale, S, skip, wait, stored: Number(v1 ? d.getBigUint64(md + 32) : u(md + 24)) / scale }; T.seconds = shown ?? T.stored;
    if (kind === 'vide') { const c = parseBoxes(moov, e + 86, e + u(e)).find(b => b.type === 'avcC'); T.avcC = moov.slice(c.start + 8, c.start + c.size); T.W = d.getUint16(e + 32); T.H = d.getUint16(e + 34); T.codec = 'avc1.' + [...T.avcC.subarray(1, 4)].map(x => x.toString(16).padStart(2, '0')).join(''); T.fps = S.length / T.stored; out.v = T; }
    else if (kind === 'soun') { const c = parseBoxes(moov, e + 36, e + u(e)).find(b => b.type === 'esds'); let p = c.start + 12; const tag = () => { const t = moov[p++]; let n = 0, x; do { x = moov[p++]; n = n * 128 + (x & 127); } while (x & 128); return [t, n]; }; tag(); p += 3; tag(); p += 13; const [, n] = tag(); T.asc = moov.slice(p, p + n); T.channels = d.getUint16(e + 24); out.a = T; }
  }
  return out;
}
/** The bytes of samples i..j. Neighbours in the file are read in one go. */
async function packets(file, T, i, j) {
  const out = []; for (let a = i; a <= j;) { let b = a; while (b < j && T.S[b + 1].at === T.S[b].at + T.S[b].size && T.S[b + 1].at - T.S[a].at < 8e6) b++; const { b: d } = await part(file, T.S[a].at, T.S[b].at + T.S[b].size - 1); for (let k = a; k <= b; k++) out.push(d.subarray(T.S[k].at - T.S[a].at, T.S[k].at - T.S[a].at + T.S[k].size)); a = b + 1; } return out;
}
/** What is heard between two film seconds: both sides together, or only one of them (0 or 1). It starts a few packets early, because every AAC packet needs the one before it. */
async function heard(M, t0, t1, side = null) {
  const T = M.a, r = T.scale, n = Math.round((t1 - t0) * r), x = new Float32Array(n), zero = Math.round((t0 + T.skip - T.wait) * r), step = T.S.length > 1 ? T.S[1].tick : 1024, i = Math.max(0, Math.floor(zero / step) - 4), j = Math.min(T.S.length - 1, Math.ceil((zero + n) / step) + 1); let err = null, got = 0;
  const dec = new AudioDecoder({ error: e => { err = e; }, output: f => { const L = f.numberOfFrames, a = new Float32Array(L), at = Math.round(f.timestamp * r / 1e6) - zero, C = f.numberOfChannels; for (let c = 0; c < C; c++) if (side === null || c === side) { f.copyTo(a, { planeIndex: c, format: 'f32-planar' }); for (let k = Math.max(0, -at); k < L && at + k < n; k++) x[at + k] += side === null ? a[k] / C : a[k]; } got += L; f.close(); } });
  dec.configure({ codec: 'mp4a.40.2', sampleRate: r, numberOfChannels: T.channels, description: T.asc }); (await packets(M.file, T, i, j)).forEach((d, k) => dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(T.S[i + k].tick / r * 1e6), data: d }))); await dec.flush(); dec.close(); if (err) throw err; if (!got) throw new Error('no sound came out of the decoder'); return x;
}
/** The same stretch of the WAV file, silence outside of it. Only the needed bytes are read. */
async function written(file, t0, t1, side = null) {
  const h = (await part(file, 0, 4095)).b, d = new DataView(h.buffer); let p = 12, f = null; while (String.fromCharCode(...h.subarray(p, p + 4)) !== 'data') { if (String.fromCharCode(...h.subarray(p, p + 3)) === 'fmt') f = { ch: d.getUint16(p + 10, true), rate: d.getUint32(p + 12, true), B: d.getUint16(p + 20, true) }; p += 8 + d.getUint32(p + 4, true); if (p > 4000) throw new Error('unknown WAV header'); } p += 8;
  const total = Math.floor(d.getUint32(p - 4, true) / f.B), a = Math.round(t0 * f.rate), n = Math.round((t1 - t0) * f.rate), lo = Math.max(0, a), hi = Math.min(total, a + n), x = new Float32Array(n); if (hi <= lo) return { x, rate: f.rate, seconds: total / f.rate };
  const { channels: C } = readWav(await new Blob([h.subarray(0, p), (await part(file, p + lo * f.B, p + hi * f.B - 1)).b]).arrayBuffer()); const K = side === null ? C : [C[Math.min(side, C.length - 1)]]; for (const c of K) for (let i = 0; i < c.length; i++) x[lo - a + i] += c[i] / K.length; return { x, rate: f.rate, seconds: total / f.rate };
}
/** Offset and level of the sound at the start, in the middle and at the end, against the mix. In each place it takes the loudest seconds, because silence has no time. places: others instead, [[name, from, to], ...] in seconds of the file. */
export async function sound(M, mix, from = 0, places = null) {
  const D = M.a.seconds, most = Math.max(.2, Math.min(3, D / 4)), room = Math.min(20, D / 3), out = [], reach = 1;
  for (const [where, a, z] of places || [['start', 0, room], ['middle', (D - room) / 2, (D + room) / 2], ['end', D - room, D]]) { const w = Math.min(most, z - a);
    const { x, rate } = await written(mix, from + a, from + z), e = edge(x), n = Math.round(w * rate), hop = Math.round(rate / 20); if (rate !== M.a.scale) throw new Error(`the mix has ${rate} samples a second, the film ${M.a.scale}`); let best = -1, t = a; for (let i = 0; i + n <= e.length; i += hop) { const p = power(e.subarray(i, i + n)); if (p > best) { best = p; t = a + i / rate; } }
    if (best < 1e-11) { out.push({ where, t, w, offset: null, like: 0 }); continue; } const h = await heard(M, t, t + w); if (power(edge(h)) < 1e-11) { out.push({ where, t, w, offset: null, like: 0, silent: true }); continue; }
    const f = fit(h, (await written(mix, from + t - reach, from + t + w + reach)).x); const level = []; for (const side of [0, 1]) level.push(10 * Math.log10((power(await heard(M, t, t + w, Math.min(side, M.a.channels - 1))) + 1e-12) / (power((await written(mix, from + t, from + t + w, side)).x) + 1e-12)));
    out.push({ where, t, w, offset: (reach - f.at / rate) * 1000, like: f.like, level });
  } return out;
}
/** The whole file against the mix, half a second at a time and each side alone: [{ from, to, side, off }] where the level is more than 3 dB away although the mix can be heard (above -55 dB), or where the file has sound and the mix has none. */
export async function gaps(M, mix, from = 0) {
  const D = M.a.seconds, out = []; for (const side of [0, 1]) { let g = null; for (let a = 0; a < D - .1; a += 20) { const z = Math.min(D, a + 20), h = await heard(M, a, z, Math.min(side, M.a.channels - 1)), { x, rate } = await written(mix, from + a, from + z, side), n = rate / 2;
    for (let i = 0; i + n / 2 <= x.length; i += n) { const [p, q] = [h, x].map(b => 10 * Math.log10(power(b.subarray(i, i + n)) + 1e-12)), t = a + i / rate, wrong = Math.max(p, q) > -55 && Math.abs(p - q) > 3; if (!wrong) { g = null; continue; } if (g) { g.to = t + .5; if (Math.abs(p - q) > Math.abs(g.off)) g.off = p - q; } else out.push(g = { from: t, to: t + .5, side, off: p - q }); } } } return out;
}
/** Decodes the pictures i..j. pick(frame) may measure something on each one. */
export async function pictures(M, i, j, pick) {
  const T = M.v; let k = i; while (k && !T.S[k].key) k--; const out = []; let err = null; const dec = new VideoDecoder({ error: e => { err = e; }, output: f => { const n = k + out.length; out.push({ i: n, t: f.timestamp / 1e6, v: n >= i && pick ? pick(f) : null }); f.close(); } });
  dec.configure({ codec: T.codec, codedWidth: T.W, codedHeight: T.H, description: T.avcC }); const P = await packets(M.file, T, k, j); for (let q = 0; q < P.length; q++) { dec.decode(new EncodedVideoChunk({ type: T.S[k + q].key ? 'key' : 'delta', timestamp: Math.round(T.S[k + q].t * 1e6), data: P[q] })); while (dec.decodeQueueSize > 8 && !err) await new Promise(r => setTimeout(r, 2)); } await dec.flush(); dec.close(); if (err) throw err; if (out.length !== j - k + 1) throw new Error(`${out.length} pictures came out of ${j - k + 1} packets`); return out.filter(x => x.i >= i);
}
/** The time stamps of the first, middle and last pictures: from our reading of the index through the decoder, and from the browser's own player. */
async function stamps(M, bad) {
  const T = M.v, n = T.S.length, m = n >> 1, v = document.createElement('video'), out = []; v.muted = true; v.preload = 'auto'; v.src = '/' + M.file; await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('the browser cannot play it: ' + v.error?.message)); });
  for (const [where, a, b] of [['first', 0, Math.min(9, n - 1)], ['middle', m, Math.min(n - 1, m + 2)], ['last', Math.max(0, n - 10), n - 1]]) {
    const P = await pictures(M, a, b), off = Math.max(...P.map(p => Math.abs(p.t - p.i / T.fps))) * 1000, i = where === 'last' ? n - 1 : where === 'first' ? 0 : m; const seen = new Promise(r => v.requestVideoFrameCallback((_, x) => r(Number.isFinite(x?.mediaTime) ? x.mediaTime : null))); v.currentTime = (i + .5) / T.fps; const s = await later(seen, 20000);
    out.push({ where, from: P[0].t, to: P[P.length - 1].t, worst: off, player: s === null ? null : (s - i / T.fps) * 1000 }); if (off > .01) bad.push(`${where} pictures are ${off.toFixed(2)} ms away from their place`); if (s === null) bad.push(`the player never showed the ${where} picture, so nothing is known about it`); else if (Math.abs(s - i / T.fps) > .002) bad.push(`the player shows the ${where} picture ${((s - i / T.fps) * 1000).toFixed(1)} ms away from its place`);
  } v.removeAttribute('src'); return out;
}
/** What the loudest seconds can miss: the last spoken word and the end card, [[name, from, to], ...] in film seconds. */
async function ending() {
  const { CUE, DURATION } = await import('../film/timing.js'), r = await fetch('/film/audio/voice.json', { cache: 'no-store' }); if (!r.ok) throw new Error('film/audio/voice.json is not there, so nobody knows when the last word is spoken. Make it with film/audio/render-voice.js'); const w = (await r.json()).lines.at(-1).words.at(-1); return [['last word', w.start - .3, w.end + .3], ['end card', CUE.endCard, DURATION]];
}
/** Everything about one file. moments: like ending(), instead of it. Returns {problems, sound, pictures, ...}. */
export async function check({ file, mix, from = 0, moments = null }, log) {
  const M = await open(file), bad = [], r = { file, problems: bad }; if (!M.v) throw new Error('no picture in ' + file); await log(`${file}: picture ${M.v.seconds.toFixed(3)} s, ${M.v.S.length} at ${M.v.fps.toFixed(3)} per second, ${M.v.W}x${M.v.H}. ` + (M.a ? `Sound ${M.a.seconds.toFixed(3)} s, difference ${ms((M.a.seconds - M.v.seconds) * 1000)}; ${M.a.S.length} packets, the first ${Math.round(M.a.skip * M.a.scale)} samples are skipped` : 'No sound'));
  r.pictures = await stamps(M, bad); for (const p of r.pictures) await log(`  ${p.where} pictures: ${p.from.toFixed(4)} to ${p.to.toFixed(4)} s, at most ${p.worst.toFixed(3)} ms from their place; the player says ${ms(p.player)}`); r.seconds = { picture: M.v.seconds, sound: M.a?.seconds ?? null };
  if (!M.a) { if (mix !== '') bad.push('there is no sound in this file. If that is on purpose, say "mix="'); return r; } if (Math.abs(M.a.seconds - M.v.seconds) > .05) bad.push('picture and sound have different lengths'); if (!mix) return r;
  const L = (moments || await ending()).map(([n, a, z]) => [n, a - from, Math.min(z - from, M.a.seconds)]), inside = L.filter(([, a, z]) => a >= 0 && z - a > .2); r.sound = await sound(M, mix, from); r.ending = await sound(M, mix, from, inside); if (inside.length < L.length) await log(`  not in this file, so not compared: ${L.filter(q => !inside.includes(q)).map(q => q[0]).join(', ')}`);
  for (const s of [...r.sound, ...r.ending]) await log(`  sound at the ${s.where}, ${s.t.toFixed(2)} s: ${s.silent ? 'the file is silent here, the mix is not' : s.offset == null ? 'the mix is silent here, nothing to compare' : `offset ${ms(s.offset)}, ${(s.like * 100).toFixed(1)}% alike, level left ${s.level[0].toFixed(2)} dB, right ${s.level[1].toFixed(2)} dB`}`);
  for (const s of [...r.sound, ...r.ending]) if (s.silent) bad.push(`no sound in the file at the ${s.where}, although the mix has some`); else if (s.offset == null) { if (r.ending.includes(s)) bad.push(`the mix has no sound at the ${s.where}`); } else if (Math.max(...s.level.map(Math.abs)) > LEVEL) bad.push(`the sound at the ${s.where} is ${s.level.map(v => v.toFixed(1)).join(' (left) and ')} dB (right) away from the mix`);
  r.gaps = await gaps(M, mix, from); await log(`  the whole file, half a second at a time: ${r.gaps.length ? r.gaps.length + ' stretches do not fit' : 'every one has the level of the mix'}`); for (const g of r.gaps.slice(0, 6)) bad.push(`from ${g.from.toFixed(1)} to ${g.to.toFixed(1)} s the ${g.side ? 'right' : 'left'} side is up to ${Math.abs(g.off).toFixed(0)} dB ${g.off < 0 ? 'softer' : 'louder'} than the mix`);
  const S = r.sound.filter(s => s.offset != null); for (const s of [...S, ...r.ending.filter(s => s.offset != null)]) if (s.like < .7) bad.push(`the sound at the ${s.where} does not fit the mix (${(s.like * 100).toFixed(0)}% alike): another mix, or a wrong "from"?`); else if (Math.abs(s.offset) > LIMIT) bad.push(`the sound is ${ms(s.offset)} off at the ${s.where}`);
  if (S.length < 2) bad.push('too much silence to say anything about a drift'); else { r.drift = S[S.length - 1].offset - S[0].offset; await log(`  drift from start to end: ${ms(r.drift)}`); if (Math.abs(r.drift) > DRIFT) bad.push(`the sound drifts by ${ms(r.drift)}`); } return r;
}

// ---- the proof film: colour bars above, black below, and at the moments of beats() the lower half is white for three pictures while a click is heard ----
const beats = D => { const o = []; for (let t = 1; t < D - .3; t += 2.5) o.push(t); return o; };
export const BARS = [[255, 255, 255], [255, 255, 0], [0, 255, 255], [0, 255, 0], [255, 0, 255], [255, 0, 0], [0, 0, 255], [0, 0, 0], [16, 16, 16], [64, 64, 64], [128, 128, 128], [192, 192, 192], [255, 138, 91], [255, 61, 110], [59, 130, 246], [11, 16, 38]];
/** The exporter loads this file as if it were the film. */
export async function createFilm(E, { width: W, height: H }) {
  const gl = E.gl, flat = (x, y, w, h, c) => { gl.scissor(x, y, w, h); gl.clearColor(c[0] / 255, c[1] / 255, c[2] / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT); };
  return { problems: [], renderAt(t) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.enable(gl.SCISSOR_TEST); const on = t >= 1 - 1e-6 && (t - 1 + 1e-6) % 2.5 < .05 - 1e-6 ? 255 : 0; flat(0, 0, W, H / 2, [on, on, on]); BARS.forEach((c, i) => flat(i % 8 * W / 8, H - (i < 8 ? 1 : 2) * H / 4, W / 8, H / 4, c)); gl.disable(gl.SCISSOR_TEST); } };
}
/** A click whose loudest sample lies exactly on t * stretch. */
const clicks = (D, stretch = 1, rate = 48000) => { const x = new Float32Array(Math.round(D * rate)); for (const t of beats(D)) { const at = Math.round(t * stretch * rate); for (let i = -48; i <= 48; i++) if (at + i < x.length) x[at + i] += .8 * Math.cos(i / rate * 2 * Math.PI * 3000) * (.5 + .5 * Math.cos(i / 48 * Math.PI)); } return writeWav([x, x], rate); };
async function proof(file, { log, save }) {
  const wav = 'out/probes/click.wav', bad = [], first = await open(file), fps = Math.round(first.v.fps), D = first.v.seconds, n = first.v.S.length, { W, H } = first.v;
  const M = first, B = beats(D), last = B[B.length - 1], moments = [['last click', last - .5, last + .5]], r = await check({ file, mix: wav, moments }, log); bad.push(...r.problems); const g = new OffscreenCanvas(16, 16).getContext('2d', { willReadFrequently: true });
  const light = f => { g.drawImage(f, f.visibleRect.width * .1, f.visibleRect.height * .6, f.visibleRect.width * .8, f.visibleRect.height * .3, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i + 1]; return s / 256; };
  const whole = M.size < 2e8 ? (await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(await (await fetch('/' + file)).arrayBuffer())).getChannelData(0) : null, top = (x, a) => { let b = 0; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > Math.abs(x[b])) b = i; return a + b / 48000; };
  for (const t of [B[0], B[B.length >> 1], B[B.length - 1]]) { const i = Math.round(t * fps), P = await pictures(M, i - 5, Math.min(n - 1, i + 6), light), k = P.findIndex(p => p.v > 128), flash = P[k].t, click = top(await heard(M, t - .25, t + .25), t - .25), a = Math.round((t - .25) * 48000), player = whole && top(whole.subarray(a, a + 24000), a / 48000), d = (click - flash) * 1000;
    await log(`  flash at ${flash.toFixed(4)} s (brightness ${P[k - 1].v.toFixed(0)} before, ${P[k].v.toFixed(0)} in it, ${P.filter(p => p.v > 128).length} pictures long), click at ${click.toFixed(4)} s: distance ${ms(d)}; the browser's own reader hears it at ${player ? player.toFixed(4) + ' s: ' + ms((player - flash) * 1000) : 'not measured'}`); if (Math.abs(d) > LIMIT || (player && Math.abs(player - flash) * 1000 > LIMIT)) bad.push(`flash and click are ${ms(d)} apart at ${t} s`); }
  // Planted errors: this test must see them, or its good result means nothing
  let planted = 0; const must = async (name, want, r) => { planted++; const S = r.map(s => s.offset), ok = S.every((v, i) => v != null && Math.abs(v - want[i]) < 1); await log(`  ${ok ? 'found' : 'MISSED'}: ${name}. Planted ${want.map(x => x.toFixed(1)).join(', ')} ms, measured ${S.map(x => x == null ? '-' : x.toFixed(2)).join(', ')} ms`); if (!ok) bad.push('a planted error was not measured: ' + name); };
  await save('out/probes/click-slow.wav', clicks(D, 1 / 1.0004)); const slow = await sound(M, 'out/probes/click-slow.wav'), middle = s => { const c = B.filter(b => b >= s.t && b <= s.t + s.w); return c.reduce((q, x) => q + x, 0) / c.length; }; /* the best fit lies between the clicks it hears */
  await must('a sound that runs 0.04% slow', slow.map(s => middle(s) * (1 - 1 / 1.0004) * 1000), slow);
  const all = new Uint8Array(await (await fetch('/' + file)).arrayBuffer()), find = (s, a = 0) => { for (let i = a; i < all.length; i++) if (s.every((c, k) => all[i + k] === c)) return i; }, el = [...'elst'].map(c => c.charCodeAt(0)), second = find(el, find(el) + 4), dv = new DataView(all.buffer); dv.setInt32(second + 16, dv.getInt32(second + 16) + 2400); await save('out/probes/flash-early.mp4', new Blob([all])); await must('an edit list that skips 2400 samples too many', [-50, -50, -50], await sound(await open('out/probes/flash-early.mp4'), wav));
  await must('a start second that is 20 ms too high', [20, 20, 20], await sound(M, wav, .02));
  // The same for what has no offset: a film without its audio track, one that falls silent just before the last click, and one with a softer right side in the mix
  const seen = async (name, sign, problems) => { planted++; const ok = problems.length > 0 && problems.every(b => sign.test(b)); await log(`  ${ok ? 'found' : 'MISSED'}: ${name}. The test says: ${problems.join('; ') || 'all well'}`); if (!ok) bad.push('a planted error was not recognised: ' + name); }, quiet = async () => {}, look = async (name, bytes) => { await save(`out/probes/${name}.mp4`, new Blob([bytes])); return (await check({ file: `out/probes/${name}.mp4`, mix: wav, moments }, quiet)).problems; };
  dv.setInt32(second + 16, dv.getInt32(second + 16) - 2400); const mute = all.slice(), trak = [...'trak'].map(c => c.charCodeAt(0)); mute.set([...'free'].map(c => c.charCodeAt(0)), find(trak, find(trak) + 4)); await seen('no audio track', /no sound in this file/, await look('flash-mute', mute));
  const lost = all.slice(), still = M.a.S.reduce((a, b) => (b.size < a.size ? b : a)), none = all.slice(still.at, still.at + still.size); for (const p of M.a.S) if (p.t > last - .6) { lost.fill(0, p.at, p.at + p.size); lost.set(none, p.at); } await seen('silence from just before the last click to the end', /at the last click|softer than the mix/, await look('flash-lost', lost));
  const { channels: [cl, cr] } = readWav(await (await fetch('/' + wav)).arrayBuffer()); await save('out/probes/click-left.wav', writeWav([cl, cr.map(v => v * .7)], 48000)); await seen('a right side that is 3 dB off', /away from the mix|than the mix/, (await check({ file, mix: 'out/probes/click-left.wav', moments }, quiet)).problems); if (planted !== 6) bad.push(`only ${planted} of 6 planted errors were tried`);
  // How the colour bars come back, for the comparison with other decoders
  const c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true }), read = f => { c.drawImage(f, 0, 0, W, H); return BARS.map((_, i) => [...c.getImageData(Math.round((i % 8 + .5) * W / 8), Math.round(H * (i < 8 ? .125 : .375)), 1, 1).data].slice(0, 3)); }, decoder = (await pictures(M, 30, 30, read))[0].v, v = document.createElement('video'); v.muted = true; v.src = '/' + file; await new Promise(r => { v.onloadeddata = r; }); v.currentTime = 30.5 / fps; await new Promise(r => { v.onseeked = r; });
  const player = read(v), off = L => Math.max(...L.flatMap((c, i) => c.map((x, k) => Math.abs(x - BARS[i][k])))); await save('out/probes/bars.json', new Blob([JSON.stringify({ drawn: BARS, decoder, player })])); await log(`  colour bars: largest difference to what was drawn: ${off(player)} of 255 in the player, ${off(decoder)} when a script draws decoded pictures (the browser converts those with rougher numbers)`); if (off(player) > 6) bad.push('the colours come back changed'); return bad;
}
export default async function ({ job, log, save }) {
  const a = job.args || {}; if (a.click) { await save('out/probes/click.wav', clicks(a.click)); return; } if (!a.file && !a.proof) throw new Error('say file=... or proof=...: see the first lines of tests/sync.js');
  const bad = a.file ? (await check(a, log)).problems : await proof(a.proof, { log, save });
  for (const b of bad) await log('FAIL', b); if (bad.length) throw new Error('sound and picture: ' + bad.length + ' problem(s)'); await log('PASS sync');
}
