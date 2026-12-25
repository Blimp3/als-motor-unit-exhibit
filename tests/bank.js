// The recorded sound bank: complete, on time, evenly loud, free of clicks, repeatable.
//   python tools/soma.py script tests/bank.js                              everything (split it with only when the machine is busy)
//   python tools/soma.py script tests/bank.js --args "only=pulse,node"
import { SFX } from '../engine/audio/sfx.js';
import { SR, peak } from '../engine/audio/dsp.js';
import { loadBank, take, level, LEVEL, GAIN, attackOf, anchorOf } from '../engine/audio/bank.js';
import { level50 } from '../film/audio/eleven/sfx/measure.js';

const LONG = { whoosh: [1.6, 3.4], pulse: [0.9, 2.4], contract: [1.6, 3], stall: [1.2, 2.6], grow: [2.6, 4], fade: [1.8, 3.4], title: [2.5, 5], swell: [1.2, 3], drop: [1.5, 3], shimmer: [1.2, 3], heartbeat: [0.25, 0.4], impact: [1], sparkle: [0.8], twitch: [0.3], release: [1.4] };
// Effects that must offer several different takes, because the film plays them in runs.
const ENOUGH = { node: 4, step: 4, fuse: 4, pulse: 3, release: 4 };
const same = (a, b) => a.anchor === b.anchor && a.offset === b.offset && a.gain === b.gain && a.buffer.every((c, k) => c.length === b.buffer[k].length && c.every((v, i) => v === b.buffer[k][i]));
/** Sharpest corner in a clip (second difference), relative to its peak. A click raises it. */
const corner = b => { let m = 0; for (const c of b) for (let i = 1; i < c.length - 1; i++) m = Math.max(m, Math.abs(c[i + 1] - 2 * c[i] + c[i - 1])); return m; };

/** Longest stretch inside the sound (from its anchor to where it is 26 dB down for good) that is quieter than -40 dB under the loudest 10 ms, seconds. A stretch that runs out of material leaves such holes. */
const hole = (b, from) => { const W = 480, e = []; for (let i = Math.round(from * SR); i + W <= b[0].length; i += W / 4) { let s = 0; for (const c of b) for (let j = i; j < i + W; j++) s += c[j] * c[j]; e.push(s); } const m = Math.max(...e); let z = e.length - 1, run = 0, w = 0; while (z > 0 && e[z] < m * 10 ** -2.6) z--; for (let i = 0; i < z; i++) { run = e[i] < m * 1e-4 ? run + 1 : 0; w = Math.max(w, run); } return w * W / 4 / SR; };

