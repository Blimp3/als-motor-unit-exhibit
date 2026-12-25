// Shot "withdraw", 136.5 to 148.5 s (plus 1.3 s under the next fade). The far end of the axon, at the muscle, in the ill world: it comes nearer out of the
// distance and is named. Then the ending quietly lets go and draws back,
// leaving an empty gutter: its old outline shows only while it draws back. A last flicker comes down the nerve and stops short. The muscle waits, full-sized and able.
import { shot, CUE } from '../timing.js';
import { kf, kfSmooth, smooth, span, add, sub, len } from '../../engine/math.js';
import { bend } from '../scenes/junction/layout.js';
export const scenes = ['junction'];
const T0 = shot('withdraw').start, GO = CUE.letGo - T0, CALL = CUE.unanswered - T0, END = shot('withdraw').dur;

/** How far the ending has drawn back. */
const back = u => kfSmooth(u, [[GO - 0.3, 0], [GO + 0.45, 0.17], [GO + 1.3, 0.34], [GO + 2.7, 0.60], [CALL - 0.4, 0.93], [CALL + 1.4, 1]]);
const EYE = [[-0.2, [-8.6, 6.6, 13.4]], [GO, [-6.8, 5.0, 10.6]], [4.6, [-5.3, 3.9, 8.6]], [CALL, [-4.3, 3.5, 7.7]], [9.6, [-4.5, 4.1, 8.9]], [END + 0.4, [-7.0, 6.9, 15.0]], [END + 2.4, [-8.0, 7.9, 17.4]]];
const AT = [[-0.2, [0.4, 0.5, -1.2]], [GO, [0.3, 0.35, -0.9]], [4.6, [0.5, 0.05, -1.1]], [CALL, [0.9, 0.62, -2.1]], [9.6, [0.9, 0.42, -2.0]], [END + 0.4, [0.6, -0.7, -1.4]], [END + 2.4, [0.5, -1.0, -1.2]]];
export function layer(t, u, S) {
  const eye = kfSmooth(u, EYE).map((v, i) => v + 0.09 * Math.sin(u * [0.6, 0.5, 0.45][i] + i)), at = kfSmooth(u, AT), d = len(sub(eye, at));
  return { scene: S.junction,
    camera: { eye, at, fov: 36, aperture: d * 0.0075, roll: -0.03 + 0.03 * Math.sin(u * 0.3), near: 0.05, far: 220 },
    params: { range: d * 1.25, ill: 1, sick: kf(u, [[0, 0.35], [GO, 0.5], [5, 0.95], [END, 1]]), retract: back(u), unanswered: span(u, CALL - 0.75, CALL + 2.5), ghost: 0.55 * (1 - smooth(GO + 1.3, GO + 3.9, u)) },
  };
}
export const dive = (t, S) => S.junction.anchor('emptyGutter');

export const labels = [
  { text: 'Nerve ending', sub: 'far away, at the muscle', anchor: (s, t) => add(s.anchor('retractedTip'), [0, 0.75 - 1.1 * back(t - T0), 0]), from: 137.0, to: 139.6, side: 'right', dx: 230, dy: -270 },
  { text: 'Lost contact', anchor: 'emptyGutter', from: 140.9, to: 143.6, side: 'left' },
  { text: 'Muscle fibre', sub: 'can still contract', anchor: 'restingFibre', from: 145.1, to: 148.2, side: 'right', tall: { anchor: bend(0.4, 0.02, 2.3), from: 146.35, to: 148.45 } },      // upright, the bare fibre comes into the frame only as we draw back
];
export const hits = [
  { t: T0 + 0.1, s: 'whoosh', g: 0.25, dur: 2.0 },
  { t: CUE.letGo, s: 'release', g: 0.5, pan: -0.1 }, { t: CUE.letGo + 0.9, s: 'release', g: 0.28, pan: -0.4, pitch: 0.92 }, { t: CUE.letGo + 1.7, s: 'release', g: 0.28, pan: 0.4, pitch: 0.86 }, { t: CUE.letGo + 2.2, s: 'fade', g: 0.4, dur: 2.6 },
  { t: CUE.unanswered - 0.5, s: 'pulse', g: 0.22, pan: 0.2, dur: 1.0, pitch: 0.85 }, { t: CUE.unanswered + 0.35, s: 'twitch', g: 0.2, pan: 0.1 }, { t: CUE.unanswered + 0.9, s: 'fade', g: 0.35, dur: 2.2 },
];
