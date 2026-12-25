// Renders the whole soundtrack:  python tools/soma.py script film/audio/render-audio.js        (see README.md in this folder)
// Options (--args): {"only":["mix"]} mixes again with the music.wav and sfx.wav already on disk; "only" may list music, sfx, mix.
//                   {"effects":"code"} and {"music":"code"} use the sounds and the score that this project synthesizes itself instead of the recorded ones. Only these words do that: when a recorded sound is missing, the command stops.
//                   {"voice":"path.wav"} uses another narration, {"voice":"none"} mixes without one. {"report":[90,110]} also draws a close-up of those seconds. {"out":"out/audio/try"} saves everything there instead.
// Writes film/audio/ music.wav, sfx.wav (stems before they make room for the voice), mix.wav, levels.json, a note in made.json what each was made from, and the picture out/audio/report.png.
// It looks for every source first and saves last, so a run that stops leaves the good sound as it was. A layer that no longer fits its sources is not mixed again: the command says which one to make.
// Check the result:  python tools/soma.py script tests/audio.js
import { SHOTS, LINES, CUE as C, DURATION, shot } from '../timing.js';
import { hash1, smooth } from '../../engine/math.js';
import { SR, stereo, db, biquad, filter, mixInto, reverbFx, dcBlock, shape, limit } from '../../engine/audio/dsp.js';
import { SFX, DESK, make } from '../../engine/audio/sfx.js';
import { loadBank, take, level, LEVEL, attackOf, anchorOf } from '../../engine/audio/bank.js';
import { loadMusic, loadTuning, loadFront } from '../../engine/audio/music.js';
import { ROOM } from '../../engine/audio/mix.js';
import { idOf, idAt, idsAt, readMade, check, inWords, writeMade } from '../../engine/audio/made.js';
import { voiceFrom } from './render-voice.js';
const BANK = 'film/audio/eleven/sfx/bank.json', SCORE = 'film/audio/eleven/music.json';
const S = id => shot(id).start, times = (a, b, n, ease = u => u) => Array.from({ length: n }, (_, i) => a + (b - a) * ease(n > 1 ? i / (n - 1) : 0));

/** Tone of recorded effects. After it the effect is brought back to its loudness, so a cut in one place lifts the rest. */
export const TONE = {
  whoosh: [['highpass', 40, .7], ['lowshelf', 160, .7, -9]],  // nearly all rumble as recorded: less of it, more air
  step: [['lowshelf', 150, .7, -6]],                          // a thud at 60 to 120 Hz that small speakers would not play
  pulse: [['highshelf', 5200, .7, -5]],                       // mostly above 5 kHz, where the voice has its consonants
};
/** Takes to pass over when a hit is longer than `over` seconds: they repeat themselves when stretched that far. */
export const WHEN_LONG = { pulse: { over: 1.9, not: ['pulse-7.mp3'] } };

