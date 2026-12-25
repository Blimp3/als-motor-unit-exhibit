// Turns the measured takes into bank.json. The verdicts below come from the measurements and from looking at out/bank/<name>.png; the numbers are computed.
//   python tools/soma.py script film/audio/eleven/sfx/build.js                                          writes bank.json
//   python tools/soma.py script film/audio/eleven/sfx/build.js --args '{"out":"out/bank/_trial.json"}'     writes a trial instead
import { SR, copy, db, fades, highpass, peak as peakOf } from '../../../../engine/audio/dsp.js';
import { prepare, level, LEVEL } from '../../../../engine/audio/bank.js';
import { decode, DIR } from './measure.js';
import { attackOf, firstOf, lastOf, middleOf, crestOf, envelopeOf } from './anchor.js';

// rule: how the anchor is found. align: what it means. fit: how `dur` is met (stretch: longer stretches, shorter trims · cut: only trims · rise: dur is the way up · pair: dur is the gap of a lub-dub).
// lead: where the anchor falls inside dur, counted from the hit time. vary: pitch differs by up to this much from seed to seed. cut: high-pass, Hz.
// Per take: n = take number; in = [from, to] window in the file; near, seek, fin: exceptions for this take; pre = how much of a run-up before the anchor may stay (0.12 s if absent); no = reason for not using it.
// node, step, fuse, pulse and release were made twice. Takes 1-4 are half-second clips that came out faint or unfinished; takes 5-8 are longer clips, louder and with a clear event; only those play (not pulse 6).
const all = why => [1, 2, 3, 4].map(n => ({ n, why }));
const SPEC = {
  whoosh: { align: 'peak', rule: 'middle', fit: 'stretch', lead: 0.42, dur: 1.6, vary: 0.05, cut: 28, takes: all('one clean pass, rises and falls smoothly') },
  impact: { align: 'onset', rule: 'attack', fit: 'cut', vary: 0.03, cut: 26, near: 7, takes: all('one thump with a natural room tail') },
  sparkle: { align: 'onset', rule: 'attack', fit: 'cut', vary: 0.03, cut: 500, near: 15, takes: all('a scatter by design; synced on its first clear grain') },
  pulse: { align: 'onset', rule: 'attack', fit: 'stretch', vary: 0.05, cut: 90, near: 6, takes: [
    { n: 1, no: 'replaced by 5, 7 and 8: a flat crackle bed at least 14 dB weaker, 0.35 s of it usable, with no attack of its own; its burst is cut off by the end of the file' }, { n: 2, no: 'replaced by 5, 7 and 8: a faint zip that only gets louder and stops, 0.35 s usable' },
    { n: 3, no: 'only a faint hiss (18 dB under the end) before a burst that the end of the file cuts off' }, { n: 4, no: 'replaced by 5, 7 and 8: separate faint crackles before a burst that the end of the file cuts off' },
    { n: 5, in: [0.1, 2.4], why: 'one long sizzle that comes up in 40 ms instead of striking, dies away by itself' },
    { n: 6, no: 'loud, but it strikes four times (0.03, 0.12, 0.63 and 0.80 s), which would look like extra signals; its main burst alone lasts 0.5 s and repeats itself (60 to 85 % of its pieces come back) when stretched to the 1 to 3 s that shots ask for' },
    { n: 7, in: [0, 2.2], why: 'one crackle with a sharp attack, two soft swells inside it, dies away by itself' },
    { n: 8, in: [0, 2.2], why: 'one crackle with a sharp attack, steady for 0.4 s, dies away by itself; the cleanest' }] },
  node: { align: 'onset', rule: 'attack', fit: 'cut', vary: 0.05, cut: 500, tuned: [0.06, 0.34], takes: [
    { n: 1, no: 'no tick in it: only rumble at -56 dBFS' }, { n: 2, no: 'no tick in it: only rumble at -48 dBFS' }, { n: 3, no: 'no usable tick: a hiss at -60 dBFS under rumble' }, { n: 4, no: 'replaced by 5-8: a tick, but 38 dB weaker, in rumble' },
    { n: 5, in: [0.015, 0.4], fin: 0.004, why: 'one glass tick with a short clear ring; the ring that leaks in before the tick is cut to 7 ms' }, { n: 6, in: [0.012, 0.4], fin: 0.004, why: 'one glass tick with a short clear ring; the ring that leaks in before the tick is cut to 8 ms' },
    { n: 7, in: [0, 0.4], fin: 0.0015, why: 'one glass tick with a short clear ring; the file starts 4 ms before its attack' }, { n: 8, in: [0, 0.4], fin: 0.0015, why: 'one glass tick with a short clear ring; the file starts inside its attack, softened with a 1.5 ms fade' }] },
  synapse: { align: 'onset', rule: 'attack', fit: 'cut', vary: 0, cut: 150, tuned: [0, 0.3], takes: [
    { n: 1, in: [0, 0.8], near: 6, seek: [0, 0.03], fin: 0.002, why: 'one pluck; the file starts inside its attack, softened with a 2 ms fade' }, { n: 2, in: [0, 0.8], near: 6, seek: [0, 0.05], fin: 0.002, why: 'one pluck, the cleanest; the file starts inside its attack, softened with a 2 ms fade' },
    { n: 3, in: [0, 0.8], why: 'one soft pluck with a slow attack' }, { n: 4, in: [0, 0.8], why: 'one soft pluck with a slow attack' }] },
  step: { align: 'onset', rule: 'attack', fit: 'cut', vary: 0.07, cut: 45, takes: [
    { n: 1, no: 'no step in it: only rumble at -45 dBFS' }, { n: 2, no: 'replaced by 5-8: one tap, but 15 dB weaker, noise 43 dB under it (new takes: 68 or more), and a different body (77 Hz against 93 to 106), so it would stand out between them' },
    { n: 3, no: 'no step in it: a rustle at -47 dBFS' }, { n: 4, no: 'replaced by 5-8: one tap, but 15 dB weaker, noise 48 dB under it, and a different body (57 Hz against 93 to 106), so it would stand out between them' }, ...[5, 6, 7, 8].map(n => ({ n, in: [0, 0.6], why: 'one soft thud with a short room tail' }))] },
  fuse: { align: 'onset', rule: 'attack', fit: 'cut', vary: 0.12, cut: 80, takes: [
    { n: 1, no: 'replaced by 5-8: a pop 33 dB weaker whose attack is cut off by the start of the file' }, { n: 2, no: 'no pop in it: only rumble at -46 dBFS' }, { n: 3, no: 'a hiss and a bubble 12 dB above noise at -50 dBFS: too faint to lift' }, { n: 4, no: 'no pop in it: only rumble at -46 dBFS' },
    { n: 5, in: [0.056, 0.3], why: 'one wet bubble, rising; a small blip before it and droplets after 0.3 s are left out' }, { n: 6, in: [0, 0.25], near: 4, why: 'one wet bubble, rising, with a sharp front; droplets after 0.28 s are left out' },
    { n: 7, in: [0.06, 0.242], near: 3.8, why: 'one wet bubble, rising; a small blip before it and droplets after 0.24 s are left out' }, { n: 8, in: [0.158, 0.305], why: 'one wet bubble, rising; small blips before it and droplets after 0.32 s are left out' }] },
  bind: { align: 'onset', rule: 'attack', fit: 'cut', vary: 0.03, cut: 500, takes: [
    { n: 1, in: [0.496, 0.67], near: 6, why: 'two glasses touching 45 ms apart, cut out of a take with nine clinks' }, { n: 2, in: [0.476, 0.585], near: 6, why: 'one glass touch, cut out of a take with ten clinks' },
    { n: 3, in: [0.578, 0.72], why: 'one clear glass touch, cut out of a take with seven clinks; the best of the four' }, { n: 4, in: [0.372, 0.51], near: 8, why: 'two glasses touching 50 ms apart, cut out of a take with nine clinks' }] },
  contract: { align: 'start', rule: 'first', fit: 'stretch', vary: 0.05, cut: 90, takes: all('fibres creaking under a rising stretch') },
  clump: { align: 'onset', rule: 'attack', fit: 'cut', vary: 0.05, cut: 30, near: 6, takes: [{ n: 1, why: 'one dull thud, complete' }, { n: 2, seek: [0, 0.03], fin: 0.003, why: 'one dull thud, starts right at the top of the file' }, { n: 3, seek: [0, 0.03], fin: 0.004, why: 'one dull thud; the file starts inside its attack, softened with a 4 ms fade' }, { n: 4, seek: [0, 0.03], fin: 0.004, why: 'one dull thud; the file starts inside its attack, softened with a 4 ms fade' }] },
  stall: { align: 'start', rule: 'first', fit: 'stretch', vary: 0.04, cut: 45, takes: all('a groan that runs down') },
  release: { align: 'onset', rule: 'attack', fit: 'cut', vary: 0.05, cut: 120, takes: [
    ...[1, 2, 3, 4].map(n => ({ n, no: 'replaced by 5-8: a peel at least 23 dB weaker that only gets louder and stops dead; it had to be lifted 31 to 37 dB and reshaped' })),
    { n: 5, in: [1.4, 1.8], fin: 0.05, why: 'a faint peel, then one wet pop: the pop is the hit' }, { n: 6, in: [1.362, 1.428], fin: 0.006, why: 'the main pop of a take with four; a click 26 ms before it and a second burst 60 ms after it are left out' },
    { n: 7, in: [0.9, 1.75], pre: 0.45, fin: 0.25, why: 'an audible peel of half a second that tears off: the tear is the hit; quieter in the file than the others (-19 dBFS)' }, { n: 8, in: [1.4, 1.8], fin: 0.05, why: 'a faint peel, then one wet pop: the pop is the hit' }] },
  grow: { align: 'start', rule: 'first', fit: 'stretch', vary: 0, cut: 150, tuned: [1, 2.3], takes: all('one smooth rise and fall') },
  fade: { align: 'start', rule: 'first', fit: 'stretch', vary: 0, cut: 28, takes: [{ n: 1, why: 'one clean falling tone' }, { n: 2, no: 'the wave breaks at 1.01 s: a phase jump that is heard as a tick' }, { n: 3, why: 'one clean falling tone' }, { n: 4, why: 'one clean falling tone' }] },
  twitch: { align: 'onset', rule: 'attack', fit: 'cut', vary: 0.08, cut: 60, near: 9, takes: all('a flutter of 7 to 10 beats by design; synced on the first strong one') },
  heartbeat: { align: 'onset', rule: 'attack', fit: 'pair', dur: 0.29, second: 0.62, vary: 0, cut: 28, takes: [{ n: 1, seek: [0, 0.1], why: 'a single thump, not a lub-dub: the player adds the second beat' }, { n: 2, seek: [0, 0.1], in: [0, 0.37], why: 'a thump and a second one 24 dB down, which is trimmed: the player adds the second beat' }, { n: 3, seek: [0, 0.03], fin: 0.004, why: 'a single thump; the file starts inside its attack, softened with a 4 ms fade: the player adds the second beat' }, { n: 4, seek: [0.15, 0.35], why: 'a single thump: the player adds the second beat' }] },
  title: { align: 'onset', rule: 'attack', fit: 'stretch', vary: 0, cut: 60, near: 5, tuned: [0.3, 1.3], takes: all('one bell-like tone with a long clean tail') },
  swell: { align: 'peak', rule: 'crest', fit: 'rise', lead: 1, dur: 2, vary: 0.03, cut: 120, takes: all('one breath that rises and falls') },
  drop: { align: 'start', rule: 'first', fit: 'stretch', vary: 0.03, cut: 24, takes: [{ n: 1, why: 'one falling sub tone, complete' }, { n: 2, fin: 0.012, why: 'one falling sub tone; the file starts inside it, softened with a 12 ms fade' }, { n: 3, why: 'one falling sub tone; left and right drift out of phase around 1.1 s' }, { n: 4, why: 'one falling sub tone that builds slowly' }] },
  shimmer: { align: 'start', rule: 'first', fit: 'stretch', vary: 0.02, cut: 1500, takes: all('one smooth shimmer') },
};

