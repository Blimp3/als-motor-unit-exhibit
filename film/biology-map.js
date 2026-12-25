// From biology to picture: which scene knob follows which value of film/biology.js.
//   scene.update(t, { ...choreography, ...bind('axon', getBiologyState(t)) })
// Only the look of the disease is set here. Pulse positions, camera, walking and see-through skin belong to the shot. A knob that a scene does not have
// (yet) is simply ignored by the engine. Healthy gives 0 for every knob, which is also every scene's own default.
import { HEALTHY } from './biology.js';
import { clamp, span, hash1 } from '../engine/math.js';

/** Turns a loss into a knob: 0 while less than `from` is lost, 1 once `to` is lost. A smaller `to` makes the scene react sooner. */
const lost = (value, to = 1, from = 0) => span(1 - value, from, to);
/** The cold light of the ill world. It comes early and settles, so the later losses are told by the things themselves. */
const mood = b => 1 - (1 - lost(b.lowerMotorNeuronHealth, .32)) ** 2;
/** Fibres still held by their own first neuron. */
const own = b => Math.max(0, b.nmjInnervation - b.collateralReinnervation);

// ---- the muscle: the fibres of our dying unit, and the neighbour that takes them in ----
const letGo = b => lost(own(b), .7);
const few = b => lost(b.lowerMotorNeuronHealth, .75, .46);
/** More neurons gone than the rest can cover: it takes both, few neurons and fibres that nobody holds. While neighbours still hold nearly everything, no branch of theirs may fail. */
const beyond = b => Math.min(few(b), lost(b.nmjInnervation, .86, .1));
/** Of all fibres that lost their own neuron, the share a neighbour holds now. */
const taken = b => b.collateralReinnervation / Math.max(.05, 1 - own(b)), helped = b => span(taken(b), 0, .004);          // helped: 1 as soon as there is any rescue at all
/** How far the new twigs have come, 0..1. The scene draws what this says, minus the branches that `loss` removes. So the branches that failed since then are added here: otherwise late loss
 *  would count twice, and the twigs would shrink back instead of failing. 0..REACH the twigs grow and the first one lands (TOUCH in scenes/unit.js), then the others land one by one. */
const TOUCH = .60, REACH = .1, ALL = .75, twigs = b => { const q = taken(b), r = q * span(letGo(b), 0, .7) + helped(b) * span(few(b), 0, .7); return TOUCH * span(r, 0, REACH) + (1 - TOUCH) * span(r, REACH, ALL); };
/** Load of the neighbour: extra fibres for each neuron that is left. It does not get lighter when the last ones begin to fail. */
const load = b => 1 - (1 - span(b.collateralReinnervation / Math.max(.05, b.lowerMotorNeuronHealth), .4, 1.3)) * (1 - few(b) * helped(b));

export const BIND = {
  body: b => ({
    dimArm: lost(b.handStrength, .75, .1),                                          // the whole arm, so it holds as long as the hand does. Lost neurons and lost contacts show in the close-ups
    dimOther: lost(b.otherRegionsHealth, .7, .05),
    dimUpper: lost(b.upperMotorNeuronHealth, .6),
    atrophy: lost(b.muscleFiberVolume, .45),
  }),
  cord: b => ({
    poolLoss: lost(b.lowerMotorNeuronHealth, 1, .12),                               // stressed cells first, missing cells later
    ill: .55 * mood(b),                                                             // the map of the cord has to stay readable
  }),
  neuron: b => ({
    tdpOut: lost(b.nuclearTdp43, .9),
    clump: b.tdp43Aggregation,
    mitoFail: lost(b.mitochondrialFunction, .7),
    glia: b.neuroinflammation,
    sick: lost(b.lowerMotorNeuronHealth, .4),
    world: mood(b),
  }),
  axon: b => ({
    stall: lost(b.axonTransportEfficiency, .65),
    swell: lost(b.axonIntegrity, .5),                                               // it bulges first,
    thin: lost(b.axonIntegrity, .8, .3),                                            // then it thins. The sleeves have no knob: they stay
    ill: mood(b),
  }),
  junction: b => ({
    retract: lost(b.nmjInnervation, .7),
    sick: lost(b.nmjAcetylcholineRelease, .8),
    ill: mood(b),
  }),
  unit: b => ({
    lose: letGo(b),                                                                 // the first neuron lets go of its fibres
    sprout: twigs(b),                                                               // the neighbour grows towards them
    strain: load(b),
    loss: beyond(b),                                                                // its branches fail too
    atrophy: lost(b.muscleFiberVolume, .45),
    twitch: b.fasciculation,
    ill: mood(b),
  }),
};

/** How strongly a timed event may play, 0..1. MULTIPLY the shot's own curve by it, never replace it: release: curve * gain('junction', bio).release */
export const GAIN = {
  body: b => ({ flex: b.handStrength }),
  cord: b => ({ hornGlow: .55 + .45 * b.lowerMotorNeuronHealth }),
  neuron: b => ({ synapse: .25 + .75 * b.lowerMotorNeuronHealth }),
  junction: b => ({ release: b.nmjAcetylcholineRelease, bind: b.nmjAcetylcholineRelease }),
};
/** What came in, made safe: a field that is missing or not a number counts as healthy, one outside 0..1 as the nearest end. */
const whole = bio => { const b = { ...HEALTHY }; for (const n in b) if (Number.isFinite(bio?.[n])) b[n] = clamp(bio[n]); return b; };
/** Does pulse number k get through to the muscle? In ALS fewer pulses arrive, they do not travel visibly slower. The same k always gets the same answer. For the axon and junction close-ups. */
export const arrives = (k, bio) => hash1(k) < whole(bio).conductionReliability;

/** The names used in the request, and the scene file each one means. The nerves are a part of the body scene. */
export const ALIAS = { body: 'body', nerves: 'body', spinal_cord: 'cord', cord: 'cord', neuron: 'neuron', axon: 'axon', junction: 'junction', muscle: 'unit', unit: 'unit' };

/** Fields each scene reads, found by watching BIND work, so this list cannot go out of date. */
export const READS = Object.fromEntries(Object.keys(BIND).map(name => { const seen = new Set(); BIND[name](new Proxy(HEALTHY, { get: (o, k) => (seen.add(k), o[k]) })); return [name, [...seen]]; }));

const use = (map, name, bio) => { const scene = Object.hasOwn(ALIAS, name) ? ALIAS[name] : null; if (!scene) throw new Error(`no scene called "${name}". Known: ${Object.keys(ALIAS).join(', ')}`); return map[scene] ? map[scene](whole(bio)) : {}; };
/** Scene parameters for a scene or alias. Fields missing in `bio` count as healthy. */
export const bind = (name, bio) => use(BIND, name, bio);
/** Strength of the timed events of a scene or alias. */
export const gain = (name, bio) => use(GAIN, name, bio);
