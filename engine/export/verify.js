// Soma engine: the last check of a finished film, made the way a viewer opens it. The first picture, the last one and places in between must really be shown and be the stored frames
// of the same places. The sound is decoded to its end and compared with the mix. Nothing here takes silence for a yes: what the player did not show, or what could not be read, is
// "not checked", and tools/soma.py then keeps the stored frames. This file is not part of the drawing, so a change here never makes stored frames old.
import { helpers } from './film-export.js';
import { readWav } from '../audio/wav.js';
import { fit, edge, power } from '../audio/fit.js';

// Limits. All of them were measured first, see "The last check of a film" in docs/SPEC.md.
const LATE = 5, QUIET = -70, REST = -3, WHOLE = -10;               // ms the sound may be early or late; dB below which a place counts as silent; dB that may be left of 50 ms of sound when the mix is taken away from them, and of the whole sound: half the volume leaves -6
const limits = qp => { const step = 2 ** ((qp - 4) / 6); return [3 + .08 * step, 6 + .3 * step, 2 + .6 * step]; };      // levels of 0..255 between a field of the shown picture and the stored one: its light, its colour, and its single pixels on average. A coarser --qp may differ more
const read = async (u, a, z) => { const q = await fetch('/' + u, { headers: { Range: `bytes=${a}-${z}` } }); if (q.status !== 206) throw new Error(`${u} cannot be read (${q.status})`); return q.arrayBuffer(); };
const add = (n, x) => n + x, clock = s => s.toFixed(2) + ' s';

/** Hands out stored frames by their number in the finished film: want(i) gives the frame, the one before and the one after it. Each one is checked against its checksum. */
function shelf({ dir, ranges, W, H, total }, crew) {
  const heads = new Map(), open = r => { if (!heads.has(r.name)) heads.set(r.name, (async () => { const u = `${dir}/${r.name}`, n = new DataView(await read(u, 0, 3)).getUint32(0); return { u, at: 4 + n + 32 /* the seal of the header */, ...JSON.parse(new TextDecoder().decode(await read(u, 4, 3 + n))) }; })()); return heads.get(r.name); };
  return async i => {
    const spot = k => { for (const r of ranges) { if (k < r.b - r.a) return { r, k }; k -= r.b - r.a; } }, files = new Map(), out = new Map(); for (const k of [i, i - 1, i + 1]) if (k >= 0 && k < total) { const s = spot(k); files.set(s.r, [...files.get(s.r) || [], [k, s.r.a + s.k]]); }
    await Promise.all([...files].map(async ([r, some]) => { const h = await open(r); some = some.map(([k, f]) => [k, h.frames.indexOf(f)]); if (some.some(x => x[1] < 0)) throw new Error(`${r.name} does not hold the frames in its name`); const from = k => h.at + h.bytes.slice(0, k).reduce(add, 0), a = Math.min(...some.map(x => from(x[1]))), b = await read(h.u, a, Math.max(...some.map(x => from(x[1] + 1))) - 1); await Promise.all(some.map(async ([k, n]) => out.set(k, (await crew.do({ b: new Uint8Array(b.slice(from(n) - a, from(n + 1) - a)), sum: h.sums[n], W, H })).b))); })); return out;
  };
}
/** Both pictures are compared as levels of 0..255 in 16 x 9 fields: the mean light and colour of a field, and how far its pixels are apart on average. The shown one is RGBA, the stored one NV12 in TV range. */
const GX = 16, GY = 9, LIGHT = Float32Array.from({ length: 256 }, (_, y) => Math.min(255, Math.max(0, (y - 16) * 255 / 219))), column = W => Uint8Array.from({ length: W }, (_, x) => x * GX / W), row9 = (y, H) => Math.floor(y * GY / H) * GX;
const mean = (sum, n) => sum.map((v, i) => v / n[i]);
// Windows browsers hand HEVC to the decoder of the system and lose the word BT.709 on the way. They then show sRGB(level ^ 2.2): 10 becomes 3, 21 becomes 13, from 80 on nothing changes (measured with a grey ramp, Edge, 24 Dec 2026; H.264 is shown as it is). BACK undoes that
const SAME = Uint8Array.from({ length: 256 }, (_, v) => v), BACK = SAME.map(v => Math.round(255 * (v <= 10 ? v / 255 / 12.92 : ((v / 255 + .055) / 1.055) ** 2.4) ** (1 / 2.2)));
function ofScreen(d, W, H, T = SAME) {
  const light = new Float32Array(W * H), [l, b, r, n] = Array.from({ length: 4 }, () => new Float64Array(GX * GY)), col = column(W);
  for (let y = 0, i = 0, p = 0; y < H; y++) for (let x = 0, k0 = row9(y, H); x < W; x++, i++, p += 4) { const k = k0 + col[x], R = T[d[p]], B = T[d[p + 2]], v = .2126 * R + .7152 * T[d[p + 1]] + .0722 * B; light[i] = v; l[k] += v; b[k] += (B - v) / 1.8556; r[k] += (R - v) / 1.5748; n[k]++; }
  return { light, fields: [l, b, r].map(q => mean(q, n)) };
}
function ofStore(o, W, H) {
  const [l, b, r, n, m] = Array.from({ length: 5 }, () => new Float64Array(GX * GY)), col = column(W);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0, k0 = row9(y, H); x < W; x++, i++) { const k = k0 + col[x]; l[k] += LIGHT[o[i]]; n[k]++; }
  for (let y = 0, i = W * H; y < H; y += 2) for (let x = 0, k0 = row9(y, H); x < W; x += 2, i += 2) { const k = k0 + col[x]; b[k] += (o[i] - 128) * 255 / 224; r[k] += (o[i + 1] - 128) * 255 / 224; m[k]++; }
  return [mean(l, n), mean(b, m), mean(r, m)];
}
const apart = (light, o, W, H) => { const s = new Float64Array(GX * GY), n = new Float64Array(GX * GY), col = column(W); for (let y = 0, i = 0; y < H; y++) for (let x = 0, k0 = row9(y, H); x < W; x++, i++) { const k = k0 + col[x]; s[k] += Math.abs(light[i] - LIGHT[o[i]]); n[k]++; } return mean(s, n); }, average = a => a.reduce(add, 0) / a.length, worst = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

