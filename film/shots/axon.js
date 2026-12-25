// Shot "axon", 57.0 to 75.0 s (plus 1.5 s under the next iris). Two journeys through one cable, on two clocks, kept apart on purpose:
//   the message    gold pulses leap from node to node, pass us and are gone (57.0 to 63.6)
//   the supplies   only then we slip through the bare, quiet node: kinesin walks right with its load, to the muscle (67.4 to 72), then dynein walks left, home to the cell (72 to 74.5)
//   the message    while dynein still walks we drift out through the clearing sleeve. It closes to pale pearl, and the next pulse shows the way to the muscle (74.5 to 76.5)
// Right is always outward, to the muscle. Left is always home, to the cell body.
import { shot, CUE } from '../timing.js';
import { kfSmooth, kf, clamp, smooth, lerp, logLerp, sub, mul, mad, mix3, norm, len } from '../../engine/math.js';
import { toWorld } from '../scenes/axon/space.js';
import { hero } from '../scenes/axon/motors.js';
import { C } from '../palette.js';
export const scenes = ['axon'];
const T0 = shot('axon').start, OUT = 15.55, LEAVE = 3.4, BACK = 18.25;      // OUT: we start to leave the inside, LEAVE: how long that takes. BACK: the message lands on the node in front of us, just after "home"

// ---- signal: three pulses, one after another. [when it is at node `n`, n, nodes per second, from u, to u]. No gold at all while the cargo is the subject
const PULSES = [[CUE.axonPulse - T0, -2, 1.4, 1.2, 5.4], [CUE.axonPulse2 - T0, -1, 1.4, 3.9, 8.2], [BACK, 0, 1.6, BACK - .95, 99]];
const pulse = (u, i) => { const [u0, n, v, a, b] = PULSES[i]; return u < a || u > b ? -99 : n + (u - u0) * v; };
// ---- transport: 1 = healthy pace. The two walkers pass each other, back to back on one track, at MEET: "up to 40 centimetres a day" still belongs to kinesin, dynein's line is next
const MEET = 14.25, flow = u => 12.5 + 1.2 * (u - MEET), X0 = .4246;      // X0: the place on the track that we watch. The camera stands still there, so both can be seen to walk

