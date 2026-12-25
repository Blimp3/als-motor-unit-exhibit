// Can the last check of a film (engine/export/verify.js) be fooled? Plays its faults one by one on a small finished film. Started by tests/check_test.py, which makes the film and the list of cases.
//   { name, want: 'passed' | 'wrong' | 'not checked', words, job, ranges, cuts, sound, play }      play = what is done to the player or the decoder in this case
import { verifyFilm } from '../engine/export/verify.js';
import { layout } from '../engine/export/mp4.js';
import { check, open } from './sync.js';

const P = HTMLVideoElement.prototype, G = OffscreenCanvasRenderingContext2D.prototype, real = { call: P.requestVideoFrameCallback, draw: G.drawImage, audio: AudioDecoder };
const plays = {
  mute() { P.requestVideoFrameCallback = () => 0; },                                                            // the player never says that it shows something
  black() { G.drawImage = () => {}; },                                                                          // it does say so, but the picture is black
  muteAndBlack() { plays.mute(); plays.black(); },                                                              // both: the case of the review
  other() { P.requestVideoFrameCallback = function (f) { return real.call.call(this, (a, m) => f(a, { ...m, mediaTime: m.mediaTime + 2 / 60 })); }; },      // it shows a picture from another time
  stuck() { let n = 0; P.requestVideoFrameCallback = function (f) { return n++ < 3 ? real.call.call(this, f) : 0; }; },      // it works for three pictures and then says nothing more
  noTime() { P.requestVideoFrameCallback = function (f) { return real.call.call(this, a => f(a, {})); }; },      // it speaks up, but does not say which picture it shows
  flat() { G.drawImage = function (v, x, y, W, H) { real.draw.call(this, v, x, y, W, H); const p = this.getImageData(0, 0, W, H), d = p.data, sum = new Float64Array(16 * 9 * 4), n = new Float64Array(16 * 9), k = i => Math.floor(Math.floor(i / 4 / W) * 9 / H) * 16 + Math.floor(i / 4 % W * 16 / W); for (let i = 0; i < d.length; i++) sum[k(i) * 4 + i % 4] += d[i]; for (let i = 0; i < d.length; i += 4) n[k(i)]++; for (let i = 0; i < d.length; i++) d[i] = Math.round(sum[k(i) * 4 + i % 4] / n[k(i)]); this.putImageData(p, 0, 0); }; },      // the mean light and colour of every part are right, but nothing else is left
  deaf() { globalThis.AudioDecoder = class extends real.audio { constructor(o) { super({ error: o.error, output: f => f.close() }); } }; },
};
const normal = () => { P.requestVideoFrameCallback = real.call; G.drawImage = real.draw; globalThis.AudioDecoder = real.audio; };
/** Packets of real silence, to put in the place of the film's own. */
async function silence(rate, n) {
  const out = [], e = new AudioEncoder({ error() {}, output: c => { const d = new Uint8Array(c.byteLength); c.copyTo(d); out.push(d); } }); e.configure({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: 192000 }); e.encode(new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: n * 1024, numberOfChannels: 2, timestamp: 0, data: new Float32Array(n * 2048) })); await e.flush(); return out;
}
const pack = S => { let at = 0; const b = Uint8Array.from(atob(S.data), c => c.charCodeAt(0)); return S.sizes.map(n => b.subarray(at, at += n)); }, unpack = (S, L) => ({ ...S, sizes: L.map(x => x.length), data: btoa(L.map(x => Array.from(x, c => String.fromCharCode(c)).join('')).join('')) });
const sounds = {
  silent: async S => unpack(S, (await silence(S.rate, S.sizes.length)).slice(0, S.sizes.length)),
  silentAtTheEnd: async S => { const L = pack(S), q = await silence(S.rate, L.length), k = L.length - Math.round(.5 * S.rate / 1024); return unpack(S, L.map((x, i) => i < k ? x : q[i])); },
  word: async S => { const L = pack(S), q = await silence(S.rate, 30), k = Math.round(1.2 * S.rate / 1024); return unpack(S, L.map((x, i) => i >= k && i < k + 15 ? q[i - k + 5] : x)); },      // 0.3 s in the middle
  shortWord: async S => { const L = pack(S), q = await silence(S.rate, 30), k = Math.round(1.2 * S.rate / 1024); return unpack(S, L.map((x, i) => i >= k && i < k + 5 ? q[i - k + 5] : x)); },      // about 0.08 s
  short: async S => unpack(S, pack(S).slice(0, -20)),
  wrongSizes: async S => { const L = pack(S).map(x => x.length), i = L.findIndex((n, i) => i > 20 && Math.abs(n - L[i + 1]) > 9); [L[i], L[i + 1]] = [L[i + 1], L[i]]; return { ...S, sizes: L }; },
};
export default async function ({ job, log, save }) {
  const a = job.args, bad = [];
  if (a.big) {      // the index of a film of more than 4 GB, from our own writer. Only the index: tests/check_test.py puts it in front of a file with nearly nothing in it
    const samples = Array.from({ length: 600 }, (_, i) => ({ size: 8e6 + i, key: i % 120 ? 0 : 1 })), sound = Array.from({ length: 470 }, (_, i) => ({ size: 400 + i })), avcC = Uint8Array.from(a.avcC.match(/../g), x => parseInt(x, 16)), { head, order } = layout({ video: { width: 320, height: 180, fps: 60, avcC, color: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }, samples }, audio: { rate: 48000, channels: 2, asc: new Uint8Array([0x11, 0x90]), samples: sound, priming: 1024, length: 10 } });
    let at = head.length; const places = order.map(([k, i]) => { const s = (k === 'v' ? samples : sound)[i], p = at; at += s.size; return [k, p, s.size, s.key ?? 0]; }); await save(a.big + '.head', new Blob([head])); await save(a.big + '.json', new Blob([JSON.stringify({ size: at, places })])); return;
  }
  if (a.sync) {      // and tests/sync.js: a player that does not say which picture it shows, and a file whose sound was moved in time
    plays.noTime(); const { problems: p } = await check({ file: a.sync }, log); normal(); if (p.filter(x => x.includes('never showed')).length !== 3) throw new Error('tests/sync.js was fooled by a player without times: ' + (p.join('; ') || 'no problems'));
    const why = await open(a.moved).then(() => 'nothing', e => e.message); if (!why.includes('ctts')) throw new Error(`tests/sync.js was fooled by a sound that was moved in time. It says ${why}`); return;
  }
  for (const c of await (await fetch('/' + a.cases)).json()) {
    const said = [], S = c.change ? await sounds[c.change](c.sound) : c.sound; normal(); plays[c.play]?.(); const r = await verifyFilm({ job: c.job, log: async x => { said.push(x); }, note: async () => {}, next: async () => ({ ranges: c.ranges, cuts: c.cuts, sound: S }), patience: { mute: 400, muteAndBlack: 400, noTime: 400, stuck: 1500, other: 3000 }[c.play] || 20000 }); normal();
    const all = [...r.wrong, ...r.blind].join('; '), ok = r.result === c.want && (!c.words || all.includes(c.words)); await log(`${ok ? 'PASS' : 'FAIL'} ${c.name}: ${r.result}${all ? ', "' + all.slice(0, 220) + '"' : ''} (${r.seconds} s)`); if (!ok) bad.push(c.name);
  }
  if (bad.length) throw new Error('the check was fooled: ' + bad.join(', '));
}
