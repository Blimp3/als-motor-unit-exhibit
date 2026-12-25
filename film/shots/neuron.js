// Shot "neuron", 42.5 to 57 s (valid 42.4 to 59). The whole cell in its glowing landscape, a slow arc. Sparks rain in along the dendrites, the cell
// body fills with gold, the start of the axon flashes, and the camera rides out along the axon behind the pulse.
import { shot, CUE } from '../timing.js';
import { kf, kfSmooth, lerp, smooth, smoother, span, ease, mix3, dist, add, gate } from '../../engine/math.js';
import { DIM, axonAt, sway } from '../scenes/neuron/layout.js';
import { fireX } from '../scenes/neuron.js';
export const scenes = ['neuron'];
const T0 = shot('neuron').start, SYN = CUE.synapsesStart, FIRE = CUE.neuronFires, OUT = CUE.pulseLeaves, END = shot('neuron').end;

// ---- camera until the pulse leaves (film seconds)
const EYE = [[T0 - .2, [-7.2, 4.4, 18.6]], [T0 + 2.4, [-5.6, 3.2, 15.6]], [SYN + .4, [-3.9, 2.0, 11.2]], [49.2, [-1.5, 1.25, 7.0]], [FIRE + .1, [1.5, 1.0, 5.7]], [OUT, [2.7, 1.0, 5.0]], [OUT + 2.6, [4.2, 1.0, 4.8]]];
const AT = [[T0 - .2, [1.2, .3, 0]], [T0 + 2.4, [.4, .1, 0]], [SYN + .4, [-.9, .25, .1]], [49.2, [-.1, .1, .2]], [FIRE + .1, [1.25, -.05, .1]], [OUT, [2.85, -.12, .05]], [OUT + 2.6, [5.0, -.15, .05]]];
/** Place of the pulse on the axon: it flashes up at the start of the narrow axon, just past the cone (the initial segment, scene x 2.5), waits a breath there, then runs. */
const PULSE = [[FIRE, .074], [FIRE + .9, .082], [OUT, .096], [54.6, .185], [END, .47], [END + 2.2, .82]];
export const pulseAt = t => t < FIRE - .06 ? -1 : kfSmooth(t, PULSE) * smoother(FIRE - .06, FIRE + .2, t);   // the flash itself takes a quarter of a second: out of the cone, into the axon

export function camera(t, tall = 0) {
  // ride along: the pulse leads, the lens looks a little ahead of it
  const p = axonAt(fireX(Math.max(0, pulseAt(t)))), k = smooth(OUT - .6, OUT + 2.8, t), side = lerp(-.4, -3.1, smooth(OUT - .6, END + 1.5, t)), eye = mix3(kfSmooth(t, EYE), [p[0] + side, p[1] + 1.0, p[2] + 4.0], k), at = mix3(kfSmooth(t, AT), [p[0] + lerp(.5, 1.6, k), p[1] - .05, p[2]], k); if (tall > 0) { const x = .45 * tall * gate(t, 50.2, 51.3, 52.4, 53.7), back = 1 + .18 * tall * gate(t, 48.6, 51.4, 53.6, 56.4); at[0] += x; eye.forEach((v, i) => eye[i] = at[i] + (v + (i ? 0 : x) - at[i]) * back); }      // an upright picture is narrow: look a little ahead, so the start of the axon is in it when it fires
  const d = dist(eye, at), h = d * .008;
  return { eye: [eye[0] + h * Math.sin(t * .8), eye[1] + h * .7 * Math.sin(t * .63 + 1), eye[2] + h * Math.cos(t * .71)], at, fov: kf(t, [[T0, 36], [FIRE, 33], [END + 2, 38]]), aperture: kf(t, [[T0, .22], [SYN, .13], [FIRE, .05], [END + 2, .055]]), focus: d * kf(t, [[T0, .97], [SYN + 1, .92], [FIRE, .95], [OUT + 2, .98]]), roll: .05 * Math.sin((t - T0) * .22 + 2.6), reach: d };
}
export function layer(t, u, S) {
  const cam = camera(t, S.neuron.tall), charge = ease.sine(span(t, SYN + 1.2, FIRE)) * (1 - .8 * smooth(FIRE + .1, FIRE + 1.7, t)) + .25 * Math.exp(-Math.pow((t - FIRE - .1) * 5, 2));
  return { scene: S.neuron, camera: cam, params: { synapse: .12 + .88 * smooth(SYN - .3, SYN + 2.2, t) * (1 - .55 * smooth(FIRE + .5, OUT, t)), charge, fire: pulseAt(t), ride: smooth(OUT - .4, END - .6, t), reach: cam.reach } };
}
/** A living point on the axon, `ahead` of the pulse. */
const onAxon = (t, ahead) => sway(axonAt(fireX(Math.min(1, Math.max(0, pulseAt(t)) + ahead))), t);
/** The next iris opens on the axon, a little ahead of the pulse. */
export const dive = t => onAxon(t, .10);

