// Shot "junction", 75.0 to 87.5 s (plus 1.2 s under the next fade). The pulse reaches the muscle: we follow it into one contact, down to the gap,
// watch the release and the crossing in slow motion, see the receptors open, and fly back out on the muscle's own golden wave.
import { shot, CUE } from '../timing.js';
import { kf, kfSmooth, clamp, span, smooth, ease, mix3, sub, len, lerp } from '../../engine/math.js';
export const scenes = ['junction'];
const T0 = shot('junction').start, at = c => c - T0, PULSE = at(CUE.pulseArrives), FUSE = at(CUE.vesiclesFuse), OPEN = at(CUE.receptorsOpen), FIRE = at(CUE.muscleFires), END = shot('junction').dur;

// Camera keys: time, eye, target. The way out of the axon runs on softly until the whole ending is seen, then distances shrink from 28 units to half a unit and grow again.
const KEYS = [
  [-0.2, [-8.8, 9.0, 18.2], [1.5, 0.9, -2.55]], [1.6, [-9.6, 9.2, 21.5], [1.5, 1.0, -2.6]], [PULSE + 0.3, [-6.2, 6.0, 14.5], [0.9, 0.7, -1.6]], [3.9, [-2.4, 2.5, 8.2], [0.1, 0.1, 0]],
  [4.75, [-1.62, 0.92, 3.75], [0.08, -0.20, 0]], [FUSE - 0.1, [-0.16, -0.17, 1.22], [0.06, -0.24, 0.24]], [6.25, [-0.03, -0.285, 0.86], [0.12, -0.27, 0.22]], [7.0, [-0.14, -0.335, 0.74], [0.12, -0.35, -0.06]], [7.9, [-0.12, -0.345, 0.56], [0.10, -0.42, -0.2]], [OPEN + 0.1, [-0.07, -0.325, 0.50], [0.09, -0.455, -0.16]], [9.35, [-0.08, -0.285, 0.58], [0.08, -0.50, -0.08]],
  [FIRE - 0.1, [-0.8, 0.35, 3.1], [0.05, -0.55, 0]], [11.3, [-5.6, 5.6, 13.5], [0.3, -0.6, -0.8]], [12.4, [-12.0, 12.2, 26.0], [1.2, -0.8, -2.6]], [END + 0.6, [-15.2, 14.6, 31.0], [1.6, -1.0, -3.0]], [END + 2.4, [-16.6, 15.6, 33.0], [1.7, -1.0, -3.2]],
];
const D = KEYS.map(k => [k[0], Math.log(len(sub(k[1], k[2])))]), DIR = KEYS.map(k => { const v = sub(k[1], k[2]), l = len(v); return [k[0], v.map(x => x / l)]; }), AT = KEYS.map(k => [k[0], k[2]]);
/** Distance runs on a logarithmic scale, so a dive through three orders of size feels even. */
export function camera(u) {
  const d = Math.exp(kfSmooth(u, D)), a = kfSmooth(u, AT), v = kfSmooth(u, DIR), l = len(v), sway = 0.012, eye = a.map((x, i) => x + d * (v[i] / l + sway * [Math.sin(u * 0.9), 0.7 * Math.sin(u * 0.7 + 1), 0][i]));
  return { d, cam: { eye, at: a, fov: kf(u, [[0, 36], [4, 34], [FUSE, 40], [9.6, 40], [11.4, 36]]), aperture: d * kf(u, [[0, 0.013], [3, 0.010], [4.2, 0.006], [FUSE, 0.0085], [9.5, 0.0085], [12, 0.012]]), roll: 0.05 * Math.sin(u * 0.5) * (1 - smooth(5, 6, u) + smooth(9.6, 11, u)), near: Math.min(0.05, d * 0.02), far: 220 } };
}
export function layer(t, u, S) {
  const { d, cam } = camera(u);
  return { scene: S.junction, camera: cam, params: {
    range: d, cut: kf(u, [[3.42, 0], [4.22, 0.30], [4.9, 1], [FIRE + 0.1, 1], [FIRE + 0.45, 0.34], [FIRE + 1.02, 0]]),   // the window grows once the pulse has reached the hero, and closes under the muscle's wave
    // arrive: the gold enters the nerve early, as soon as the iris is open, so the pulse of the shot before is not lost. From pulseArrives on it runs as it always did.
    arrive: span(u + 0.8 * (1 - smooth(0.1, PULSE, u)), 0.9, 4.1), release: kf(u, [[FUSE - 0.12, 0], [FUSE + 1.2, 0.46], [FUSE + 3.4, 1]]), bind: kf(u, [[FUSE + 1.7, 0], [OPEN - 0.15, 0.10], [OPEN + 1.1, 0.86], [OPEN + 2.0, 1]]),
    muscleFire: kf(u, [[OPEN + 0.95, 0], [FIRE + 0.1, 0.10], [FIRE + 0.6, 0.165], [FIRE + 1.1, 0.235], [FIRE + 1.6, 0.306], [FIRE + 2.1, 0.393], [FIRE + 2.6, 0.489], [FIRE + 4.5, 0.8]]), clear: smooth(FIRE + 0.5, FIRE + 2.2, u) * 0.85,
  } };
}
export const dive = (t, S) => S.junction.anchor('terminal');