// ---- camera, in the straight space of the scene
const EYE = [[-.2, [-14.6, 1.85, 5.6]], [2.0, [-11.4, 1.35, 4.9]], [4.4, [-7.1, 1.0, 3.8]], [5.7, [-3.35, .68, 2.62]], [6.7, [-1.12, .39, 1.56]], [7.4, [-.42, .20, .82]], [7.95, [-.15, .115, .46]], [8.6, [.05, .045, .260]], [9.6, [.24, .020, .235]], [10.7, [X0 - .024, -.030, .172]], [13.8, [X0 + .002, -.034, .166]], [16.2, [X0 - .004, -.034, .180]], [17.6, [X0 - .008, -.034, .182]]];
const AT = [[-.2, [-8.2, -.1, -.4]], [2.0, [-5.6, -.12, -.5]], [4.4, [-2.1, -.12, -.35]], [5.7, [-.12, -.05, -.06]], [6.7, [.03, -.01, 0]], [7.4, [.04, 0, .03]], [7.95, [.10, 0, .02]], [8.6, [.27, -.01, 0]], [9.6, [.375, -.025, 0]], [10.7, [X0 - .012, -.047, 0]], [13.8, [X0 + .002, -.049, 0]], [16.2, [X0 - .004, -.049, 0]], [17.6, [X0 - .006, -.049, 0]]];
/** From kinesin above the track down to dynein below it. "Up to 40 centimetres a day" (spoken until 72.03 s) is about kinesin, so the lens stays with it until then. */
const down = u => smooth(14.5, 16.2, u);
/** An upright picture is narrow: until then it goes a little way with kinesin, so that kinesin does not walk out of it. */
const follow = u => .010 * smooth(13.2, 14.8, u) * (1 - smooth(15.0, 16.4, u));
/** Where we stand once we are out: beside the hero node. Then we set off after the message, slowly, and the iris takes over. */
const STAND = [[18, [-.98, .46, 1.68]], [19.6, [-.70, .42, 1.58]]], AHEAD = [[18, [1.26, -.04, -.12]], [19.6, [2.0, -.24, -.12]]];
/** 0 to 1 with a soft start, an even middle and a soft end. a, b = share of the time spent on the start and on the end. */
const glide = (x, a, b) => { x = clamp(x); const f = (q, r) => q / 2 - r / (2 * Math.PI) * Math.sin(Math.PI * q / r), all = 1 - (a + b) / 2; return (x < a ? f(x, a) : x > 1 - b ? all - f(1 - x, b) : x - a / 2) / all; };
/** Eye and target. The way out is one even pull: the distance grows by the same share every moment, and the target moves along with it. It starts very softly and turns late, because dynein still has its line. */
function path(u, tall = 0) {
  const e = kfSmooth(u, EYE).slice(), a = kfSmooth(u, AT).slice(), k = glide((u - OUT) / LEAVE, .46, .34); e[1] -= .050 * down(u); a[1] -= .039 * down(u); if (tall > 0) for (const p of [e, a]) p[0] += tall * follow(u); if (k <= 0) return [e, a];      // slice(): kfSmooth hands out its own last key
  const E1 = kfSmooth(u, STAND), A1 = kfSmooth(u, AHEAD), v0 = sub(e, a), v1 = sub(E1, A1), d0 = len(v0), d1 = len(v1), d = logLerp(d0, d1, k), dir = norm(mix3(mul(v0, 1 / d0), mul(v1, 1 / d1), k)), at = mix3(a, A1, ((d - d0) / (d1 - d0)) ** 1.4); return [mad(at, dir, d), at];
}
export function camera(t, u, tall = 0) {
  const [e, a] = path(u, tall), away = smooth(OUT + 1.0, OUT + 2.4, u), d = len(sub(a, e)), h = d * .010, eye = toWorld([e[0] + h * Math.sin(u * .9), e[1] + h * .8 * Math.sin(u * .7 + 1), e[2] + h * Math.cos(u * .8)], t), at = toWorld(a, t);
  return { eye, at, fov: kf(u, [[0, 40], [5, 36], [8, 44], [10.4, 36], [OUT, 36], [OUT + 2.9, 38]]), near: logLerp(.05, .003, smooth(6, 7.9, u) * (1 - smooth(OUT + 1.0, OUT + 2.3, u))), far: 60, aperture: d * lerp(.0065, lerp(.013, .020, smooth(10.0, 11.2, u)), smooth(7.4, 9.2, u) * (1 - away)), focus: at, roll: .10 * (1 - smooth(0, 5, u)) - .05 * smooth(8, 10, u) * (1 - smooth(OUT, OUT + 2.4, u)) };
}
export function layer(t, u, S) {
  const ex = kfSmooth(u, EYE)[0], at = lerp(lerp(ex + 1.6 * (1 - smooth(3, 6, u)), .44, smooth(8.2, 9.6, u)), 0, smooth(4, 6, u) * (1 - smooth(8.2, 9.4, u)));
  return { scene: S.axon, camera: camera(t, u, S.axon.tall), params: {
    pulse: Math.max(pulse(u, 0), pulse(u, 2)), pulse2: pulse(u, 1), flow: flow(u), at, late: 1.2,      // late: the extra tracks start beyond the close-up
    inside: kf(u, [[6.5, 0], [7.6, .45], [8.1, .66], [8.9, 1], [OUT + .6, 1], [OUT + 1.1, .72], [OUT + 1.45, .67], [OUT + 1.9, .4], [OUT + 2.4, 0]]),
    glass: smooth(OUT + .95, OUT + 1.6, u) * kf(u, [[OUT + 1.9, 1], [OUT + 2.05, .45, 'linear'], [OUT + 2.7, 0, 'linear']]),      // the sleeve is clear while we pass it, then it closes again to pale pearl. What the eye sees of that lies between .45 and 0, so it gets the most time
  } };
}
/** The next iris opens where the message has gone: three nodes down the axon. Its edge then crosses the picture from right to left, not on all sides at once. */
export const dive = (t, S) => toWorld([13.8, 0, 0], t);