/** The pictures. patience: ms we wait for the player to say that it shows a picture. It is long, because the computer may be busy with other things. */
async function look({ job, plan, note, wrong, blind, seen, patience }) {
  if (job.codec && !document.createElement('video').canPlayType(`video/mp4; codecs="${job.codec}"`)) { seen.noPlayer = job.codec; blind.push(`this browser has no decoder for ${job.codec}`); return; }      // HEVC from ffmpeg: a browser without it says nothing about the film
  const { W, H, fps, total } = plan, crew = helpers(3), stored = plan.dir ? shelf(plan, crew) : null /* tools/add_sound.py has no stored pictures. Then only the player's word counts, and Python knows that */, v = document.createElement('video'), g = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true }), at = i => `picture ${i} (${clock(i / fps)})`; v.muted = true; v.preload = 'auto';
  try {
    const how = await new Promise(r => { v.onloadeddata = () => r('open'); v.onerror = () => r('the browser cannot play it: ' + v.error?.message); setTimeout(r, 60000, 'late'); v.src = '/' + job.out; });
    if (how === 'late') { blind.push('the player did not open the file within a minute'); return; } if (how !== 'open') { wrong.push(how); return; }
    if (Math.abs(v.duration - total / fps) > .05) wrong.push(`the player says ${v.duration} s, the film is ${total / fps} s`); if (v.videoWidth !== W || v.videoHeight !== H) { wrong.push(`the player says ${v.videoWidth}x${v.videoHeight}, the film is ${W}x${H}`); return; }
    /** Goes to picture i. Only the player's own word that this picture is on the screen counts ("seeked" alone still shows the one from before), and the pixels are taken in that moment. */
    const show = (i, ms = patience) => new Promise(r => {
      let other = null, over = false; const end = x => { over = true; r(x); }, wait = () => v.requestVideoFrameCallback((_, m) => { if (over) return; const t = m?.mediaTime; if (!Number.isFinite(t)) { wait(); return; } /* a picture without a time could be any picture */ if (Math.abs(t - i / fps) > .5 / fps) { other = t; wait(); return; } g.drawImage(v, 0, 0, W, H); end({ pixels: g.getImageData(0, 0, W, H).data }); });
      wait(); setTimeout(() => over || end({ other }), ms); v.currentTime = (i + .5) / fps; });
    // The first picture comes last: it is on the screen already when the file opens, and the player only speaks up when the picture changes.
    const n = Math.min(22, Math.max(5, Math.ceil(total / fps / 10))), between = Array.from({ length: n }, (_, k) => Math.floor((k + .37) / n * total)), places = [...new Set([...between.filter(i => i && i < total - 1), total - 1, 0])], rows = seen.pictures, most = limits(job.qp || 24), ahead = []; let missed = 0;
    for (const [n, i] of places.entries()) {
      for (let k = n; stored && k < Math.min(places.length, n + 3); k++) if (!ahead[k]) { ahead[k] = stored(places[k]); ahead[k].catch(() => {}); }      // the disk works while the player looks
      let s = await show(i); if (!s.pixels && s.other === null && total > 1) { await show((i + Math.ceil(total / 2)) % total, patience / 4); s = await show(i); } const row = { picture: i, ok: false }; rows.push(row); await note({ playback: seen });      // the note also tells Python that we are still alive
      if (!s.pixels) { if (s.other === null) blind.push(`the player never showed ${at(i)}`); else wrong.push(`the player was asked for ${at(i)} and shows the one of ${clock(s.other)}`); if (++missed === 2) { blind.push('the other places were not tried'); return; } continue; }
      if (!stored) { const l = ofScreen(s.pixels, W, H).fields[0]; Object.assign(row, { ok: true, light: +average(l).toFixed(1) }); continue; }
      let own; try { own = await ahead[n]; ahead[n] = true; } catch (e) { blind.push(`${at(i)} has nothing to be compared with: ${e.message}`); continue; }
      const b = ofStore(own.get(i), W, H), far = x => worst(x.fields[0], b[0]); let a = ofScreen(s.pixels, W, H); if (job.codec) { const c = ofScreen(s.pixels, W, H, BACK); if (far(c) < far(a)) { a = c; seen.curve = 'this browser shows HEVC too dark in the shadows (level 21 as 13). The film is right, and the comparison took it into account'; } }
      const off = apart(a.light, own.get(i), W, H), light = worst(a.fields[0], b[0]), colour = Math.max(worst(a.fields[1], b[1]), worst(a.fields[2], b[2])), pixels = Math.max(...off), side = [i - 1, i + 1].map(k => own.has(k) ? +average(apart(a.light, own.get(k), W, H)).toFixed(2) : null);
      Object.assign(row, { ok: light <= most[0] && colour <= most[1] && pixels <= most[2], light: +average(b[0]).toFixed(1), off: +average(off).toFixed(2), field: +light.toFixed(2), colour: +colour.toFixed(2), pixels: +pixels.toFixed(2), neighbours: side });
      if (!row.ok) wrong.push(`${at(i)} is not the stored one: a part of it differs by ${light.toFixed(0)} of 255 levels in light and ${colour.toFixed(0)} in colour, and its single pixels by ${pixels.toFixed(0)}`);
    }
    // One picture too early or too late hardly shows in one place, but it does in most of them
    for (const [k, word] of [[0, 'before'], [1, 'after']]) { const R = rows.filter(r => r.off > .3 && r.neighbours[k] !== null); if (R.length > 2 && R.filter(r => r.neighbours[k] < .9 * r.off).length > R.length / 2) wrong.push(`the pictures are shifted: most of them look like the stored one ${word} their own`); }
  } finally { crew.end(); v.onerror = null; v.removeAttribute('src'); v.load(); }
}
/** The sound: every packet, from the places that tools/soma.py read in the index of the finished file, decoded and laid beside the mix. */
async function listen({ job, S, cuts, fade, plan, wrong, blind, seen }) {
  if (!S) { wrong.push('the file has no sound'); return; }
  const { rate, channels: C } = S, STEP = 1024, n = Math.round(plan.total / plan.fps * rate), all = Array.from({ length: C }, () => new Float32Array(S.sizes.length * STEP)), bytes = Uint8Array.from(atob(S.data), c => c.charCodeAt(0)), row = seen.sound = { ok: false, seconds: 0 }; let err = null, got = 0, at = 0;
  const dec = new AudioDecoder({ error: e => { err = e; }, output: f => { const a = Math.round(f.timestamp * rate / 1e6), m = Math.min(f.numberOfFrames, all[0].length - a), x = new Float32Array(f.numberOfFrames); if (m > 0) for (let c = 0; c < C; c++) { f.copyTo(x, { planeIndex: Math.min(c, f.numberOfChannels - 1), format: 'f32-planar' }); all[c].set(x.subarray(0, m), a); } got += f.numberOfFrames; f.close(); } });
  dec.configure({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: C, description: Uint8Array.from(S.asc.match(/../g), x => parseInt(x, 16)) });
  for (const [i, size] of S.sizes.entries()) { if (err) break; dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(i * STEP / rate * 1e6), data: bytes.subarray(at, at += size) })); if (i % 500 === 499) while (dec.decodeQueueSize > 100 && !err) await new Promise(r => setTimeout(r, 2)); }
  if (!err) await dec.flush().catch(e => { err ||= e; }); if (err) { wrong.push('the sound cannot be decoded: ' + err.message); return; } dec.close(); if (!got) { blind.push('no sound came out of the decoder'); return; }
  row.seconds = +(Math.min(n, got - S.skip) / rate).toFixed(3); if (got - S.skip < n - rate * .002) { wrong.push(`the sound ends after ${clock((got - S.skip) / rate)}, the film lasts ${clock(n / rate)}`); return; }
  // The mix, cut like the film, with the same soft edges (fade: seconds). Written out here again and not taken from the encoder, so that a mistake there cannot hide itself
  const q = await fetch('/' + job.audio); if (!q.ok) { blind.push(`${job.audio} cannot be read, so the sound has nothing to be compared with`); return; } const mix = readWav(await q.arrayBuffer()); if (mix.rate !== rate) { wrong.push(`the mix has ${mix.rate} samples a second, the film ${rate}`); return; }
  const soft = Math.round(fade * rate), want = Array.from({ length: C }, (_, c) => { const o = new Float32Array(n), x = mix.channels[Math.min(c, mix.channels.length - 1)]; let p = 0; for (const [from, len] of cuts) { const a = Math.round(from * rate), m = Math.min(Math.round(len * rate), n - p); o.set(x.subarray(a, a + m), p); for (let i = 0; i < soft; i++) { const g = Math.sin(Math.PI / 2 * (i + .5) / soft) ** 2; o[p + i] *= g; o[p + m - 1 - i] *= g; } p += m; } return o; }), have = all.map(x => x.subarray(S.skip, S.skip + n)), both = X => X.length < 2 ? X[0] : X[0].map((v, i) => (v + X[1][i]) / 2), W = both(want), H = both(have);
  /** Is it the mix, everywhere and in both channels? We look at 50 ms at a time, because the shortest words last 60. What is left when the mix is taken away must be quieter than the mix, there or 25 ms
   *  beside it: AAC smears a sudden sound a little. The first packet is left out, a film that begins in the middle of a sound is always soft there. Returns [stretches that are not the mix, dB left at most, silent seconds, dB left of the whole sound, in the worse channel]. */
  const beside = shift => {
    const w = Math.min(n, Math.round(rate * .05)), hop = Math.ceil(w / 2), db = v => 10 * Math.log10(v / w + 1e-12), bad = []; let left = -99, silent = 0, whole = -99;
    for (let c = 0; c < C; c++) {
      const rows = []; for (let a = Math.min(STEP, n - w), last = false; !last; a += hop) { last = a >= n - w; if (last) a = n - w; let e = 0, p = 0, h = 0; for (let i = a; i < a + w; i++) { const y = have[c][i + shift] || 0, x = want[c][i]; e += (y - x) ** 2; p += x * x; h += y * y; } rows.push({ c, a, z: a + w, e: db(e), p: db(p), none: db(h) < QUIET }); }
      for (const [k, r] of rows.entries()) { const near = Math.max(r.p, rows[k - 1]?.p ?? -99, rows[k + 1]?.p ?? -99); if (r.p < QUIET) silent += hop / rate / C; if (near >= QUIET) left = Math.max(left, r.e - near); if (r.e > Math.max(QUIET, near + REST)) bad.push(r); }
      const sum = k => 10 * Math.log10(rows.reduce((s, r) => s + 10 ** (r[k] / 10), 0) / rows.length + 1e-12); if (sum('p') > QUIET) whole = Math.max(whole, sum('e') - sum('p'));
    }
    const places = []; for (const r of bad.sort((x, y) => x.a - y.a)) { let l = places[places.length - 1]; if (!l || r.a > l.z) places.push(l = { a: r.a, z: 0, none: 0, in: new Set() }); l.z = Math.max(l.z, r.z); l.none += r.none ? 1 : -1; l.in.add(r.c); }
    return [places.map(l => `from ${(l.a / rate).toFixed(2)} to ${clock(l.z / rate)}${l.in.size < C ? ` in the ${l.in.has(0) ? 'left' : 'right'} channel` : ''} ${l.none > 0 ? 'is silent, the mix is not' : 'is not the one of the mix'}`), +left.toFixed(1), +silent.toFixed(2), +whole.toFixed(1)];
  };
  /** How late, in ms? Measured in the loudest second at the start, in the middle and at the end, because silence has no time. */
  const w = Math.min(rate, n), lateness = reach => [0, 1, 2].flatMap(k => { let best = 1e-10, t = -1; for (let a = Math.floor(k * n / 3), z = Math.max(a, Math.min(n - w, Math.floor((k + 1) * n / 3))); a <= z && a + w <= n; a += Math.round(rate / 5)) { const p = power(edge(W.subarray(a, a + w))); if (p > best) { best = p; t = a; } } if (t < 0) return [];
    const y = Float32Array.from({ length: w + 2 * reach }, (_, i) => H[t - reach + i] || 0), f = fit(W.subarray(t, t + w), y); return [{ at: +(t / rate).toFixed(2), ms: +((f.at - reach) / rate * 1000).toFixed(2), alike: +f.like.toFixed(3) }]; });
  let [bad, left, silent, whole] = beside(0), late = lateness(Math.round(rate * .0024));      // in step already: only the last fraction is measured, because a steady tone fits again one period later
  if (bad.length) { late = lateness(Math.round(rate / 2)).filter(l => l.alike > .5); const off = late.filter(l => Math.abs(l.ms) > LATE); if (off.length) wrong.push('the sound comes ' + [...new Map(off.map(l => [l.at, `${Math.abs(l.ms).toFixed(1)} ms too ${l.ms > 0 ? 'late' : 'early'} at ${clock(l.at)}`])).values()].join(', ')); if (!off.length && late.length) [bad, left, silent, whole] = beside(Math.round(late[late.length >> 1].ms / 1000 * rate)); if (!off.length && bad.length) wrong.push(`the sound ${bad[0]}${bad.length > 1 ? ` (and in ${bad.length - 1} more places)` : ''}`); }
  if (!bad.length && whole > WHOLE) wrong.push(`the sound does not have the level of the mix: over the whole length, what is left when the mix is taken away is only ${(-whole).toFixed(1)} dB softer than the mix`);
  Object.assign(row, { ok: !bad.length && whole <= WHOLE, late, rest: left, whole, quietSeconds: silent });
}
/** Looks and listens. Returns, and tells Python, { result, wrong, blind, pictures, sound }. result is 'passed' only if all of it was seen, heard and right; 'not checked' if something could not be seen or heard. */
export async function verifyFilm({ job, log, note, next, patience = 20000 }) {
  const t0 = performance.now(), { ranges, cuts, fade = 0, sound: S } = await next(), [W, H] = job.size.split('x').map(Number), total = ranges.reduce((s, r) => s + r.b - r.a, 0), wrong = [], blind = [], seen = { result: 'not finished', seconds: 0, wrong, blind, pictures: [], sound: null, compared: !!job.dir }, all = { job, plan: { dir: job.dir, ranges, W, H, fps: job.fps, total }, S, cuts, fade, note, wrong, blind, seen, patience };
  for (const part of job.audio ? [look, listen] : [look]) try { await part(all); } catch (e) { blind.push(`the check broke off: ${e?.message || e}`); }      // an accident of ours says nothing about the film
  seen.result = wrong.length ? 'wrong' : blind.length ? 'not checked' : 'passed'; seen.seconds = +((performance.now() - t0) / 1000).toFixed(1); await note({ playback: seen }); const P = seen.pictures.filter(p => p.ok), s = seen.sound;
  await log(`${{ passed: 'plays in this browser', wrong: 'WRONG', 'not checked': 'NOT CHECKED' }[seen.result]}: ${P.length} pictures were shown and ${seen.compared ? 'compared with the stored ones' : 'have the right time and size'}${P.length ? `, from ${clock(Math.min(...P.map(p => p.picture)) / job.fps)} to ${clock(Math.max(...P.map(p => p.picture)) / job.fps)}, light ${P.map(p => p.light.toFixed(0)).join(' ')}` : ''}. ` + (s?.ok ? `Sound: ${s.seconds} s decoded, ${s.late.length ? `${Math.max(...s.late.map(l => Math.abs(l.ms))).toFixed(2)} ms from the mix at most, ` : 'silent like the mix, '}` : job.audio ? 'The sound was not confirmed, ' : 'No sound asked for, ') + `${seen.seconds} s`); return seen;
}