export const labels = [
  { text: 'Nerve ending', anchor: 'terminal', from: 76.2, to: 78.6, side: 'right' },
  { text: 'Acetylcholine', anchor: 'molecule', from: 81.15, to: 83.1, side: 'left' },
  { text: 'Receptors', anchor: 'receptor', from: CUE.receptorsOpen - 0.35, to: 85.2, side: 'right' },
  { text: 'Muscle fibre', anchor: 'fibreHere', from: CUE.muscleFires + 0.4, to: 87.8, side: 'left', dx: -12, dy: 138, tall: { anchor: 'fibreFront', side: 'right', dx: 104, dy: -65 } },      // wide: the name hangs below its ring, on the open fibre between the nerve endings
];
export const hits = [
  { t: T0 + 0.1, s: 'whoosh', g: 0.4, dur: 1.8 },
  { t: T0 + 1.5, s: 'pulse', g: 0.55, pan: 0.2, dur: 1.8 }, { t: CUE.pulseArrives, s: 'node', g: 0.5, pan: 0.1 },
  ...[0.45, 0.62, 0.8, 0.95, 1.1].map((d, i) => ({ t: CUE.pulseArrives + d, s: 'node', g: 0.2, pan: [-0.4, 0.4, -0.2, 0.3, 0][i], pitch: 1.1 + i * 0.08 })),
  { t: T0 + 3.4, s: 'whoosh', g: 0.4, dur: 2.0 }, { t: CUE.vesiclesFuse, s: 'fuse', g: 0.6 },
  ...[0.12, 0.26, 0.43, 0.6, 0.82, 1.05].map((d, i) => ({ t: CUE.vesiclesFuse + d, s: 'fuse', g: 0.26, pan: i % 2 ? 0.45 : -0.45, pitch: 1.05 + 0.07 * i })), { t: CUE.vesiclesFuse + 0.5, s: 'shimmer', g: 0.35, dur: 2.6 },
  { t: CUE.receptorsOpen, s: 'bind', g: 0.55 }, ...[0.15, 0.3, 0.45, 0.62, 0.8].map((d, i) => ({ t: CUE.receptorsOpen + d, s: 'bind', g: 0.24, pan: i % 2 ? -0.4 : 0.4, pitch: 1 + 0.09 * i })),
  { t: CUE.muscleFires - 0.5, s: 'swell', g: 0.45, dur: 1.2 }, { t: CUE.muscleFires, s: 'impact', g: 0.5 }, { t: CUE.muscleFires + 0.1, s: 'whoosh', g: 0.5, dur: 1.8 }, { t: CUE.muscleFires + 0.4, s: 'sparkle', g: 0.3, pan: 0.3 },
];
