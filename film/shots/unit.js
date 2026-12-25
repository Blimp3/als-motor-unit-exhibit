// Shot "unit", 87.5 to 97.5 s (plus the next fade). What is one motor unit, and why does a muscle need many? Three beats, each on its words:
//   88.2  "One neuron and its muscle fibres form a motor unit": teal runs down one nerve, along its scattered fibres and out to their cut ends.
//   91.9  "It fires, and they contract as one": gold runs down that nerve only. Only its own fibres light and pull. The tendon moves a little.
//   95.2  "Many such units, together, close the hand": the violet neighbour shows its own fibres, then both fire and pull together. The tendon moves much further.
// The same violet nerve, seen from the same side, comes to help in the shot "rescue".
import { shot, CUE } from '../timing.js';
import { kfSmooth, dist, mix3, smooth } from '../../engine/math.js';
import { C } from '../palette.js';
import { message, tug } from '../scenes/unit.js';
export const scenes = ['unit'];
const T0 = shot('unit').start, FIRE = CUE.unitFires, PULL = CUE.unitContracts;
const OURS = [88.25, 90.7], NEXT = [94.35, 95.75];                     // our unit shows itself, then its neighbour: [the nerve begins to glow, the last cut end is marked]
const ALL = 95.55, HEAVE = ALL + PULL - FIRE;                           // the second message, to both nerves at once, and the pull that follows it ("together")

const EYE = [[T0 - 0.2, [-5.6, 4.4, 6.6]], [89.3, [-7.6, 5.0, 8.6]], [FIRE - 0.3, [-15.0, 5.7, 11.3]], [94.6, [-16.8, 6.0, 12.3]], [97.5, [-18.4, 6.5, 13.4]], [100, [-19.2, 6.8, 14.0]]];
const AT = [[T0 - 0.2, [-2.3, 1.7, 2.8]], [89.3, [-2.4, 1.3, 2.0]], [90.4, [-2.05, 0.42, 1.2]], [FIRE - 0.3, [-1.7, -0.45, 0.5]], [92.7, [-1.45, -0.85, 0.36]], [94.6, [-1.1, -1.0, 0.2]], [96.3, [-0.72, -0.82, 0.08]], [97.5, [-0.5, -0.71, 0]], [100, [-0.3, -0.7, 0]]];

export function layer(t, u, S) {
  const eye = kfSmooth(t, EYE).map((v, i) => v + 0.05 * Math.sin(t * [0.61, 0.47, 0.53][i] + i)), at = kfSmooth(t, AT), d = dist(eye, at), all = message(t - ALL);
  return { scene: S.unit, camera: { eye, at, fov: 34, aperture: d * 0.0065, focus: mix3(at, eye, 0.22), roll: 0.02 * Math.sin(t * 0.3), near: 0.1, far: 160 },
    params: { showA: smooth(...OURS, t), showB: smooth(...NEXT, t), team: 1, pulseA: Math.max(message(t - FIRE), all), pulseB: all, pulseC: message(t - ALL - 0.16), contractA: Math.max(tug(t - PULL), tug(t - HEAVE)), contractB: tug(t - HEAVE), contractC: tug(t - HEAVE - 0.16) } };
}
export const dive = (t, S) => S.unit.anchor('unitCentre');

export const labels = [
  { text: 'One motor neuron', anchor: 'tealNerve', from: 88.5, to: 91.2, side: 'left', color: C.nerve },
  { text: 'Its muscle fibres', anchor: 'tealFibre', from: 89.9, to: 93.4, side: 'left', color: C.nerve },
  { text: 'A neighbouring unit', anchor: 'neighbourUnit', from: 94.4, to: 97.3, side: 'right', color: C.neighbour },
];
export const hits = [
  { t: T0 + 0.1, s: 'whoosh', g: 0.35, dur: 2.4 },
  ...[[FIRE, PULL, 0], [ALL, HEAVE, 1]].flatMap(([a, b, k]) => [{ t: a - 0.05, s: 'pulse', g: 0.5, pan: -0.15, dur: 0.8 }, { t: a + 0.62, s: 'node', g: 0.35, pan: -0.2, pitch: 1 + 0.06 * k }, { t: a + 0.70, s: 'node', g: 0.25, pan: 0.2, pitch: 1.12 + 0.06 * k }, { t: b, s: 'contract', g: 0.6 + 0.2 * k, dur: 1.2 }]),
];
