// The spinal cord at neck level, cut open. Parts live in ./cord/ (shape = plan, face = white matter, grey, neurons, sheath = everything around).
// Axes: +Y towards the head, +Z front, -X the person's right (screen left when we look from the front). The cut face lies at y = 0. 1 unit is about 2 mm;
// nerve cells are drawn about five times too large so they can be seen.
import { WORLD, mixWorld } from '../palette.js';
import { clamp, lerp, mix3, gate, smooth, rgb } from '../../engine/math.js';
import { buildFace } from './cord/face.js';
import { buildGrey } from './cord/grey.js';
import { buildNeurons } from './cord/neurons.js';
import { buildSheath } from './cord/sheath.js';
import { LCST } from './cord/shape.js';
import { sideBySide } from './cord/compile.js';

export const PARAMS = {
  reveal: 1,        // 0 dura closed around the cord .. 1 dura peeled back
  hornGlow: 0,      // front horns light up and the teal pools wake in a wave that starts in the hand's pool
  dusk: 0,          // 0..1: the light cools before the horns glow. White matter turns to blue silk and the grey butterfly stands out dark. hornGlow takes over from it
  upperPulse: -1,   // gold signal along the pink fibre: 0 far above, 1 at the hero neuron, 1..1.2 it lands and the neuron lights up. -1 = none
  lowerPulse: -1,   // gold signal along the hero's axon: 0 cell body, .43 over the rim, .79 front root, 1 far out in the nerve, 1..1.2 fades. -1 = none
  poolLoss: 0,      // 0..1: motor neurons turn grey, shrink and fade one by one in a fixed random order
  ill: 0,           // world mood: 0 healthy .. 1 cold
  star: 0,          // 0..1: the hero neuron and its axon glow teal on their own, so one cell can be followed from the shot before into the whole slice
  close: 0,         // 0 whole cord .. 1 close to the hero neuron: tightens shadow map and contact shading for sharper detail
};
const LOOK = { ...WORLD.cord, bgBot: '#0b5488', bgMid: '#0a4676', bgGlow: '#5ff0d8', bgGlowDir: [.35, -.55, -1], bgGlowAmt: .28, bgClouds: .4, sky: '#9db4ff', ground: '#ffc98a', rimAColor: '#9cc4ff', rimBColor: '#ff8cbc' }, ILL = { ...WORLD.ill }, DUSK = { key: rgb('#b7a4ff'), sky: rgb('#6a78ff'), air: rgb('#4a1478') };