/** Effects for shots that do not declare their own `hits` yet. Same format as a shot file. */
export const FALLBACK = {
  body: [{ t: 0.7, s: 'heartbeat', g: .35 }, { t: 1.7, s: 'heartbeat', g: .3 }, { t: C.title - 0.1, s: 'title', g: .4 }, { t: C.handStarts, s: 'contract', g: .4, dur: 2.1, pan: .2 }, { t: C.skinClears - 0.2, s: 'grow', g: .35, dur: 2.4 }],
  path: [{ t: S('path') - 0.2, s: 'whoosh', g: .3 }, { t: C.cortexFires, s: 'pulse', g: .6, pan: -.1 }, ...times(C.cortexFires + 0.5, C.signalReachesCord - 0.2, 11).map((t, i) => ({ t, s: 'node', g: .22, pan: -.2 + .03 * i })), { t: C.signalReachesCord, s: 'synapse', g: .5 }, { t: C.lowerFires, s: 'pulse', g: .65, pan: .1 },
    ...times(C.lowerFires + 0.4, C.signalReachesHand - 0.15, 9).map((t, i) => ({ t, s: 'node', g: .25, pan: .1 + .05 * i })), { t: C.signalReachesHand, s: 'synapse', g: .4, pan: .4 }, { t: C.signalReachesHand + 1.3, s: 'contract', g: .45, dur: 1.1, pan: .4 }],
  cord: [{ t: S('cord') - 0.1, s: 'whoosh', g: .6, dur: 1.9 }, { t: C.hornGlows - 0.1, s: 'grow', g: .45, dur: 2.6 }],
  neuron: [{ t: S('neuron') - 0.1, s: 'whoosh', g: .6, dur: 1.9 }, ...times(C.synapsesStart, C.neuronFires - 0.15, 26, u => 1 - Math.pow(1 - u, 1.7)).map((t, i) => ({ t, s: 'synapse', g: .16 + .012 * i, pan: 1.4 * hash1(i) - .7 })), { t: C.neuronFires - 1.1, s: 'swell', g: .4, dur: 1.1 }, { t: C.neuronFires, s: 'impact', g: .5 }, { t: C.neuronFires, s: 'pulse', g: .7 }, { t: C.pulseLeaves, s: 'pulse', g: .6, pan: .2 }],
  axon: [{ t: S('axon') - 0.1, s: 'whoosh', g: .55 }, ...[C.axonPulse, C.axonPulse2].flatMap(a => [{ t: a, s: 'pulse', g: .5, pan: -.5 }, ...times(a + 0.24, a + 2.1, 8).map((t, i) => ({ t, s: 'node', g: .5 - .03 * i, pan: -.6 + .17 * i, pitch: 1 + .02 * i }))]), { t: C.cutaway - 0.2, s: 'whoosh', g: .25, dur: 1.2, pitch: 1.4 }, ...times(C.cutaway + 0.9, S('junction') - 0.4, 22).map((t, i) => ({ t, s: 'step', g: .5, pan: i & 1 ? .22 : -.22 }))],
  junction: [{ t: S('junction') - 0.1, s: 'whoosh', g: .55 }, { t: C.pulseArrives, s: 'pulse', g: .55 }, ...times(C.vesiclesFuse, C.vesiclesFuse + 1.7, 9, u => u * u).map((t, i) => ({ t, s: 'fuse', g: .6 - .03 * i, pan: 1.2 * hash1(i + 3) - .6 })), ...times(C.receptorsOpen, C.receptorsOpen + 1.3, 7).map((t, i) => ({ t, s: 'bind', g: .42, pan: 1.2 * hash1(i + 9) - .6 })), { t: C.muscleFires, s: 'pulse', g: .5, pitch: .7 }, { t: C.muscleFires + 0.1, s: 'contract', g: .6, dur: 1.7 }],
  unit: [{ t: C.unitFires, s: 'pulse', g: .6 }, ...times(C.unitFires + 0.15, C.unitContracts, 7).map((t, i) => ({ t, s: 'node', g: .35, pan: -.6 + .2 * i })), { t: C.unitContracts, s: 'contract', g: .75, dur: 2.2 }],
  hand: [{ t: C.handCloses - 1.1, s: 'contract', g: .6, dur: 1.4 }, { t: C.handCloses, s: 'impact', g: .5 }, { t: C.handCloses + 0.1, s: 'sparkle', g: .4 }],
  stress: [{ t: C.turn - 0.1, s: 'drop', g: .5 }, { t: C.tdpLeaves, s: 'fade', g: .4, dur: 2.6 }, ...[0, .7, 1.5, 2.6].map((d, i) => ({ t: C.clumps + d, s: 'clump', g: .7 - .08 * i, pan: .5 * hash1(i) - .25, pitch: 1 - .05 * i })), { t: C.mitoFail, s: 'fade', g: .4, dur: 2, pitch: .8 }, { t: C.gliaReact, s: 'grow', g: .2, dur: 2, pitch: .7 }],
  transport: [{ t: S('transport') - 0.1, s: 'whoosh', g: .4, pitch: .8 }, ...times(S('transport') + 0.9, C.stall - 0.3, 6, u => Math.sqrt(u) * .4 + u * .6).map((t, i) => ({ t, s: 'step', g: .5 - .04 * i, pan: i & 1 ? .2 : -.2, pitch: 1 - .03 * i })), { t: C.stall - 0.2, s: 'stall', g: .7, dur: 2.2 }, { t: C.starve, s: 'fade', g: .35, dur: 3, pitch: .75 }],
  withdraw: [{ t: C.letGo, s: 'release', g: .75, dur: 1.4 }, { t: C.unanswered, s: 'pulse', g: .3 }],
  rescue: [{ t: C.sproutStarts, s: 'grow', g: .55, dur: 4.2 }, { t: C.reconnect, s: 'bind', g: .55 }, { t: C.reconnect + 0.22, s: 'bind', g: .4, pan: .4 }, { t: C.rescueContracts, s: 'contract', g: .75, dur: 2, pitch: .9 }],
  loss: [{ t: C.lossBegins, s: 'fade', g: .4, dur: 3 }, { t: C.twitch, s: 'twitch', g: .55 }, { t: C.twitch + 1.2, s: 'twitch', g: .3, pan: .25, pitch: .9 }],
  return: [{ t: C.wayIn, s: 'sparkle', g: .35 }, { t: C.endCard - 2.4, s: 'swell', g: .45, dur: 2.4 }, { t: C.endCard, s: 'title', g: .4 }],
};

