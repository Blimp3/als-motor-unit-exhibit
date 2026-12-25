// Shot "transport", 126.5 to 136.5 s (plus 1.4 s under the next iris). The same axon in the ill world: traffic slows on "slows" and queues into a jam
// on "stalls", and the wall bulges. On "the distant nerve ending" the lens draws straight back, out through the node: the swelling, and beside it sleeves that
// are still there. Then it only drifts, along the axon, which runs on into the distance: that far end, not the swelling, becomes the nerve ending of the next shot.
import { shot, CUE } from '../timing.js';
import { kfSmooth, kf, clamp, smooth, lerp, logLerp, add, mul, sub, len } from '../../engine/math.js';
import { toWorld, wallR } from '../scenes/axon/space.js';
export const scenes = ['axon'];
/** Spoken words (film/audio/voice.json): "slows" 129.18, "stalls" 130.08 to 130.73 (CUE.stall), "The distant nerve ending" 131.30, "What comes first is still unproven" 134.60 to 136.92. */
const T0 = shot('transport').start, STALL = CUE.stall - T0, SLOWS = 129.1 - T0, OUT = 131.3 - T0;

// The way out goes back along the line of sight, so nothing has to turn: the swelling stays in the middle and only gets smaller. All turning is slow and comes after it.
const EYE = [[-.2, [-.62, .050, .120]], [2.0, [-.50, .055, .150]], [3.7, [-.40, .070, .215]], [OUT - .1, [-.29, .085, .260]], [OUT + .8, [-.48, .17, .66]], [OUT + 1.8, [-1.28, .42, 1.62]], [7.5, [-2.00, .66, 2.20]], [8.6, [-1.60, .70, 2.30]], [10.0, [-.48, .68, 2.20]], [11.5, [1.05, .60, 1.95]]];
const AT = [[-.2, [.10, .0, -.01]], [2.0, [.06, -.005, 0]], [3.7, [.02, -.005, .02]], [OUT - .1, [.03, 0, .025]], [OUT + .8, [.10, .0, .02]], [OUT + 1.8, [.32, -.02, 0]], [7.5, [.78, -.04, -.02]], [8.6, [1.55, -.05, -.05]], [10.0, [3.35, -.05, -.10]], [11.5, [5.3, -.05, -.10]]];
/** Where along the axon the scene has its centre. The jam is drawn only while this stays below 1.6, so it waits until the wall has closed again and the swelling has left the picture. */
const place = u => 6.5 * smooth(9.15, 9.75, u);
/** Traffic pace falls from healthy to a crawl. Written as an integral so nothing ever jumps. */
const FAST = 4.5, SLOW = .5, BRAKE = STALL + .35 - SLOWS;                                     // steps are too small to see from here, so traffic runs fast until it jams
const flow = u => { const k = u - SLOWS, s = clamp(k, 0, BRAKE); return 20 + FAST * Math.min(k, 0) + FAST * s - (FAST - SLOW) * s * s / (2 * BRAKE) + SLOW * Math.max(0, k - BRAKE); };
/** The tracks that get past keep the healthy pace all the time: some cargo stalls, not all of it. */
const pass = u => 20 + FAST * (u - SLOWS);
/** How far the jam has built up. Cargo streams in at one pace, that pace falls on "slows", and on "stalls" nearly everything stands: only the last pieces still creep. */
const JAMMED = [[-.2, .03], [.8, .08], [1.6, .22], [SLOWS, .53], [SLOWS + .5, .68], [STALL, .80], [STALL + .4, .87], [4.7, .94], [OUT + .5, 1]];
/** How far the wall bulges, and how thin the rest of the axon gets. */
const swell = u => .08 + .87 * smooth(STALL + .4, OUT + 1.3, u), thin = u => .10 + .25 * smooth(OUT - .6, OUT + 2.9, u);
export function camera(t, u) {
  const e = kfSmooth(u, EYE), a = kfSmooth(u, AT), d = len(sub(a, e)), h = d * .012;
  return { eye: toWorld([e[0] + h * Math.sin(u * .8), e[1] + h * .8 * Math.sin(u * .63 + 1), e[2] + h * Math.cos(u * .7)], t), at: toWorld(a, t), fov: kf(u, [[0, 44], [OUT - .2, 42], [OUT + 2, 34]]), near: logLerp(.003, .04, smooth(OUT, OUT + 1.4, u)), far: 60, aperture: d * lerp(.0055, .005, smooth(OUT, OUT + 1.6, u)), focus: toWorld(add(mul(e, .32), mul(a, .68)), t), roll: -.06 + .06 * smooth(OUT, OUT + 2, u) };
}
export function layer(t, u, S) {
  return { scene: S.axon, camera: camera(t, u), params: {
    inside: kf(u, [[OUT - .4, 1], [OUT + .1, .68], [OUT + .8, .4], [OUT + 1.9, 0]]), flow: flow(u), pass: pass(u), at: place(u), look: lerp(-.36, -.12, smooth(0, 4.4, u)),
    stall: clamp(kfSmooth(u, JAMMED)), swell: swell(u), thin: thin(u), glass: smooth(OUT, OUT + 1.3, u) * (1 - smooth(7.6, 9.1, u)), ill: lerp(.75, 1, smooth(SLOWS, OUT, u)),
  } };
}
export const dive = (t, S) => S.axon.anchor('ahead');                                      // the next iris opens far down the axon (`at` + 1.4), not on the swelling