export default async ({ job, log }) => {
  const only = job.args?.only, bank = await loadBank('/film/audio/eleven/sfx/bank.json'), names = Object.keys(SFX), bad = [], no = (name, why) => bad.push(`${name}: ${why}`);
  // 1. Every effect the film can ask for is there, with a usable take.
  const lost = names.filter(n => !bank.effects[n]); if (lost.length || bank.missing.length) throw new Error('missing from the bank: ' + [...lost, ...bank.missing].join(', ')); await log(`PASS all ${names.length} effects are in the bank, ${Object.values(bank.effects).reduce((s, e) => s + e.takes.length, 0)} usable takes`);
  for (const [n, k] of Object.entries(ENOUGH)) if (bank.effects[n].takes.length < k) no(n, `only ${bank.effects[n].takes.length} usable takes, ${k} expected`);
  const worst = { attack: 0, slow: 0, fitted: 0, loud: 0, edge: 0, peak: 0, capped: 0, corner: 0 }; let clips = 0, attacks = 0;
  for (const name of names.filter(n => !only || only.includes(n))) {
    const e = bank.effects[name], n = e.takes.length, line = { at: 0, loud: 0, edge: 0, peak: 0, corner: 0 };
    for (let k = 0; k < n; k++) {
      const seed = k + 1, plain = take(name, { seed }), sharp = corner(plain.buffer);
      for (const o of [{ seed }, { seed, pitch: 0.8 }, { seed, pitch: 1.25 }, ...(LONG[name] || []).map(dur => ({ seed, dur }))]) {
        const c = o.pitch || o.dur ? take(name, o) : plain, b = c.buffer, tag = `take ${seed} ${JSON.stringify(o)}`; clips++;
        if (c.source !== 'bank' || b.length !== 2 || !(b[0] instanceof Float32Array) || b[0].length !== b[1].length || !(c.anchor >= 0 && c.anchor < b[0].length / SR)) { no(name, tag + ' is malformed'); continue; }
        for (const x of b) for (const v of x) if (!Number.isFinite(v)) { no(name, tag + ' has a bad sample'); break; }
        // 2. On time. Attacks: measured again on the finished sound, 5 ms. Slow sounds have no attack: their own ruler (first clear sound, middle, crest) is
        //    held to 12 ms as recorded, 25 ms at another pitch and 80 ms once stretched or trimmed to a duration.
        if (e.rule === 'attack') { const d = Math.abs(attackOf(b, 0, e.fit === 'pair' ? c.anchor + 0.12 : null, e.takes[k].near) - c.anchor); attacks++; line.at = Math.max(line.at, d); worst.attack = Math.max(worst.attack, d); if (d > 0.005) no(name, `${tag} attack is ${(d * 1000).toFixed(1)} ms from its anchor`); }
        else { const d = Math.abs(anchorOf(b, e.rule) - c.anchor); line.at = Math.max(line.at, d); const fit = !!(o.dur || e.dur), lim = fit ? 0.08 : o.pitch ? 0.025 : 0.012; worst[fit ? 'fitted' : 'slow'] = Math.max(worst[fit ? 'fitted' : 'slow'], d); if (d > lim) no(name, `${tag} ${e.rule} is ${(d * 1000).toFixed(0)} ms from its anchor`); }
        const lead = (e.lead || 0) * (o.dur ?? e.dur ?? 0); if (Math.abs(c.offset - (lead - c.anchor)) > 1e-9) no(name, tag + ' offset is wrong');
        // 3. Even, by the player's own ruler and by the separate one in measure.js. 4. No clicks at the edges, none added inside, no clipping.
        const l = Math.max(Math.abs(level(b) - LEVEL), Math.abs(level50(b) - LEVEL)), p = peak(b), ed = Math.max(...b.flatMap(x => [Math.abs(x[0]), Math.abs(x[x.length - 1])])); line.loud = Math.max(line.loud, l); line.edge = Math.max(line.edge, ed); line.peak = Math.max(line.peak, p); worst.capped = Math.max(worst.capped, c.capped);
        if (l > 1) no(name, `${tag} is ${l.toFixed(2)} dB off the common loudness`); if (ed > 0.001) no(name, `${tag} starts or ends at ${ed.toFixed(4)}`); if (p >= 1) no(name, `${tag} peaks at ${p.toFixed(3)}`);
        if (o.dur) { if (LONG[name].length > 1 && e.fit !== 'pair') { const h = hole(b, c.anchor), h0 = hole(plain.buffer, plain.anchor), k = Math.max(1, o.dur / (plain.buffer[0].length / SR - plain.anchor)); worst.hole = Math.max(worst.hole || 0, h); if (h > h0 * k * 1.5 + 0.02) no(name, `${tag} has a hole of ${(h * 1000).toFixed(0)} ms, the plain take ${(h0 * 1000).toFixed(0)} ms`); } const r = corner(b) / sharp; line.corner = Math.max(line.corner, r); if (r > 1.6) no(name, `${tag} has a corner ${r.toFixed(2)} times sharper than the plain take`); }
      }
      // 5. Same question, same samples, whatever was asked in between.
      const o = { seed, pitch: 1.07, ...(LONG[name] ? { dur: LONG[name].at(-1) } : {}), tune: m => Math.round(m) }, a = take(name, o); take(names[(names.indexOf(name) + 5) % names.length], { seed: 3 }); if (!same(a, take(name, o)) || !same(plain, take(name, { seed }))) no(name, `take ${seed} differs on a second call`);
      if (n > 1 && same(plain, take(name, { seed: seed + 1 }))) no(name, 'neighbouring seeds give the same sound');
    }
    for (const k of ['loud', 'edge', 'peak', 'corner']) worst[k] = Math.max(worst[k], line[k]);
    await log(`${name.padEnd(9)} ${n} takes  anchor off by ${(line.at * 1000).toFixed(1).padStart(5)} ms (${e.rule})  loudness ±${line.loud.toFixed(2)} dB  peak ${line.peak.toFixed(2)}  edge ${line.edge.toExponential(0)}${line.corner ? `  corner x${line.corner.toFixed(2)}` : ''}`);
  }
  // A missing effect falls back to the synthesized one at the same loudness.
  const kept = bank.effects.node; delete bank.effects.node; const s = take('node', { seed: 2 }); bank.effects.node = kept; if (s.source !== 'synth' || s.offset !== 0 || Math.abs(level(s.buffer) - LEVEL) > 1 || peak(s.buffer) >= 1) no('fallback', `synth node: ${s.source}, ${level(s.buffer).toFixed(1)} dBFS, peak ${peak(s.buffer).toFixed(2)}`);
  let refused = false; try { take('nonsense'); } catch { refused = true; } if (!refused) no('fallback', 'an unknown name is not refused');
  // No bank.json at all: null, and every effect is the synthesized one. Reading the bank again changes nothing.
  const first = take('pulse', { seed: 1, dur: 1.4 }); if (await loadBank('/film/audio/eleven/sfx/no-such-bank.json') !== null || take('pulse', { seed: 1, dur: 1.4 }).source !== 'synth') no('fallback', 'a missing bank.json does not lead to the synthesized effects'); await loadBank('/film/audio/eleven/sfx/bank.json'); if (!same(first, take('pulse', { seed: 1, dur: 1.4 }))) no('pulse', 'differs after reloading the bank');
  await log(`${clips} clips, ${attacks} attacks. Worst: attack ${(worst.attack * 1000).toFixed(2)} ms, slow sounds ${(worst.slow * 1000).toFixed(1)} ms (fitted to a duration ${(worst.fitted * 1000).toFixed(1)} ms), loudness ${worst.loud.toFixed(2)} dB, peak ${worst.peak.toFixed(3)}, turned down to fit ${worst.capped.toFixed(2)} dB, edge ${worst.edge.toExponential(1)}, corner x${worst.corner.toFixed(2)}, longest hole ${((worst.hole || 0) * 1000).toFixed(0)} ms, make-up gain ${GAIN.toFixed(3)}`);
  if (bad.length) throw new Error(`${bad.length} problems\n` + bad.slice(0, 60).join('\n')); await log('PASS sound bank: on time, even, clean, repeatable');
};