/** What is wrong with a hit, in words, or null. Nothing may be passed over quietly: that sound would simply be missing from the film. */
export function wrongHit(h) {
  if (typeof h.s !== 'string' || !Object.hasOwn(SFX, h.s)) return `there is no effect "${h.s}". The effects are: ${Object.keys(SFX).join(', ')}`; if (!Number.isFinite(h.t)) return `its time t is ${h.t}, not a number`; if (h.t <= -1 || h.t >= DURATION) return `its time ${h.t} s lies outside the film`;
  const n = ['g', 'dur', 'pan', 'pitch'].find(k => h[k] !== undefined && !Number.isFinite(h[k])); return n ? `its ${n} is ${h[n]}, not a number` : ['dur', 'pitch'].some(k => h[k] <= 0) ? 'its dur and pitch must be above 0' : null;
}
/** A hit by its name, the same in every message: shot, sound, time. */
export const nameOf = h => `${h.shot}: ${h.s} at ${Number.isFinite(h.t) ? +h.t.toFixed(3) : h.t} s`;
/** Stops when a hit is wrong or written down twice. */
export function proveHits(hits) {
  const bad = hits.flatMap(h => { const w = wrongHit(h); return w ? [`${nameOf(h)}: ${w}`] : []; }), seen = new Set(); for (const h of hits) { const k = JSON.stringify([h.s, h.t, h.g ?? .6, h.dur, h.pan || 0, h.pitch]); if (seen.has(k)) bad.push(`${nameOf(h)}: is there twice`); seen.add(k); }
  if (bad.length) throw new Error(`${bad.length === 1 ? 'an effect in film/shots/ is' : bad.length + ' effects in film/shots/ are'} wrong, so no sound was made:\n${bad.join('\n')}`); return hits;
}
/** All hits of the film: from the shot files where they exist, from FALLBACK otherwise. */
export async function gatherHits(load, log = () => {}) {
  const all = [], from = { shots: [], fallback: [] };
  for (const s of SHOTS) {
    // A shot that is not made yet plays the stand-in effects below. A shot that is there but does not load (it, or a file it uses, is being saved right now) gets three more tries, then stops the work: stand-ins must never slip in unnoticed.
    const file = `film/shots/${s.id}.js`, there = (await fetch('/' + file, { cache: 'no-store' })).ok; let h = null, why = null; for (let n = 0; there && n < 4; n++) { if (n) await new Promise(r => setTimeout(r, 2500)); try { h = (n ? await import(`/${file}?try=${Date.now()}`) : await load(file)).hits; why = Array.isArray(h) ? null : 'it has no list called "hits" (an empty list means: no effects)'; break; } catch (e) { why = e.message; } }
    if (why) throw new Error(`${file} cannot be used, so its effects are unknown: ${why}. Try again when it is repaired.`);
    from[h ? 'shots' : 'fallback'].push(s.id + (h ? ` (${h.length})` : '')); all.push(...(h || FALLBACK[s.id] || []).map(x => ({ ...x, shot: s.id })));
  }
  await log(`effects: ${all.length} hits. From shot files: ${from.shots.join(', ') || 'none'}. Fallback: ${from.fallback.join(', ') || 'none'}`); return proveHits(all).sort((a, b) => a.t - b.t);
}
/** Every hit with its sound and its place: [{ hit, buffer, at, g, wet, sync, want, rule, near, file }].
 *  at: where the buffer starts. sync: seconds from there to the moment that carries the sync. want: where that moment belongs in the film. hits: these instead of the film's. */