/** The trigger zone: the front of the axon where it has just become narrow, past the cone. The pulse starts here. */
const trigger = (s, t) => sway(add(axonAt(2.62), [0, 0, .13]), t);
/** The axon just ahead of the light, always on the bare stretch before the first sleeve: the name rides along with the pulse and stays in the picture, wide and upright. */
const bareAxon = (t, ahead = .9) => { const x = fireX(Math.max(0, pulseAt(t))) + ahead, end = DIM.myelinStart - .1; return sway(axonAt(x - Math.log(1 + Math.exp(4 * (x - end))) / 4), t); };

export const labels = [
  { text: 'Lower motor neuron', anchor: 'soma', from: 44.4, to: 47.2, side: 'right' },
  { text: 'Synapses', sub: 'thousands of contacts', anchor: 'synapse', from: SYN + .9, to: 50.3, side: 'right', dx: 230, dy: 110, tall: { anchor: 'synapseMid', dx: 90, dy: -190 } },
  { text: 'Trigger zone', sub: 'start of the axon', anchor: trigger, from: FIRE + .1, to: OUT + .3, side: 'right', dx: 110, dy: -170, tall: { dx: 20, to: OUT } },
  { text: 'Axon', anchor: (s, t) => bareAxon(t), from: OUT + .3, to: END - 1.45, side: 'right', dx: 70, dy: -150, tall: { anchor: (s, t) => bareAxon(t, .6), from: OUT, to: OUT + 2 } },
];
export const hits = [
  { t: T0 + .1, s: 'whoosh', g: .4, dur: 2.0 }, { t: T0 + 1.0, s: 'shimmer', g: .35, dur: 3 },
  ...[0, .35, .62, .84, 1.02, 1.2, 1.36, 1.5, 1.63, 1.76, 1.9, 2.02, 2.15, 2.28, 2.42, 2.6, 2.75, 2.9, 3.05, 3.2, 3.36, 3.5].map((d, i) => ({ t: SYN + d, s: 'synapse', g: .16 + .02 * (i % 5) + .004 * i, pan: [-.7, .3, -.4, .6, -.1, -.6, .45][i % 7], pitch: [1, 1.12, .9, 1.25, 1.33, 1.5][i % 6] * (1 + i * .008) })),
  { t: SYN + 1.4, s: 'swell', g: .55, dur: FIRE - SYN - 1.4 }, { t: FIRE, s: 'impact', g: .55 }, { t: FIRE + .02, s: 'sparkle', g: .6 }, { t: FIRE + .05, s: 'pulse', g: .5, dur: .9 },
  { t: OUT, s: 'pulse', g: .7, pan: .2, dur: 2.4 }, { t: OUT + .1, s: 'whoosh', g: .4, pan: .3, dur: 2.6 },
];
