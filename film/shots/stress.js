// Shot "stress", 102 to 126.5 s (valid 101.9 to 128.5). The turning point: the same cell, colder light. The membrane clears, we glide in to the nucleus.
// Everything around steps back while we follow one group of TDP-43: out through a pore, together, from pale blue to red, into the first knot. Then the cell
// comes back, mitochondria falter, and the camera eases out as the support cells react, and turns towards the axon.
import { shot, CUE } from '../timing.js';
import { kf, kfSmooth, smooth, span, ease, dist, lerp, add, sub, norm, dot, clamp } from '../../engine/math.js';
import { DIM, GROUP, MEMBERS, memberAt } from '../scenes/neuron/layout.js';
export const scenes = ['neuron'];
const T0 = shot('stress').start, END = shot('stress').end, { turn: TURN, mitoFail: MITO, gliaReact: GLIA } = CUE;
/** The followed group keeps to the spoken words (film/audio/voice.json): "TDP-43" 112.60, "goes missing from the nucleus" 113.96 to 115.6, "clumps" 115.96, "outside it" 116.39 to 117.11. */
const NAME = 112.60, LEAVES = CUE.tdpLeaves, CLUMPS = CUE.clumps;

// ---- camera (film seconds). The upper left stays calm for the section title until 106.5 and for the small notes until 122
const EYE = [[T0 - .2, [-4.6, 1.2, 19.4]], [106.2, [-2.4, 1.5, 16.0]], [108.6, [.5, 1.0, 7.4]], [110.8, [.42, .50, 3.0]], [NAME, [.52, .20, 2.50]], [LEAVES + .4, [.74, .00, 2.10]], [CLUMPS + .7, [.92, -.14, 1.98]], [119.0, [1.14, -.20, 2.02]], [MITO - .1, [1.30, .02, 1.84]], [MITO + 1.5, [1.42, .34, 2.0]], [GLIA + 1.0, [2.3, .7, 5.2]], [125.4, [3.6, .9, 10.6]], [END + .4, [4.6, .8, 11.6]], [END + 2.2, [6.0, .5, 9.6]]];
const AT = [[T0 - .2, [-2.7, 2.0, 0]], [106.2, [-1.7, 1.1, 0]], [108.6, [.0, .15, 0]], [110.8, [.02, -.02, .1]], [NAME, [-.08, -.12, .26]], [LEAVES - .35, [-.07, -.21, .35]], [LEAVES + .8, [.23, -.29, .43]], [CLUMPS + .6, [.42, -.46, .55]], [119.0, [.50, -.46, .55]], [MITO - .1, [.80, -.06, .42]], [MITO + 1.5, [.94, .12, .36]], [GLIA + 1.0, [1.0, .05, .2]], [125.4, [1.5, -.15, 0]], [END + .4, [2.8, -.2, 0]], [END + 2.2, [5.0, -.3, 0]]];
const FOCUS = [[T0 - .2, 18.6], [106.2, 15.2], [108.6, 6.5], [110.8, 2.35], [NAME, 1.95], [LEAVES + .4, 1.70], [CLUMPS + .7, 1.50], [119.0, 1.50], [MITO - .1, 1.42], [MITO + 1.5, 1.60], [GLIA + 1.0, 4.4], [125.4, 10.4], [END + 2.2, 9.6]];

/** The group: it shows itself while the nucleus settles, slips out on "goes missing from the nucleus", and gathers and turns red on "clumps". */
const OUT = [LEAVES - .55, CLUMPS - .1], followed = t => ({ group: smooth(110.7, 112.4, t), groupOut: span(t, ...OUT), knot: ease.sine(span(t, CLUMPS - .45, CLUMPS + 1.0)), clump: ease.sine(span(t, CLUMPS + .5, 120.4)) });
/** How far its neighbours step back. They are all there again before the mitochondria are named. */
const calm = t => smooth(110.9, 112.6, t) * (1 - smooth(117.6, 119.9, t));

export function camera(t, S) {
  const eye = kfSmooth(t, EYE), at = kfSmooth(t, AT), d = dist(eye, at), h = d * .008, e = [eye[0] + h * Math.sin(t * .8), eye[1] + h * .7 * Math.sin(t * .63 + 1), eye[2] + h * Math.cos(t * .71)];
  const k = S ? smooth(111.4, 112.7, t) * (1 - smooth(118.8, 120.4, t)) : 0, own = kfSmooth(t, FOCUS), focus = k > 0 ? lerp(own, dot(sub(S.neuron.anchor('tdpGroup'), e), norm(sub(at, e))) - .02, k) : own;      // sharp on the group, wherever it is
  return { eye: e, at, fov: kf(t, [[T0, 35], [108.6, 36], [LEAVES, 40], [MITO, 38], [END, 36]]), aperture: kf(t, [[T0, .2], [106.2, .15], [108.6, .07], [110.8, .026], [NAME, .036], [118.8, .036], [MITO, .024], [MITO + 1.5, .024], [GLIA + 1, .06], [125.4, .13], [END + 2, .1]]), focus, roll: .035 * Math.sin((t - T0) * .3), reach: d };
}
export function layer(t, u, S) {
  const cam = camera(t, S), inside = smooth(107.6, 110.6, t) * (1 - smooth(GLIA - .1, GLIA + 1.8, t));
  return { scene: S.neuron, camera: cam, params: {
    world: ease.sine(span(t, TURN - .3, 105.8)), sick: kf(t, [[TURN, 0], [106.5, .3], [CLUMPS, .5], [MITO, .68], [END, .9]]), synapse: .35 * (1 - .75 * smooth(TURN, 107, t)), inside, reach: cam.reach,
    open: smooth(106.7, 110.2, t) * (1 - smooth(GLIA + .5, 125.6, t)), ...followed(t), calm: calm(t), tdpOut: ease.sine(span(t, LEAVES + .5, 119.6)), mitoFail: ease.sine(span(t, MITO - .15, GLIA + .8)), glia: ease.sine(span(t, GLIA - .7, 126.0)),
  } };
}
export const dive = (t, S) => S.neuron.anchor('axonStart');