export async function placeHits({ load, log = () => {}, effects, music, hits = null }) {
  hits = hits ? proveHits(hits) : await gatherHits(load, log); const bank = effects === 'code' ? null : await loadBank('/' + BANK), recorded = effects !== 'code'; if (recorded && !bank) throw new Error(lost(BANK, 'effects')); if (bank?.missing.length) throw new Error(`the sound bank is not complete: ${bank.missing.join(', ')}. Put the files back${CODE('effects')}`);
  const tuning = music === 'code' ? null : await loadTuning('/' + SCORE); if (music !== 'code' && !tuning) throw new Error(`${SCORE} is not there or has no "tune", so nobody knows which notes fit the music. Put it back${CODE('music')}`); const chords = tuning || (await load('film/audio/score.js')).tuneTo, heard = {}, last = {}, out = [];
  for (const h of hits) {
    const e = bank?.effects[h.s], n = e ? e.takes.length : 7, r = k => hash1(h.t * 13.37 + k * 5.71 + h.s.length), tune = m => chords(h.t, m), [lv, wet] = DESK[h.s];
    if (recorded && !e) throw new Error(`the sound bank has no "${h.s}", but ${nameOf(h)}`);
    // Which take: never the one just heard, with four or more not the one before that either. Chosen by the time of the hit, so moving one hit leaves the others mostly alone.
    const skip = WHEN_LONG[h.s], far = skip && h.dur > skip.over, back = (heard[h.s] ||= []).slice(n > 3 ? -2 : -1); let pool = [...Array(n).keys()].filter(i => !(n > 1 && back.includes(i))); if (far && e) { const p = pool.filter(i => !skip.not.includes(e.takes[i].file)); if (p.length) pool = p; }
    const i = pool[Math.floor(r(1) * pool.length)], seed = 1 + i + n * Math.floor(r(2) * 40); heard[h.s].push(i); // beyond n the take is the same, but pitch and sides vary a little
    // Crowds: hits of the same sound closer than 90 ms are eased back so they do not pile up.
    const near = h.t - (last[h.s] ?? -9), crowd = near < 0.09 ? 0.55 + 0.45 * Math.max(0, near) / 0.09 : 1; last[h.s] = h.t;
    const c = recorded ? take(h.s, { dur: h.dur, pitch: h.pitch, seed, tune }) : { buffer: make(h.s, { dur: h.dur, pitch: h.pitch, seed: 1 + i, tune }), offset: 0, anchor: 0, gain: 1, source: 'synth' }, p = { hit: h, buffer: c.buffer, g: Math.min(1, Math.max(0, h.g ?? .6)) * db(lv) * c.gain * crowd, wet, file: c.file || null };
    if (c.source === 'bank') { // tone, then the sync moment is measured on the sound as it will be played, and the hit is placed by that
      if (TONE[h.s]) { filter(p.buffer, TONE[h.s].map(q => biquad(...q))); const k = db(LEVEL - level(p.buffer)); for (const x of p.buffer) for (let j = 0; j < x.length; j++) x[j] *= k; }
      p.rule = e.rule; p.near = e.takes.find(t => t.file === c.file).near; p.sync = e.rule === 'attack' ? attackOf(p.buffer, 0, e.fit === 'pair' ? c.anchor + .12 : null, p.near) : anchorOf(p.buffer, e.rule); p.want = h.t + c.offset + c.anchor; p.at = p.want - p.sync;
    } else { p.rule = 'code'; p.sync = c.anchor; p.want = h.t + c.offset + c.anchor; p.at = h.t + c.offset; }
    out.push(p);
  }
  return out;
}
/** The placed sounds in one small shared room, before the last fade and the limiter. */
export function layHits(P, duration = DURATION) { const dry = stereo(duration), send = stereo(duration); for (const p of P) { const pan = p.hit.pan || 0; mixInto(dry, p.buffer, p.at, p.g, pan); mixInto(send, p.buffer, p.at, p.g * p.wet, pan * .6); } mixInto(dry, reverbFx(send, ROOM), 0, 1.3); return dcBlock(dry); }
/** What layHits() returns, finished in place: the last fade and the limiter. Returns { stem, minGain }. */
export function finishHits(dry, duration = DURATION) { shape(dry, t => 1 - smooth(duration - 1.2, duration - 0.05, t)); return { stem: dry, minGain: limit(dry, { ceiling: -1 }).minGain }; }
/** The effects stem: every hit at its place, in one small shared room. note: gets the list of hits that was used (tests/audio.js compares it with the shot files). */
export async function renderSfx({ load, log, effects, music, hits = null, note = null }) {
  const t0 = performance.now(), P = await placeHits({ load, log, effects, music, hits }), { stem: dry, minGain } = finishHits(layHits(P)); if (note) await note(P.map(p => p.hit));
  await log(`effects: ${P.length} played, ${P.filter(p => p.file).length} from the recorded bank with ${new Set(P.map(p => p.file).filter(Boolean)).size} different takes, limiter at most ${(-20 * Math.log10(minGain)).toFixed(1)} dB, ${((performance.now() - t0) / 1000).toFixed(1)} s`); return dry;
}

