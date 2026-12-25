// Shot "cord", 33.0 to 42.5 s (plus 1.6 s under the next iris). We fall onto the cut face of the cord and hang over the butterfly while it is named,
// its front wings light up, a gold signal comes down a pink fibre, and the camera closes in on one motor neuron.
import { shot, CUE } from '../timing.js';
import { kf, kfSmooth, span, smooth, ease, mix3 } from '../../engine/math.js';
export const scenes = ['cord'];
const T0 = shot('cord').start, GLOW = CUE.hornGlows - T0, END = shot('cord').dur;      // glow at u = 5.0, next shot starts at u = 9.5

const EYE = [[-1.2, [5.5, 10.9, 9.7]], [.1, [4.0, 9.0, 8.3]], [1.4, [2.7, 7.3, 7.05]], [2.8, [1.25, 6.5, 6.5]], [GLOW - .3, [.25, 5.7, 5.75]], [GLOW + 1.3, [-.35, 4.7, 5.0]], [7.7, [-1.30, 2.40, 3.24]], [END - .3, [-1.70, 1.08, 1.82]], [END + 2.4, [-1.74, .74, 1.36]]];
const AT = [[-1.2, [.5, -1.5, .10]], [.1, [.22, -.95, .15]], [1.4, [-.05, -.45, .22]], [2.8, [-.05, -.12, .28]], [GLOW - .3, [-.05, -.05, .32]], [GLOW + 1.3, [-.42, .0, .42]], [7.7, [-1.22, .02, .56]], [END - .3, [-1.44, .035, .55]], [END + 2.2, [-1.48, .045, .54]]];
const LENS = [[-.2, .26], [1.6, .16], [3.4, .09], [GLOW, .075], [6.7, .052], [8.3, .042], [END + .3, .032], [END + 2.2, .026]];
/** The glow starts briskly on its cue and settles softly. */
const wave = x => { const q = 1 - (1 - x) ** 1.7; return .45 * x * (2 - x) + .55 * q * q * (3 - 2 * q); };
/** The light cools just before the word "butterfly" (35.8 s), so the grey shape stands out from the white matter while both are named. The glow of the front horns stays an event of its own. Film seconds. */
const COOL = [34.8, 35.95];
/** Where the gold signal is: first run right after the glow, a second, smaller one while we are close. */
const RUNS = [[GLOW + .45, 2.25], [GLOW + 4.4, 2.2]], REPLY = [GLOW + 2.75, 3.4];      // REPLY: the hero answers, gold runs out along its own axon

/** The teal cell of the shot before stays lit on its own in the slice. Its light goes over into the glow of the horns, and is gone before the gold arrives. */
const STAR = u => 1 - .55 * smooth(GLOW, GLOW + 1.6, u) - .45 * smooth(GLOW + 1.6, GLOW + 2.5, u);

/** A key path with its corners rounded: the average of the path a moment before and after. No key can be felt as a bump. */
const glide = (u, K, w = .62) => { const p = [0, 0, 0]; let n = 0; for (let i = -4; i <= 4; i++) { const g = .5 + .5 * Math.cos(i * Math.PI / 5), q = kfSmooth(u + i * w / 4, K); n += g; for (let j = 0; j < 3; j++) p[j] += q[j] * g; } return p.map(v => v / n); };

export function camera(u, S) {
  const at = glide(u, AT), tall = S.cord.tall; let eye = glide(u, EYE); if (tall > 0) { const back = 1 + .28 * tall * (1 - smooth(4.4, 7.7, u)); eye = eye.map((v, i) => at[i] + (v - at[i]) * back); }      // an upright picture is narrow: stand further back, until both wings of the butterfly are in it
  const d = Math.hypot(eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]), h = d * .012;      // a slow hand-held float, scaled to the distance
  return { eye: [eye[0] + h * Math.sin(u * .9), eye[1] + h * .7 * Math.sin(u * .7 + 1), eye[2] + h * Math.cos(u * .8)], at, fov: kf(u, [[0, 36], [3.4, 33], [END, 31]]), aperture: kfSmooth(u, LENS), focus: mix3(at, S.cord.anchor('poolNeuron'), smooth(5.5, 8, u)), roll: .05 * (1 - smooth(0, 3.6, u)) - .03 * smooth(5.5, 9, u) };
}
export function layer(t, u, S) {
  // 0..1 travels, 1..1.2 is the landing; there the clock runs slower, for a longer afterglow
  const run = ([a, d]) => { const x = (u - a) / d, y = x > 1 ? 1 + (x - 1) * .6 : x; return y >= 0 && y <= 1.2 ? y : -1; }, up = Math.max(...RUNS.map(run));
  return { scene: S.cord, camera: camera(u, S), params: { reveal: .55 + .45 * ease.sine(span(u, .2, 2.8)), hornGlow: wave(span(u, GLOW - .12, GLOW + 1.8)), dusk: smooth(COOL[0], COOL[1], t), upperPulse: up, lowerPulse: run(REPLY), close: smooth(6.2, 8.8, u), star: STAR(u) } };
}
export const dive = (t, S) => S.cord.anchor('poolNeuron');

export const labels = [
  { text: 'Grey matter', anchor: 'dorsalHorn', from: 34.9, to: 37.5, side: 'right', dy: -190, dx: 60 },
  { text: 'White matter', anchor: [.42, .03, -1.20], from: 35.55, to: 37.5, side: 'left', dy: -150 },
  { text: 'Front horn', anchor: [-.90, .08, .80], from: CUE.hornGlows, to: 39.95, side: 'right' },
  { text: 'Lower motor neurons', anchor: 'poolNeuron', from: 39.75, to: 41.9, side: 'left', dy: -215, dx: 190 },
];
export const hits = [
  { t: T0 + .1, s: 'whoosh', g: .45, dur: 2.2 },
  { t: CUE.hornGlows, s: 'swell', g: .5, dur: 1.6 }, { t: CUE.hornGlows + .1, s: 'sparkle', g: .5, pan: -.2 },
  ...[.45, .75, 1.0, 1.3, 1.55, 1.8].map((d, i) => ({ t: CUE.hornGlows + d, s: 'node', g: .22, pan: i % 2 ? .35 : -.35, pitch: 1 + i * .09 })),
  { t: T0 + RUNS[0][0] + .5, s: 'pulse', g: .55, pan: -.3, dur: 1.6 }, { t: T0 + RUNS[0][0] + RUNS[0][1], s: 'synapse', g: .5, pan: -.1 },
  { t: T0 + REPLY[0] + .1, s: 'pulse', g: .4, pan: -.1, dur: 1.6, pitch: .84 }, { t: 41.2, s: 'whoosh', g: .3, dur: 1.6 }, { t: T0 + RUNS[1][0] + .6, s: 'pulse', g: .22, pan: -.2, dur: 1.4 },
];