/** Upright, only the near arm of this support cell is in the frame at first: the ring starts there and follows the arm to the body. */
const onArm = (s, t) => add(s.anchor('microglia'), [kf(t, [[124.6, -1.1], [125.2, -.85], [126.0, -.55], [126.8, -.4]]), kf(t, [[124.6, .18], [126.0, .08], [126.8, .02]]), 0]);
/** The protein that leads the group: first through the pore, and later the heart of the clump. Every ring for TDP-43 follows it, with the small tremble that the shader gives it (scenes/neuron/proteins.js). */
const LEADER = MEMBERS[0], leader = (s, t) => {
  const { groupOut, knot, clump } = followed(t), a = clamp(groupOut * (1 + GROUP.late)), g = .013 * (1 - .88 * smooth(0, 1 - GROUP.lateKnot, knot)) * (1 - .75 * Math.exp(-(((a - .5) * 7) ** 2))), sd = LEADER.r * 61, w = (f, p, F, P) => g * (Math.sin(t * f + p) + .5 * Math.sin(t * F + P));
  return add(DIM.nucleus.c, add(memberAt(LEADER, groupOut, knot, clump), [w(1.1, sd, 2.7, sd * 1.7), w(.9, sd * 1.3, 2.3, sd * 2.1), w(1.3, sd * .7, 2.9, sd * 1.1)]));
};
export const labels = [
  { text: 'Nucleus', anchor: [-.26, .53, .47], from: 109.6, to: 112.05, side: 'left', dy: -40, dx: 130 },
  // The name stands on the left while the protein is in the nucleus. On "goes missing" it changes to the right, the side it leaves to, and only there it says "lost". The ring stays on the same protein. What tissue shows is less TDP-43 in the nucleus, not the journey.
  { text: 'TDP-43', anchor: leader, from: NAME - .65, to: LEAVES - .02, side: 'left', dx: 60, dy: 150 },
  { text: 'TDP-43', sub: 'lost from the nucleus', anchor: leader, from: LEAVES, to: CLUMPS, side: 'right', dx: 225, dy: 46, tall: { side: 'left', dx: 60, dy: 228 } },      // upright, there is no room on the right: one line lower on the left, clear of the group
  { text: 'TDP-43 clumps', anchor: leader, from: CLUMPS + .45, to: MITO - 1.0, side: 'right', dx: 225, dy: 46, tall: { side: 'left', dx: 130, dy: 190, to: 119.1 } },      // upright, the clump then moves to the left edge, where the name would have to jump aside
  { text: 'Mitochondria', sub: 'swelling, faltering', anchor: 'mito', from: MITO + .1, to: GLIA + .5, side: 'right', dx: 190, dy: -30 },
  { text: 'Support cells', sub: 'reacting', anchor: 'microglia', from: GLIA + 1.4, to: END - .1, side: 'right', dx: 90, dy: 96, tall: { anchor: onArm, from: 124.6, to: 126.6 } },
];
export const hits = [
  { t: TURN, s: 'drop', g: .7, dur: 3 }, { t: TURN + .2, s: 'fade', g: .35, dur: 2.5 }, { t: 106.6, s: 'whoosh', g: .4, dur: 3.4 }, { t: 108.6, s: 'shimmer', g: .25, dur: 2 }, { t: 111.7, s: 'shimmer', g: .14, dur: 1.2 },
  ...[0, .16, .30, .43, .56, .68, .80, .92, 1.05].map((d, i) => ({ t: OUT[0] + (d + .55) / 2.06 * (OUT[1] - OUT[0]), s: 'bind', g: .16, pan: [.1, 0, .2, .05, .15][i % 5], pitch: 1.2 - i * .035 })),      // one tick for each that slips through the pore
  ...[.2, .75, 1.45, 2.25, 3.0, 3.8].map((d, i) => ({ t: CLUMPS + d, s: 'clump', g: .34 + .03 * i, pan: [.15, .2, .1, .25, -.1, .1][i], pitch: 1 - i * .04 })),
  { t: MITO, s: 'fade', g: .5, dur: 1.8 }, { t: MITO + .5, s: 'twitch', g: .3, pan: .3 }, { t: MITO + 1.2, s: 'twitch', g: .24, pan: -.2 }, { t: GLIA, s: 'whoosh', g: .3, dur: 2.6 }, { t: GLIA + .3, s: 'grow', g: .35, dur: 2.6 },
];