const CODE = what => `, or say {"${what}":"code"} in --args if you want the ${what} that this project makes itself`, lost = (file, what) => `${file} is not there, so the recorded ${what} cannot be used. Put the file back${CODE(what)}`;
/** Everything a layer would be made from now, for check() in engine/audio/made.js: { files: { path: id }, settings }. Stops when a recorded source is not there. hits: what gatherHits() returns. parts: the parts of a mix, { 'music.wav': path, 'sfx.wav': path, 'voice.wav': path, 'voice.json': path }; they are noted by these names, wherever they lay. */
export const FROM = {
  async music({ music } = {}) {
    if (music === 'code') return { files: await idsAt(['film/audio/score.js', 'engine/audio/instruments.js', 'engine/audio/dsp.js']), settings: { how: 'code', duration: DURATION, shots: SHOTS.map(s => [s.id, s.start]), cues: C } };
    const J = await score(); return { files: await there((J.parts || []).map(p => 'film/audio/eleven/' + p.file), 'music'), settings: { how: 'recorded', duration: DURATION, parts: J.parts, ride: J.ride ?? null, air: J.air ?? null } };
  },
  async sfx({ effects, music, hits }) {
    const code = effects === 'code'; let files; if (code) files = await idsAt(['engine/audio/sfx.js', 'engine/audio/instruments.js', 'engine/audio/dsp.js']); else { const r = await fetch('/' + BANK, { cache: 'no-store' }); if (r.status === 404) throw new Error(lost(BANK, 'effects')); const B = await r.json(); files = await there([BANK, ...Object.entries(B).filter(([k]) => k[0] !== '_').flatMap(([, e]) => e.takes.filter(t => t.use).map(t => 'film/audio/eleven/sfx/' + t.file))], 'effects'); }
    return { files, settings: { how: code ? 'code' : 'recorded', duration: DURATION, tune: music === 'code' ? 'the code-made score' : (await score()).tune, tone: TONE, long: WHEN_LONG, desk: DESK, room: ROOM, hits } };
  },
  async mix({ music, parts = {}, MIX }) { return { files: Object.fromEntries(await Promise.all(Object.entries(parts).map(async ([n, p]) => [n, await idAt(p)]))), settings: { duration: DURATION, desk: MIX, room: ROOM, front: music === 'code' ? null : (await score()).front ?? null } }; },
};
const score = async () => { const r = await fetch('/' + SCORE, { cache: 'no-store' }); if (r.status === 404) throw new Error(lost(SCORE, 'music')); if (!r.ok) throw new Error(`${SCORE}: HTTP ${r.status}`); return r.json(); };
const there = async (paths, what) => { const f = await idsAt(paths), gone = paths.filter(p => !f[p]); if (gone.length) throw new Error(`${gone.length === 1 ? 'a recorded sound is' : gone.length + ' recorded sounds are'} not there: ${gone.slice(0, 6).join(', ')}${gone.length > 6 ? ', ...' : ''}. Put the files back${CODE(what)}`); return f; };
/** Own words for what changed in the list of effects. Every hit counts once, so a missing and a doubled one are both seen. */
export const TOLD = { hits(then, now) { const key = h => JSON.stringify([h.shot, h.s, h.t, h.g, h.dur, h.pan, h.pitch]), count = L => { const m = new Map(); for (const h of L) { const k = key(h); m.set(k, { h, n: (m.get(k)?.n || 0) + 1 }); } return m; }, A = count(then), B = count(now), out = []; for (const [k, { h, n }] of B) if ((A.get(k)?.n || 0) < n) out.push(`${nameOf(h)} is new or changed`); for (const [k, { h, n }] of A) if ((B.get(k)?.n || 0) < n) out.push(`${nameOf(h)} is no longer there like this`); return out; } };
/** Is something wrong with a finished sound that must never replace a good one? */
const broken = (b, n) => (b.some(c => c.length !== n) ? 'has the wrong length' : !b.every(c => c.every(Number.isFinite)) ? 'has bad samples' : !b.some(c => c.some(v => Math.abs(v) > 1e-3)) ? 'is silent' : null);