/** Clear note of a take as a MIDI number, from the strongest partial between a and z seconds. */
async function noteOf(b, a, z) {
  const { fft } = await import('../../../../engine/audio/dsp.js'), N = 1 << 17, re = new Float64Array(N), im = new Float64Array(N), P = new Float64Array(N / 2), A = Math.round(a * SR), M = Math.round((z - a) * SR);
  for (const c of b) { re.fill(0); im.fill(0); for (let i = 0; i < M; i++) re[i] = (c[A + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / M)); fft(re, im); for (let i = 0; i < N / 2; i++) P[i] += re[i] ** 2 + im[i] ** 2; }
  let m = Math.round(70 * N / SR); for (let i = m; i < 6000 * N / SR; i++) if (P[i] > P[m]) m = i; const l = Math.log(P[m - 1]), c = Math.log(P[m]), r = Math.log(P[m + 1]); return +(69 + 12 * Math.log2((m + 0.5 * (l - r) / (l - 2 * c + r)) * SR / N / 440)).toFixed(2);
}
const r4 = x => +x.toFixed(4), corr = b => { let a = 0, l = 1e-12, r = 1e-12; for (let i = 0; i < b[0].length; i++) { a += b[0][i] * b[1][i]; l += b[0][i] ** 2; r += b[1][i] ** 2; } return a / Math.sqrt(l * r); };

