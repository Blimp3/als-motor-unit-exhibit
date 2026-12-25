// Shot "rescue", 148.5 to 160.5 s (plus the next fade). The teal neuron is gone; its fibres lie silent among the living ones.
// Then the violet neighbour grows new twigs. They search, touch down one by one, and the orphaned fibres pull again with the others.
// This shot and the next, "loss", are one continuous camera move through the same muscle: `view` serves both, so their fade is invisible.
import { shot, CUE } from '../timing.js';
import { kf, kfSmooth, dist, mix3, smooth } from '../../engine/math.js';
import { C } from '../palette.js';
import { TOUCH, TOUCH_STEP, message, tug } from '../scenes/unit.js';
export const scenes = ['unit'];
const T0 = shot('rescue').start, GROW = CUE.sproutStarts, LAND = CUE.reconnect, PULL = CUE.rescueContracts, AGAIN = 1.75, FULL = PULL + 0.4;     // FULL: every twig is connected

const PATH = [                                                                    // [time, eye, at]
  [T0 - 0.2, [-14.8, 5.7, 11.3], [-1.6, -0.5, 0.6]], [GROW, [-8.6, 5.6, 10.0], [-1.2, 0.9, 1.4]], [154.2, [-4.8, 5.2, 8.9], [-1.0, 1.7, 2.2]], [LAND, [-4.9, 5.0, 8.6], [-1.3, 1.6, 2.2]],
  [PULL + 0.2, [-10.0, 5.5, 10.4], [-2.0, 0.7, 1.2]], [160.5, [-15.0, 5.6, 11.6], [-1.6, -0.95, 0.5]], [CUE.lossBegins + 0.4, [-15.6, 5.4, 11.8], [-1.6, -1.1, 0.4]],
  [CUE.atrophy + 0.4, [-14.8, 4.4, 9.5], [-3.5, -1.15, 0.5]], [CUE.twitch, [-15.2, 4.6, 10.2], [-3.1, -1.2, 0.4]], [172.5, [-20.2, 7.2, 15.2], [-1.0, -0.5, 0]], [175.2, [-23.0, 8.6, 18.2], [-0.6, -0.4, 0]]];
const EYE = PATH.map(k => [k[0], k[1]]), AT = PATH.map(k => [k[0], k[2]]);
/** Camera, mood and load of the neighbour for both shots. */
export function view(t) {
  const eye = kfSmooth(t, EYE).map((v, i) => v + 0.05 * Math.sin(t * [0.57, 0.49, 0.51][i] + i * 2)), at = kfSmooth(t, AT), d = dist(eye, at);
  return { camera: { eye, at, fov: 34, aperture: d * 0.0070, focus: mix3(at, eye, 0.20), roll: 0.02 * Math.sin(t * 0.27 + 1), near: 0.1, far: 160 },
    params: { lose: 1, showB: smooth(149.2, 151.6, t), accent: 0.85, ill: kf(t, [[GROW, 0.86], [PULL + 1.5, 0.56], [CUE.lossBegins, 0.66], [CUE.atrophy + 1, 1]]), strain: kf(t, [[PULL + 1.5, 0], [161.7, 0.25], [CUE.lossBegins + 0.6, 0.8], [CUE.atrophy, 1]]), sprout: kf(t, [[GROW, 0], [LAND, TOUCH, 'linear'], [FULL, 1, 'linear']]) } };
}
export function layer(t, u, S) {
  const v = view(t); return { scene: S.unit, camera: v.camera,
    params: { ...v.params, pulseB: Math.max(message(t - PULL + 0.62), message(t - PULL + 0.62 - AGAIN)), contractB: Math.max(0.92 * tug(t - PULL - 0.12), 0.85 * tug(t - PULL - 0.12 - AGAIN)) } };
}
export const dive = (t, S) => S.unit.anchor('sproutTip');

/** Where the violet nerve bows out to the left on its way to the front fibre (0.4 along its last branch, measured in the scene): the one stretch of it that an upright picture shows free, until the lost nerve slides in front of it at 152.1. */
const BOW = [-0.011, 3.369, 2.564];
export const labels = [
  { text: 'A surviving neighbour', anchor: 'violetNerve', from: 149.8, to: 152.6, side: 'left', color: C.neighbour, tall: { anchor: BOW, to: 151.85 } },
  { text: 'New branches', anchor: 'newBranch', from: 153.1, to: 156.6, side: 'left', color: C.neighbour, tall: { from: 153.8 } },      // upright, the lost nerve still covers the new tip until then
];
export const hits = [
  { t: T0 + 0.1, s: 'swell', g: 0.3, dur: 3.0 },
  { t: GROW, s: 'grow', g: 0.5, pan: 0.15, dur: 4.2 }, { t: GROW + 1.4, s: 'grow', g: 0.28, pan: -0.3, dur: 2.8, pitch: 1.15 },
  ...[0, 1, 2, 3, 4, 5, 6].map(k => ({ t: LAND + k * (FULL - LAND) * TOUCH_STEP / (1 - TOUCH), s: k ? 'sparkle' : 'bind', g: k ? 0.26 - 0.02 * k : 0.55, pan: [0, -0.35, -0.3, 0.2, -0.1, 0.3, 0.1][k], pitch: 1 + 0.09 * k })),
  ...[0, AGAIN].flatMap((d, k) => [{ t: PULL - 0.62 + d, s: 'pulse', g: 0.45 - 0.1 * k, pan: 0.2, dur: 0.8 }, { t: PULL + 0.1 + d, s: 'contract', g: 0.6 - 0.1 * k, dur: 1.2 }]),
];