export default async function ({ job, log, save, load }) {
  const a = job.args || {}, LAYERS = ['music', 'sfx', 'mix'], only = a.only == null ? LAYERS : [a.only].flat().flatMap(x => String(x).split(',')), want = k => only.includes(k), out = (a.out || 'film/audio').replace(/\/+$/, ''), W = await load('engine/audio/wav.js'), X = await load('engine/audio/mix.js'), t0 = performance.now(), sec = () => ((performance.now() - t0) / 1000).toFixed(1) + ' s', N = Math.round(DURATION * SR);
  const odd = only.filter(k => !LAYERS.includes(k)); if (odd.length || !only.length) throw new Error(`"only" may list music, sfx and mix, not "${odd.join(', ')}"`); for (const k of ['effects', 'music']) if (a[k] != null && !['code', 'recorded'].includes(a[k])) throw new Error(`"${k}" may be "code" or "recorded", not "${a[k]}"`);
  const read = async p => { const r = await fetch('/' + p, { cache: 'no-store' }); return r.ok ? r.arrayBuffer() : null; }, same = ['effects', 'music'].filter(k => a[k] === 'code').map(k => `,"${k}":"code"`).join('') + (a.out ? `,"out":"${out}"` : '');

  // 1. Look at everything first: are all sources there, and do the parts that are only mixed again still fit theirs?
  const hits = want('sfx') || want('mix') ? await gatherHits(load, log) : null, today = { music: () => FROM.music(a), sfx: () => FROM.sfx({ ...a, hits }), mix: () => FROM.mix({ ...a, MIX: X.MIX }) }, from = {}, old = {}, ids = {}; let words = null; // ids: the parts of the mix
  for (const k of LAYERS) if (want(k)) from[k] = await today[k]();
  const fits = async (dir, k, now, again) => { const P = await check(dir, k, { now, told: TOLD }), worse = P.filter(p => p.kind === 'changed'); if (worse.length) throw new Error(`${dir}/${k}.wav does not fit its sources any more, so nothing was mixed: ${inWords(worse)}.\nMake it again: python tools/soma.py script ${again}`); if (P.length) await log(`[warn] ${dir}/${k}.wav: ${inWords(P)}`); };
  if (want('mix')) for (const k of ['music', 'sfx']) if (!want(k)) {
    let dir = out; old[k] = await read(`${dir}/${k}.wav`); if (!old[k]) old[k] = await read(`${dir = 'film/audio'}/${k}.wav`); if (!old[k]) throw new Error(`${k}.wav is missing: run this without "only" first`);
    await fits(dir, k, await today[k](), `film/audio/render-audio.js --args '{"only":["${k}","mix"]${same}}'`); ids[`${k}.wav`] = await idOf(old[k]);
  }
  if (want('mix') && a.voice !== 'none') {
    const path = a.voice || 'film/audio/voice.wav', dir = path.replace(/\/?[^/]*$/, ''), beside = `${dir}/voice.json`; old.voice = await read(path); if (!old.voice) throw new Error(`${path} is not there. Make the voice with film/audio/render-voice.js, or say {"voice":"none"} for a film without narration`); ids['voice.wav'] = await idOf(old.voice);
    const e = (await readMade(dir)).voice, mine = e?.files['voice.wav'] === ids['voice.wav']; // another narration has its words beside it only if render-voice.js made both
    if (e?.draft && mine && /^[./\\]*film\b/.test(out)) throw new Error('this voice is a draft, and a draft does not go into the film. Add "out":"out/audio/draft" to --args'); if (!a.voice) await fits(dir, 'voice', await voiceFrom(), 'film/audio/render-voice.js');
    const J = !a.voice || mine ? await read(beside) : null; if (J) { words = JSON.parse(new TextDecoder().decode(J)); ids['voice.json'] = await idOf(J); } else if (!a.voice) throw new Error(`${beside} is not there: without the times of the words the music cannot make room for them. Make it with film/audio/render-voice.js`);
  }

  // 2. Make it, all in memory
  const files = {}, more = []; const keep = (k, b) => { const w = broken(b, N); if (w) throw new Error(`the new ${k}.wav ${w}. Nothing was saved`); files[k] = { [`${k}.wav`]: W.writeWav(b) }; return b; }, stem = async (k, make) => { if (want(k)) { keep(k, await make()); old[k] = await files[k][`${k}.wav`].arrayBuffer(); } return old[k] && W.readWav(old[k]).channels; }; // the mix is made of what is in the files, so mixing again gives the same samples
  const music = await stem('music', async () => { await log(a.music === 'code' ? 'music: the code-made score (film/audio/score.js)' : `music: recorded (${SCORE})`); const m = a.music === 'code' ? (await (await load('film/audio/score.js')).renderMusic({ log })).music : await loadMusic('/' + SCORE, { duration: DURATION }); limit(m, { ceiling: -1 }); return m; });
  const sfx = await stem('sfx', () => renderSfx({ load, log, effects: a.effects, music: a.music, hits, note: h => more.push([`${a.out || 'out/audio'}/hits.json`, new Blob([JSON.stringify(h)])]) }));
  if (want('mix')) {
    const voice = old.voice ? W.readWav(old.voice) : null; await log(voice ? `voice: ${voice.rate} Hz, ${(voice.channels[0].length / voice.rate).toFixed(1)} s${words?.source?.voice ? ', ' + words.source.voice : ''}` : 'voice: none, as you asked');
    const r = await X.mixdown({ music, sfx, voice, front: a.music === 'code' ? null : await loadFront('/' + SCORE), words: words?.lines.flatMap(l => (l.words || []).map(w => ({ ...w, line: l.id }))), log }); if (voice && !r.parts.voice) throw new Error('the voice is silent. Nothing was saved');
    keep('mix', r.mix); files.mix['levels.json'] = new Blob([JSON.stringify(X.levels(r.parts, DURATION))], { type: 'application/json' });
    const draw = async (name, o) => more.push([`${a.out || 'out/audio'}/${name}.png`, await X.report({ mix: r.mix, parts: r.parts, duck: r.duck, marks: C, lines: LINES, ...o })]); await draw('report'); if (a.report) await draw('report-zoom', { from: a.report[0], to: a.report[1] });
  }

  // 3. Save, unless somebody changed a source in the meantime. The note about it comes last, so a run that breaks off here is noticed
  for (const k of Object.keys(files)) if (JSON.stringify(await today[k]()) !== JSON.stringify(from[k])) throw new Error(`a source of ${k}.wav changed while it was made. Nothing was saved: run the command again`);
  for (const F of Object.values(files)) for (const [n, b] of Object.entries(F)) await save(`${out}/${n}`, b);
  if (want('mix')) { for (const k of ['music', 'sfx']) if (files[k]) ids[`${k}.wav`] = await idOf(files[k][`${k}.wav`]); from.mix.files = ids; }
  await writeMade(save, out, Object.fromEntries(Object.entries(files).map(([k, f]) => [k, { files: f, from: from[k] }]))); for (const [p, b] of more) await save(p, b);
  await log(want('mix') ? `soundtrack finished in ${sec()}` : `${Object.keys(files).join(' and ')} finished in ${sec()}. The film still has the old sound: now run this with {"only":["mix"]${same}}`);
}