export default async function ({ job, log, save }) {
  const a = job.args || {}, out = { _about: { source: 'ElevenLabs sound effects (eleven_text_to_sound_v3), four takes per effect, eight for node, step, fuse, pulse and release. Written by film/audio/eleven/sfx/build.js, played by engine/audio/bank.js. Do not edit by hand.', times: 'seconds in the 48 kHz decoded file', gain: `multiplier that brings the loudest 50 ms (ear-weighted, the ruler of sfx.js) to ${LEVEL} dBFS`, fields: 'start, end: trim. anchor: the moment that carries the sync. body: where the sound is clearly audible, the part that `dur` measures. cut: high-pass Hz. flip: right channel inverted, because the take cancels itself in mono. fin: fade-in s. note: MIDI number of a clear tone. near: how far (dB) under the loudest peak the first peak may be and still count as the attack, 3 if absent. lead: anchor falls at hit + lead x dur.' } }, files = new Map(), get = f => { if (!files.has(f)) files.set(f, decode(`/${DIR}${f}`)); return files.get(f); };
  for (const [name, s] of Object.entries(SPEC)) {
    const E = out[name] = { align: s.align, rule: s.rule, fit: s.fit, ...(s.lead ? { lead: s.lead } : {}), ...(s.dur ? { dur: s.dur } : {}), ...(s.second ? { second: s.second } : {}), vary: s.vary, takes: [] };
    for (const t of s.takes) {
      const file = `${name}-${t.n}.mp3`, raw = await get(file), len = raw[0].length / SR; if (t.no) { E.takes.push({ file, start: 0, anchor: 0, end: r4(len), gain: 0, use: false, why: t.no }); continue; }
      const b = highpass(copy(raw), s.cut), [i0, i1] = t.in || [0, len], win = b.map(c => c.map((v, i) => (i >= i0 * SR && i < i1 * SR ? v : 0))), near = t.near ?? s.near ?? 3, e = { file, start: 0, anchor: 0, end: 0, gain: 1, use: true, cut: s.cut, ...(near !== 3 ? { near } : {}) };
      // Rulers look only at the chosen window.
      let anchor = s.rule === 'attack' ? attackOf(win, ...(t.seek || t.in || [0, null]), near) : s.rule === 'first' ? firstOf(win) : s.rule === 'middle' ? middleOf(win) : crestOf(win);
      let start = s.rule === 'attack' ? Math.max(i0, Math.min(anchor, firstOf(win, 30, Math.max(i0, anchor - (t.pre ?? 0.12)), 0.003)) - 0.004) : Math.max(i0, firstOf(win, 46), anchor - (s.lead ? 1.2 : 0.3)); start = Math.max(0, Math.min(start, anchor)); if (anchor < 0.012) start = 0;
      let end = Math.min(i1, lastOf(win, 50, anchor) + 0.02); const body = [s.lead ? firstOf(win, 26) : anchor, Math.min(end, lastOf(win, 26, anchor))];
      if (t.fin) e.fin = t.fin; else if (s.rule !== 'attack') e.fin = 0.03; Object.assign(e, { start: r4(start), anchor: r4(anchor), end: r4(end), body: body.map(r4) }); if (corr(win) < -0.1) e.flip = true; if (s.tuned) e.note = await noteOf(b, ...s.tuned);
      // The attack is measured again on the sound as it will be played: trimmed, filtered, faded in.
      if (s.rule === 'attack') { const c = fades(prepare(raw, e).buf, e.fin || 0.002, 0.01); anchor = e.start + attackOf(c, 0, null, near); e.anchor = r4(anchor); e.body[0] = e.anchor; }
      const c = prepare(raw, e).buf; e.gain = +db(LEVEL - level(c)).toPrecision(5); const pk = 20 * Math.log10(peakOf(prepare(raw, e).buf)); e.why = t.why; E.takes.push(e);
      await log(`${name.padEnd(9)} ${file.padEnd(15)} start ${e.start.toFixed(3)} anchor ${e.anchor.toFixed(3)} body ${e.body.map(v => v.toFixed(2)).join('-')} end ${e.end.toFixed(3)} gain ${(20 * Math.log10(e.gain)).toFixed(1)} dB, peak ${pk.toFixed(1)} dBFS, L/R ${corr(win).toFixed(2)}${e.flip ? ' flipped' : ''}${e.note ? ' note ' + e.note : ''}`);
    }
  }
  const J = JSON.stringify(out, null, 1).replace(/\[\s+([^\[\]{}]*?)\s+\]/g, (m, x) => '[' + x.replace(/\s+/g, ' ') + ']').replace(/\{\s+("file"[^{}]*?)\s+\}/g, (m, x) => '{ ' + x.replace(/\n\s+/g, ' ') + ' }');
  JSON.parse(J); await save(a.out || DIR + 'bank.json', new Blob([J], { type: 'application/json' }));
}