export default async function (E) {
  const root = E.group({ name: 'cord' }), t0 = performance.now(), took = [], part = (name, fn) => { const a = performance.now(), v = fn(E, root); took.push(`${name} ${Math.round(performance.now() - a)}`); return v; };
  const parts = sideBySide(E, () => [part('face', buildFace), part('grey', buildGrey), part('neurons', buildNeurons), part('sheath', buildSheath)]), [face, grey, cells, sheath] = parts;
  console.log(`cord built in ${Math.round(performance.now() - t0)} ms: ${took.join(', ')} | ${parts.map(p => p.stats || '').join(' | ')}`);
  const H = cells.hero;
  const scene = E.scene({
    name: 'cord', nodes: parts.flatMap(p => p.nodes), params: PARAMS,
    env: { ...LOOK, fogDensity: .045, fogStart: 10, key: 3.1, keyDir: [-.62, .46, -.52], ambient: .15, softbox: .35, rimADir: [.8, .2, -.3], rimA: 1.2, rimBDir: [-.5, .25, .8], rimB: .55, shadowBias: .006, exposure: 1.02, contrast: 1.1, shafts: .05, shaftRange: 12, bloom: .6 },
    update(t, p, scene) {
      const e = scene.env, k = p.close, dim = 1 - .80 * p.poolLoss, g = p.hornGlow * dim, early = .85 * (p.dusk || 0), breathe = 1 + .06 * Math.sin(t * 1.9);
      const tissue = { ...p, dim, cool: p.hornGlow + early * (1 - p.hornGlow) };      // with fewer neurons left the horns also give less light
      face.update(t, tissue); grey.update(t, tissue); cells.update(t, p); sheath.update(t, p);
      Object.assign(e, p.ill > 0 ? mixWorld(LOOK, ILL, p.ill) : LOOK);
      // As the horns light up, day turns to dusk: the warm key sinks and cools, blue air fills in, and the glow owns the picture.
      const dusk = (g + early * (1 - g)) * (1 - .30 * k), keep = 1 - .70 * dusk; e.keyColor = mix3(rgb(e.keyColor), DUSK.key, .75 * dusk); e.sky = mix3(rgb(e.sky), DUSK.sky, .7 * dusk);
      e.key = lerp(3.15, 2.4, p.ill) * keep; e.ambient = .125 + .035 * dusk; e.softbox = .30 * (1 - .4 * dusk); e.rimA = 1.3 * (1 - .15 * dusk); e.rimB = .6 * (1 - .4 * dusk);
      // Close to the hero the air thickens to plum, so everything behind it sinks back. The next world has the same colour.
      e.fogStart = lerp(10, 1.35, k); e.fogDensity = lerp(.045, .42, k); e.fogColor = mix3(rgb(e.fogColor), DUSK.air, k); e.fogToBg = lerp(.85, .10, k); e.fogMax = lerp(.95, .80, k);
      e.exposure = lerp(1.02, .96, p.ill); e.saturation = lerp(1.08, .9, p.ill);
      e.shadowRadius = lerp(4.6, 1.5, k); e.shadowCenter = mix3([0, -.8, 0], [H[0], -.1, H[2]], k); e.aoRadius = lerp(.12, .05, k);
      e.points = [{ pos: [-1.25, .42, .72], color: '#ff4a34', power: lerp(1.5, .8, k) * g * breathe, radius: 1.7 }, { pos: [1.25, .42, .72], color: '#ff4a34', power: 1.5 * g * breathe, radius: 1.7 }, { pos: [H[0] + .1, .55, H[2] + .35], color: '#e6fffa', power: 2.0 * k, radius: .85 }, { pos: [H[0], .42, H[2] + .10], color: '#4dffe0', power: 1.5 * p.star * breathe, radius: .7 },
        ...pulse(p.upperPulse, cells.upAt), ...pulse(p.lowerPulse, cells.lowAt)];
    },
    anchors: {
      ventralHornR: [-1.30, .10, .82], ventralHornL: [1.30, .10, .82], dorsalHorn: [1.18, .08, -1.0], greyMatter: [.86, .08, -.12], whiteMatter: [2.55, .03, .35], canal: [0, .08, .055],
      poolNeuron: [H[0], H[1] + .02, H[2]], ventralRoot: [-4.3, -3.6, 1.12], ventralRootL: [2.3, -1.05, 2.05], dorsalRoot: [4.4, -3.3, -1.15], ganglion: [6.15, -3.7, -.75], corticospinal: [-LCST[0], .1, LCST[1]], dura: [3.7, .4, -2.0],
      upperPulse: p => cells.upAt(p.upperPulse), lowerPulse: p => cells.lowAt(p.lowerPulse),
    },
    cams: {
      wide: { eye: [1.6, 6.4, 6.6], at: [0, -.35, .25], fov: 35, aperture: .13 }, far: { eye: [4.0, 9.6, 9.6], at: [0, -1.1, .1], fov: 34, aperture: .16 }, top: { eye: [0, 10, 1.4], at: [0, 0, 0], fov: 32 }, front: { eye: [0, 2.6, 11], at: [0, -1.6, 0], fov: 36, aperture: .1 },
      butterfly: { eye: [.2, 3.9, 3.7], at: [-.1, 0, .05], fov: 32, aperture: .05 }, macro: { eye: [-1.6, 1.5, 3.0], at: [-1.3, 0, .9], fov: 34, aperture: .02 }, hero: { eye: [-1.70, .82, 1.45], at: [-1.48, .03, .54], fov: 32, aperture: .012 }, roots: { eye: [-6.5, .6, 7.5], at: [-2.6, -1.8, .6], fov: 34, aperture: .1 },
    },
  });
  return Object.defineProperty(scene, 'tall', { get: () => clamp((1 - E.w / E.h) / .4375) });      // 0 in a wide picture .. 1 in an upright one, as in scenes/body.js
}
/** A moving point light that travels with a gold signal. */
const pulse = (u, at) => (u < 0 || u > 1.18 ? [] : [{ pos: at(u).map((v, i) => v + (i === 1 ? .10 : 0)), color: '#ffc42e', power: 1.9 * gate(u, 0, .08, 1, 1.18), radius: .8 }]);

/** Interactive explorer. state 0..5 is illustrative, not a clinical stage. */
export const atlas = {
  title: 'Spinal cord, neck level',
  info: [
    { anchor: 'poolNeuron', title: 'Lower motor neuron', normal: 'Lives in the front horn and sends one long axon out to a group of muscle fibres. It fires when enough of its inputs speak at once.', als: 'These cells come under stress and are lost over time, at a different pace in every person. The muscle fibres they commanded lose their signal.' },
    { anchor: 'corticospinal', title: 'Upper motor fibres', normal: 'Long fibres from the brain run down the side of the cord and signal the front horn, directly or through relay cells.', als: 'Upper motor neurons are usually affected too, which can bring stiffness and slowed movement. The balance between upper and lower varies.' },
    { anchor: 'dorsalHorn', title: 'Back horn', normal: 'The slim back horns receive touch, pain and temperature arriving through the back roots.', als: 'Sensation is largely preserved, although some people do have sensory changes.' },
    { anchor: 'whiteMatter', title: 'White matter', normal: 'In a count of one human cord, neck level held about a million insulated fibres. Bundled like silk cable, they carry messages up and down.', als: 'The motor bundles at the side and front can thin as upper motor fibres are lost. The bundles at the back are usually less affected.' },
    { anchor: 'ventralRootL', title: 'Front root', normal: 'Motor axons leave the cord here, join the nerve and travel on to the muscles.', als: 'It thins as motor axons are lost.' },
    { anchor: 'ganglion', title: 'Back root ganglion', normal: 'A swelling that holds the cell bodies of the sensory neurons.', als: 'Mostly spared, because ALS mainly affects the motor system.' },
  ],
  params(state, t) {
    const s = clamp(state, 0, 5), cyc = (t % 5) / 5, loss = .16 * smooth(1.5, 4, s) + .50 * smooth(4, 5, s), glow = .30 + .70 * gate(cyc, .28, .56, .74, 1),      // the horns warm up as the signal arrives and rest in between
      up = cyc * 1.9, lo = (cyc - .53) * 2.5;
    return { reveal: 1, hornGlow: glow, upperPulse: up <= 1.2 ? up : -1, lowerPulse: lo >= 0 && lo <= 1.2 && s < 4.4 ? lo : -1, poolLoss: loss, ill: .55 * smooth(.4, 5, s), close: 0 };
  },
};
