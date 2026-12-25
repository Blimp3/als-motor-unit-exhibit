// The film's clock. Everything (picture, voice, music, effects, captions) reads its times from here, in seconds.
// Change a number here and every department follows.

/** Shots in order. `in` is the transition INTO the shot: it runs from `start` for `dur` seconds while the previous shot keeps playing underneath. */
export const SHOTS = [
  { id: 'body',      title: 'One hand', start: 0,     in: { type: 'cut' } },
  { id: 'path',      title: 'The message', start: 16.5,  in: { type: 'fade', dur: 1.0 } },
  { id: 'cord',      title: 'The spinal cord', start: 33.0,  in: { type: 'iris', dur: 1.9 } },
  { id: 'neuron',    title: 'The motor neuron', start: 42.5,  in: { type: 'iris', dur: 1.6 } },
  { id: 'axon',      title: 'The axon', start: 57.0,  in: { type: 'iris', dur: 1.4 } },
  { id: 'junction',  title: 'The junction', start: 75.0,  in: { type: 'iris', dur: 1.5 } },
  { id: 'unit',      title: 'The motor unit', start: 87.5,  in: { type: 'fade', dur: 1.2 } },
  { id: 'hand',      title: 'The hand closes', start: 97.5,  in: { type: 'fade', dur: 0.9 } },
  { id: 'stress',    title: 'Inside the cell', start: 102.0, in: { type: 'fade', dur: 1.5 } },
  { id: 'transport', title: 'Supplies stall', start: 126.5, in: { type: 'iris', dur: 1.4 } },
  { id: 'withdraw',  title: 'Letting go', start: 136.5, in: { type: 'iris', dur: 1.4 } },
  { id: 'rescue',    title: 'A neighbour helps', start: 148.5, in: { type: 'fade', dur: 1.3 } },
  { id: 'loss',      title: 'Too many lost', start: 160.5, in: { type: 'fade', dur: 1.2 } },
  { id: 'return',    title: 'Still here', start: 172.5, in: { type: 'fade', dur: 1.6 } },
];
export const DURATION = 206;
SHOTS.forEach((s, i) => { s.end = SHOTS[i + 1]?.start ?? DURATION; s.dur = s.end - s.start; });
/** How each change of world is joined (film/camera.js). During a transition both cameras share one lens and one blur.
 *  from / to: the same thing in the old and in the new world, as [anchor, radius in that world's own units]; it then keeps its place and size on screen.
 *  leave / arrive: how many times closer the old / the new camera is while the change runs (below 1 = further away), so the zoom does not turn round.
 *  melt: how far everything but the subject softens half way, as a share of the picture height. */
export const HANDOFF = {
  path:      { from: ['brain', .09], to: ['brain', .09] },                                         // the same head, seen by two cameras
  cord:      { from: ['horn', .0085], to: ['poolNeuron', 3.25], closer: 1.6, back: 2.2, arrive: .85 },           // the same teal cell, in the neck and in the slice; size: half the width of the cord
  neuron:    { from: ['poolNeuron', .102], to: ['nucleolus', 1.35], leave: .77, arrive: 1.06 },                              // the cell body; nucleolus is the anchor nearest its middle
  axon:      { from: ['gap', .36], to: ['earlyNode', .52], leave: .69 },                                       // the bare gap between two sleeves of the axon, then the same kind of gap up close
  junction:  { from: ['nextNode', .24], to: ['nerve', 1.55], arrive: .95 },                                     // the node the message has just reached, then the last stretch of the same cable where it comes in to the muscle
  unit:      { from: ['terminal', 8.5], to: ['frontJunction', .4], closer: 2, back: 2.2 },         // one junction with its fibre, then the same kind of junction in the whole bundle
  hand:      { from: ['unitCentre', 3.3], to: ['openHand', .031], arrive: 1.08, back: 1.15 },       // a muscle bundle shrinks into the open hand, with all fingertips inside the picture
  transport: { from: ['axonStart', .165], to: ['jam', .25], closer: 1.6, back: 1.35, leave: 1.2 },                          // the bare axon from outside, then its middle from inside
  withdraw:  { from: ['ahead', .52], to: ['nerve', 2.13], back: 1.6, arrive: .74 },                               // the far end of the axon in its sleeve, long past the swelling, becomes the nerve that arrives at the muscle
  rescue:    { from: ['emptyGutter', 1.7], to: ['rescued', .25], back: 2.4, arrive: 1.2 },                                 // the deserted contact, close up and on its fibre in the bundle
  return:    { from: ['unitCentre', 3.3], to: ['openHand', .031], arrive: 1.06, back: 1.2 },       // the bundle again, back into the hand
};
export const shot = id => SHOTS.find(s => s.id === id);