export const labels = [
  { text: 'Myelin', anchor: (s, t) => toWorld([-3.1, .42, .30], t), from: 59.3, to: 61.4, side: 'left' },
  { text: 'Node of Ranvier', anchor: 'node', from: 61.7, to: 63.62, side: 'right', dx: 70, dy: -185 },
  { text: 'Supplies travel here too', anchor: (s, t) => { const c = s.anchor('cargo'); return [c[0] - .028, c[1], c[2]]; }, from: 64.4, to: 66.4, side: 'right', dx: 170, dy: -190, tall: { from: 64.95, to: 66.95 } },      // how long the trip takes is said by the time note above it
  { text: 'Microtubule', anchor: 'tubule', from: 65.7, to: 67.65, side: 'right' },
  { text: 'Kinesin', sub: 'out to the muscle', anchor: 'kinesin', from: 67.4, to: 72.05, side: 'right', tall: { anchor: (s, t) => { const k = s.anchor('kinesin'); return [k[0], k[1] + .007 * smooth(70.5, 71.4, t), k[2]]; } }, get color() { return C.kinesin; } },
  { text: 'Dynein', sub: 'home to the cell body', anchor: 'dynein', from: 72.2, to: 74.25, side: 'left', tall: { dy: -215 }, get color() { return C.dynein; } },
];
// a tick at every node a pulse lands on (of the last pulse only the node in the picture), and one for every footstep while we are close
const nodes = PULSES.flatMap(([u0, n0, v, a, b], i) => [-2, -1, 0, 1, 2, 3].map(n => ({ u: u0 + (n - n0) / v, n, i })).filter(q => q.u > (i < 2 ? a + .1 : BACK - .1) && q.u < Math.min(b, i < 2 ? 6.9 : 18.7)).map(q => ({ t: T0 + q.u, s: 'node', g: .42 - .06 * Math.abs(q.n + 1), pan: clamp(.15 * q.n, -.5, .5), pitch: 1 + .06 * (q.n + 2) })));
const feet = []; for (let u = 9.4, k = Math.floor(hero.steps(flow(u))); u < 17; u += .01) { const q = Math.floor(hero.steps(flow(u))); if (q > k) { k = q; feet.push({ t: T0 + u + .10, s: 'step', g: .14 + .24 * smooth(10.2, 11.2, u) * (1 - smooth(16.0, 17.0, u)), pan: k & 1 ? .12 : -.12, pitch: k & 1 ? 1 : 1.12 }); } }
export const hits = [
  { t: T0 + .1, s: 'whoosh', g: .4, dur: 2 },
  { t: CUE.axonPulse - .35, s: 'pulse', g: .6, pan: -.35, dur: 2 }, { t: CUE.axonPulse2 - .3, s: 'pulse', g: .55, pan: -.2, dur: 1.8, pitch: 1.06 },
  ...nodes, { t: CUE.cutaway - .1, s: 'whoosh', g: .5, dur: 1.6 }, { t: CUE.cutaway + .7, s: 'drop', g: .35 }, { t: CUE.cutaway + 1.5, s: 'sparkle', g: .25 },
  ...feet, { t: T0 + OUT + .7, s: 'whoosh', g: .45, dur: 2.6 }, { t: T0 + BACK - .35, s: 'pulse', g: .6, pan: -.3, dur: 1.8 },
];
