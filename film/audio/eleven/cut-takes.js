// Cuts one ElevenLabs narration into one file per line, in film/audio/takes/. Then run film/audio/render-voice.js, which places the lines in the film.
//   python tools/soma.py script film/audio/eleven/cut-takes.js                                   the documentary narration (voice-documentary/), the film's own
//   python tools/soma.py script film/audio/eleven/cut-takes.js --args '{"voice":"first"}'        the first narration (voice/), in other, plainer words
//   python tools/soma.py script film/audio/eleven/cut-takes.js --args '{"voice":"warm"}'         any other folder voice-warm/ with a words.json
// It OVERWRITES film/audio/takes/nXX.wav, your own recordings with those names included. {"only":["n05"]} restores single lines; {"out":"folder"} writes elsewhere.
// words.json in each folder says which take every line comes from and where each word was found.
import { writeWav, readWav } from '../../../engine/audio/wav.js';
import { SR, fft } from '../../../engine/audio/dsp.js';
import { LINES } from '../../timing.js';
import { findSpeech, words, finger, level } from '../render-voice.js';

/** How strongly the sound changes, every 2 ms (sum of rises and falls over 24 bands). */
function change(x) {
  const N = 512, H = 96, n = Math.floor(x.length / H), P = []; const edge = Array.from({ length: 25 }, (_, i) => Math.round(100 * Math.pow(75, i / 24) * N / SR) + i * .4 | 0);
  for (let i = 0; i < n; i++) { const re = new Float64Array(N), im = new Float64Array(N), p = i * H - N / 2; for (let j = 0; j < N; j++) re[j] = (x[p + j] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * j / N)); fft(re, im); P.push(edge.slice(0, 24).map((a, b) => { let s = 1e-7; for (let k = a; k < Math.max(a + 1, edge[b + 1]); k++) s += re[k] * re[k] + im[k] * im[k]; return Math.log(s); })); }
  return P.map((_, i) => { const a = P[Math.max(0, i - 5)], b = P[Math.min(n - 1, i + 5)]; let s = 0; for (let k = 0; k < 24; k++) s += Math.abs(b[k] - a[k]); return s / 24; });
}
export default async ({ job, log, save }) => {
  const a0 = job.args || {}, voice = a0.voice || 'documentary', folder = `film/audio/eleven/${voice === 'first' ? 'voice' : 'voice-' + voice}`, out = a0.out || 'film/audio/takes', only = a0.only, sound = {}, r0 = await fetch(`/${folder}/words.json`); if (!r0.ok) throw new Error(`no narration "${voice}": ${folder}/words.json is missing`);
  const plan = await r0.json(), recipe = plan.source ? null : await fetch(`/${folder}/narration.json`).then(r => r.ok ? r.json() : null).catch(() => null), source = plan.source || { provider: 'ElevenLabs', voice: recipe?.voice?.name || `folder ${folder}`, ...(recipe?.voice?.id ? { id: recipe.voice.id, model: recipe.model } : {}) }, meta = { ...await fetch(`/${out}/takes.json`).then(r => r.ok ? r.json() : {}).catch(() => ({})) }, other = [];
  await log(`narration "${voice}" (${source.voice}): OVERWRITING ${out}/ ${only ? only.join(', ') : Object.keys(plan.lines)[0] + ' to ' + Object.keys(plan.lines).pop()}. Recordings of your own with these names are replaced.`);
  for (const f of new Set(Object.values(plan.lines).map(l => l.take))) sound[f] = (await new OfflineAudioContext(1, 48000, SR).decodeAudioData(await (await fetch(`/${folder}/${f}.mp3`)).arrayBuffer())).getChannelData(0);
  for (const [id, l] of Object.entries(plan.lines)) {
    if (only && !only.includes(id)) continue; const x = sound[l.take], c0 = Math.max(0, Math.round((l.from - 0.35) * SR)), c1 = Math.min(x.length, Math.round((l.to + 0.4) * SR)), seg = x.slice(c0, c1), sp = findSpeech(seg, false), room = Math.round(0.02 * SR), a = Math.round(sp.on * SR) - room, z = Math.min(seg.length, Math.round((sp.off + 0.06) * SR)), y = new Float32Array(z - a);
    for (let i = 0; i < y.length; i++) y[i] = a + i >= 0 ? seg[a + i] : 0; const F = Math.round(0.014 * SR), Z = Math.round(0.04 * SR); for (let i = 0; i < F; i++) y[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / F); for (let i = 0; i < Z; i++) y[y.length - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / Z);
    // Word times: the recogniser's borders, moved to the nearest strong change in the sound (at most 45 ms, all borders of a line together, no word squeezed away).
    // Next to a pause, the real edge of the sound counts.
    const sh = a / SR, t0 = (c0 + a) / SR, r3 = v => +v.toFixed(3), s2 = { on: r3(sp.on - sh), off: r3(sp.off - sh), breath: r3(sp.breath - sh), quiet: sp.quiet.map(q => q.map(v => r3(v - sh))) }, D = change(y), W = l.words.map(([w, s, e]) => [w, s - t0, e - t0]), n = W.length, B = W.map((w, i) => i ? (W[i - 1][2] + w[1]) / 2 : s2.on), P = {};
    // Pauses as the ear takes them: more than 28 dB under the loud parts. A blip under 50 ms between two silences belongs to the pause.
    const V = level(y), low = sp.top - 28, H = []; for (let i = Math.round(s2.on * 500), k = -1; i <= Math.round(s2.off * 500); i++) { if (V[i] < low) { if (k < 0) k = i; } else if (k >= 0) { if (i - k >= 20) { const l = H[H.length - 1]; if (l && k - l[1] < 25) l[1] = i; else H.push([k, i]); } k = -1; } }
    for (const q of H.map(h => [h[0] / 500, h[1] / 500]).sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))) {
      let best = 0, c = 0.25; for (let i = 1; i < n; i++) { if (P[i]) continue; const stop = /[.,:;]$/.test(W[i - 1][0]), far = Math.max(0, q[0] - B[i], B[i] - q[1]), d = far + (stop ? 0 : 0.12); if (d < c && (stop || (far < 0.07 && q[1] - q[0] > 0.12))) { c = d; best = i; } }
      if (best && q[1] - q[0] > 0.08) { let z = Math.round(q[0] * 500); while (z < q[1] * 500 - 10 && V[z] > sp.top - 37) z++; P[best] = [z / 500, q[1] - 0.004]; } // the word before rings out a little
    }
    const least = i => (/^(a|an|the|of|to|in|at|it|is|and|or|so|as|are|its)[.,:]?$/i.test(W[i][0]) ? 0.06 : 0.09), K = 46, lay = i => P[i] ? [{ t: P[i][1], end: P[i][0], v: 0 }] : i === 0 ? [{ t: s2.on, end: 0, v: 0 }] : i === n ? [{ t: s2.off, end: s2.off, v: 0 }] : Array.from({ length: K }, (_, j) => { const t = B[i] + (j / (K - 1) * 2 - 1) * .045; return { t, end: t, v: (D[Math.round(t * 500)] || 0) - 0.8 * Math.pow((t - B[i]) / .045, 2) }; });
    let prev = lay(0).map(o => ({ ...o, sum: 0, path: [] })); for (let i = 1; i <= n; i++) prev = lay(i).map(o => { let m = null, top = -1e9; for (const p of prev) { const short = Math.max(0, least(i - 1) - (o.end - p.t)), v = p.sum - short * 200; if (v > top) { top = v; m = p; } } return { ...o, sum: top + o.v, path: [...m.path, m] }; });
    const e = prev.reduce((p, q) => q.sum > p.sum ? q : p), Q = [...e.path, e]; for (let i = 0; i < n; i++) { W[i][1] = Q[i].t; W[i][2] = Q[i + 1].end; }
    const T = W.map(w => w[0]).join(' '), film = LINES.find(q => q.id === id)?.text; if (film == null || words(film).join(' ') !== T) other.push(id);
    for (let i = 0; i < W.length; i++) if (!(W[i][2] - W[i][1] > 0.025)) await log(`[warn] ${id}: "${W[i][0]}" is only ${(W[i][2] - W[i][1]).toFixed(3)} s`);
    const blob = writeWav([y]); await save(`${out}/${id}.wav`, blob); meta[id] = { source, from: `${folder.split('/').pop()}/${l.take}.mp3`, at: +t0.toFixed(4), length: +(y.length / SR).toFixed(3), text: T, finger: finger(await blob.arrayBuffer()), speech: s2, words: W.map(w => [w[0], +w[1].toFixed(3), +w[2].toFixed(3)]) };
    await log(`${id} ${l.take} ${t0.toFixed(2)} s, speech ${(s2.off - s2.on).toFixed(2)} s, starts at ${(s2.on * 1000).toFixed(0)} ms, threshold ${sp.thr.toFixed(0)} dB, pauses ${s2.quiet.map(q => `${q[0].toFixed(2)}+${(q[1] - q[0]).toFixed(2)}`).join(' ')}`);
  }
  await save(`${out}/takes.json`, new Blob([JSON.stringify(meta, null, 1).replace(/\[\n\s+("[^\n]+",)\n\s+([\d.]+,)\n\s+([\d.]+)\n\s+\]/g, '[$1 $2 $3]')], { type: 'application/json' }));
  if (other.length) await log(`[warn] ${other.length} of these lines say other words than film/timing.js has now (${other.join(', ')}). This narration belongs to its own texts: to use it, also put the lines of ${folder}/narration.json (text, at, by) into LINES in film/timing.js. Until then the captions show the wrong words and the voice does not meet the picture. Without {"voice":…} this tool restores the film's own narration.`);
  await log(`next: python tools/soma.py script film/audio/render-voice.js`);
};