/** The point on the sleeve that "Myelin still there" shows: it travels with the camera, so it stays near the middle, also in the tall picture. */
const SLEEVE = [[134.4, 1.45], [135.2, 2.0], [136.0, 2.8], [136.8, 3.55]], NEAR = [[134.4, 1.1], [135.2, 1.75], [136.0, 2.65], [136.8, 3.45]], onSleeve = keys => (s, t) => toWorld([kfSmooth(t, keys), .36, .36], t);
/** A point on the wall of the swelling, on its outline as the lens sees it: x along the axon, a round it in degrees from the top. The front of the wall is an open window, there a ring would point at what lies behind. */
const onBulge = (x, a) => (s, t) => { const u = t - T0, r = wallR(x, { swell: swell(u), thin: thin(u) }), q = a * Math.PI / 180; return toWorld([x, r * Math.cos(q), r * Math.sin(q)], t); };
export const labels = [
  { text: 'Some cargo stalls', anchor: (s, t) => toWorld([-.06, .035, .10], t), from: 129.25, to: 131.2, side: 'right' },
  { text: 'Swelling', anchor: onBulge(.45, 60), from: 132.35, to: 134.3, side: 'left', dy: -56, tall: { anchor: onBulge(.36, 38), from: 132.5, to: 134.45, dy: 56 } },      // upright, this part of the outline is in the picture a little later
  { text: 'Myelin still there', anchor: onSleeve(SLEEVE), from: 134.5, to: 136.5, side: 'right', dx: 60, dy: -110, tall: { anchor: onSleeve(NEAR) } },
];
export const hits = [
  { t: T0 + .1, s: 'whoosh', g: .35, dur: 1.8 }, ...[.5, .95, 1.4, 1.85, 2.3, 2.75, 3.3, 4.0].map((d, i) => ({ t: T0 + d, s: 'step', g: .2 - .012 * i, pan: i % 2 ? .2 : -.2, pitch: 1 - .035 * i })),      // the walkers, slower on "slows"
  { t: T0 + SLOWS, s: 'stall', g: .65, dur: 2.2 }, { t: CUE.stall + .25, s: 'clump', g: .3, pan: .2 }, { t: CUE.stall + .9, s: 'clump', g: .35, pan: -.15, pitch: .9 }, { t: CUE.stall + 1.9, s: 'contract', g: .3, dur: 1.6 },
  { t: T0 + OUT, s: 'whoosh', g: .45, dur: 2.0 }, { t: CUE.starve + .6, s: 'fade', g: .4, dur: 2.4 },      // out of the jam, then only a slow drift: no new sound under "What comes first is still unproven"
];