/** Narration. `at` = start, `by` = the line must be finished by then. `say` replaces `text` for the voice where spelling misleads it. */
export const LINES = [
  { id: 'n01', at: 2.5,   by: 6.7,   text: 'Every movement you make begins as an electrical message.' },
  { id: 'n02', at: 8.1,   by: 16.55, text: 'Watch one hand close. It looks simple. Beneath the skin, muscles obey a chain of nerve cells that starts in the brain.' },
  { id: 'n03', at: 17.74, by: 25.6,  text: 'An upper motor neuron fires in the brain\'s motor cortex. In the spinal cord, it excites the lower motor neuron.' },
  { id: 'n04', at: 26.1,  by: 33,    text: 'Brain to hand, in about 20 milliseconds: quicker than a blink. That second cell is our story.' },
  { id: 'n05', at: 33.5,  by: 41.4,  text: 'Inside the cord, grey matter forms a butterfly. Its front wings, the ventral horns, hold the lower motor neurons.' },
  { id: 'n06', at: 43.95, by: 53.1,  text: 'Here is one. Other neurons feed it through thousands of synapses. Past a critical threshold, it fires: an action potential.' },
  { id: 'n07', at: 53.5,  by: 57.1,  text: 'The pulse runs down one long cable: the axon.' },
  { id: 'n08', at: 58.7,  by: 65,    text: 'Myelin insulates it, so the pulse leaps from node to node, at over 50 metres a second.' },
  { id: 'n09', at: 65.2,  by: 75,    text: 'On tracks called microtubules, kinesin motors haul supplies out: up to 40 centimetres a day. Dynein motors bring waste home.' },
  { id: 'n10', at: 76,    by: 86.6,  text: 'At the neuromuscular junction, the pulse becomes chemistry. Vesicles release a messenger, acetylcholine. It opens receptors, and the muscle fires.' },
  { id: 'n11', at: 88.2,  by: 98.6,  text: 'One neuron and its muscle fibres form a motor unit. It fires, and they contract as one. Many such units, together, close the hand.' },
  { id: 'n12', at: 103.4, by: 109.8, text: 'In ALS, amyotrophic lateral sclerosis, motor neurons progressively degenerate.', say: 'In A L S, amyotrophic lateral sclerosis, motor neurons progressively degenerate.' },
  { id: 'n13', at: 110.1, by: 118,   text: 'In nearly all cases, the protein TDP-43 goes missing from the nucleus and clumps outside it.', say: 'In nearly all cases, the protein T D P forty three goes missing from the nucleus and clumps outside it.' },
  { id: 'n14', at: 120.6, by: 126.5, text: 'Mitochondria, the cell\'s power supply, falter. Glia, its support cells, react.' },
  { id: 'n15', at: 126.85, by: 137.2, text: 'In laboratory models, some cargo slows or stalls. The distant nerve ending may run short of supplies. What comes first is still unproven.' },
  { id: 'n16', at: 137.9, by: 146.7, text: 'The nerve ending withdraws from the muscle: denervation. The fibre can still contract. The message no longer arrives.' },
  { id: 'n17', at: 148.6, by: 159.9, text: 'Yet nearby, a surviving neuron responds. It sprouts new branches and adopts the orphaned fibres: reinnervation. For a time, strength can hold.' },
  { id: 'n18', at: 162.1, by: 171.3, text: 'But losses outpace repair. Without its nerve, muscle shrinks: atrophy. Motor units twitch on their own: fasciculations.' },
  { id: 'n19', at: 174.8, by: 184.3, text: 'Weakness often begins in one place: a hand, a foot, or the muscles of speech. Then it spreads. Upper motor neurons degenerate too.' },
  { id: 'n20', at: 185.9, by: 194.6, text: 'The person is still here. And all along this chain, scientists are testing ways to protect the neurons that carry the message.' },
];

/** Story beats inside shots. Picture and sound both aim at these. */
export const CUE = {
  bodyAppears: 0.6, title: 3.0, handStarts: 9.0, handClosed: 11.0, skinClears: 12.2,
  cortexFires: 18.4, signalReachesCord: 22.6, lowerFires: 25.2, signalReachesHand: 27.4, diveToNeck: 29.6,
  hornGlows: 38.0, synapsesStart: 46.6, neuronFires: 51.0, pulseLeaves: 53.2,
  axonPulse: 59.0, axonPulse2: 61.6, cutaway: 64.6, pulseArrives: 77.4, vesiclesFuse: 80.6, receptorsOpen: 83.6, muscleFires: 85.4,
  unitFires: 91.6, unitContracts: 92.4, handCloses: 98.6,
  turn: 102.6, tdpLeaves: 113.96, clumps: 115.96, mitoFail: 120.6, gliaReact: 122.6, stall: 130.08, starve: 133.2,
  letGo: 138.6, unanswered: 144.0, sproutStarts: 151.6, reconnect: 156.0, rescueContracts: 157.4,
  lossBegins: 162.6, atrophy: 165.8, twitch: 168.4, bodyBack: 174.0, regionsDim: 176.5, upperToo: 181.5, stillHere: 186.0, wayIn: 189.6, endCard: 197.0,
};
