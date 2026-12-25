// Renders the whole narration with voice A and saves one WAV per line plus voice-a.json (word and phone times, in line time and film time).
//   python tools/soma.py script film/audio/render-voice-a.js --args '{"dir":"out/voice-a","only":["n01"],"voice":{"f0":98}}'
import { writeWav } from '../../engine/audio/wav.js';

/** Direction for the actor. Same words as film/timing.js, plus marks: *lean on it*, _play it down_, | = small phrase break without a pause.
 *  A line that is not listed here, or whose words no longer match timing.js, is read straight from timing.js. */
export const DIRECTION = {
  n01: 'Every *move* you make | starts as a *message*.',
  n02: 'Watch one *hand* close. It looks *simple*. Underneath, it takes a chain of *living wires*, from the *brain* | to the *muscle*.',
  n03: 'An *upper* motor neuron in the brain | calls down the spinal *cord*. There, a *lower* motor neuron | picks up the message | and carries it to the *muscle*.',
  n04: 'That *second* cell | is where this story *happens*.',
  n05: 'Inside the cord, at the front of this *butterfly* of grey matter, live the *lower* motor neurons.',
  n06: 'Here is *one*. *Thousands* of contacts | *feed* it. When enough of them speak at *once*, the cell *fires*.',
  n07: 'The *pulse* leaves | through a *single* long fibre: the *axon*.',
  n08: 'The axon is wrapped in *myelin*, so the pulse *leaps* | from gap to *gap*.',
  n09: 'Inside, the pace is *slower*. Tiny *motors* | walk along *tracks*, hauling *supplies* to the far end | and bringing *waste* home.',
  n10: 'At the *muscle*, the pulse becomes *chemistry*. The nerve ending | releases *acetylcholine*. It crosses a *tiny* gap, and the muscle *answers*.',
  n11: 'One neuron | and all the *fibres* it commands: this is a *motor* unit. They pull *together*, and the hand *closes*.',
  n12: 'In A L *S*, amyotrophic | lateral *sclerosis*, this connection | slowly comes *apart*.',
  n13: 'In nearly *all* cases, a protein called T D P forty *three* | leaves the *nucleus* | and *clumps* in the cell *around* it.',
  n14: 'Power supplies *falter*. Nearby *support* cells react. *No* one has proven | a single *first* cause.',
  n15: 'Along the *axon*, deliveries can *slow* and *stall*. *Whether* that is a *cause* | or a *result* | is still *debated*.',
  n16: 'The nerve ending | lets *go* of the muscle. The fibre can *still* contract. It just never *hears* the call.',
  n17: 'Then, something *remarkable*. A surviving *neighbour* | grows new *branches* | and takes in the *abandoned* fibres. For a while, *strength* holds.',
  n18: 'But more neurons are *lost* | than the rest can *cover*. Muscle without its *nerve* | grows *thin* and *weak*.',
  n19: 'It often starts in *one* place, a *hand*, a *foot*, or the *voice*, and *spreads*. *Upper* motor neurons | are affected *too*.',
  n20: 'The person | is still *here*. And every *step* of this chain | is now a place where *researchers* | are looking for a way *in*.',
};
const bare = s => s.replace(/[*_|]/g, ' ').replace(/\s+([.,:;?!])/g, '$1').replace(/\s+/g, ' ').trim();
/** The text the voice should speak for a line of timing.js. */
export const scriptFor = L => { const t = L.say || L.text, d = DIRECTION[L.id]; return d && bare(d) === bare(t) ? d : t; };

/** Render every line (or `only` some). Returns { id: result }; saves files when `save` is given. */
export async function renderAll({ save, log = () => {}, dir = 'out/voice-a', only, voice = {}, synthLine, LINES }) {
  const res = {}, meta = {}, f = v => +v.toFixed(4);
  for (const L of LINES) {
    if (only && !only.includes(L.id)) continue;
    if (DIRECTION[L.id] && bare(DIRECTION[L.id]) !== bare(L.say || L.text)) log(`${L.id}: direction no longer matches timing.js, reading the plain text`);
    const o = synthLine(scriptFor(L), { maxDur: L.by - L.at, seed: 100 + parseInt(L.id.slice(1), 10), ...voice });
    res[L.id] = o; meta[L.id] = { at: L.at, by: L.by, dur: f(o.samples.length / 48000), rate: f(o.rate), words: o.words.map(w => ({ word: w.word, start: f(w.start), end: f(w.end), film: f(L.at + w.start) })), phones: o.phones.map(p => [p.p, f(p.start), f(p.end)]) };
    if (save) await save(`${dir}/${L.id}.wav`, writeWav([o.samples]));
  }
  if (save) await save(`${dir}/voice-a.json`, new Blob([JSON.stringify(meta, null, 1)], { type: 'application/json' }));
  return res;
}
export default async ({ job, log, save, load }) => {
  const { synthLine } = await load('engine/audio/voice-formant.js'), { LINES } = await load('film/timing.js'), t0 = performance.now(), a = job.args || {};
  const res = await renderAll({ save, log, synthLine, LINES, dir: a.dir, only: a.only, voice: a.voice });
  await log(Object.entries(res).map(([id, o]) => { const L = LINES.find(l => l.id === id); return `${id} ${(o.samples.length / 48000).toFixed(2)}s of ${(L.by - L.at).toFixed(1)} rate ${o.rate.toFixed(2)}`; }).join('\n') + `\n${((performance.now() - t0) / 1000).toFixed(1)} s`);
};
