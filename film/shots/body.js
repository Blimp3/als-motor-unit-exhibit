// Shot "body", 0 to 16.5 s. Before sunrise, on a still sheet of water, a person walks towards us. The sun comes up, the walk eases to a stop,
// the right hand rises, closes and opens. Then the skin clears from that hand outwards and shows the muscles, and under them the nerves.
import { shot, CUE } from '../timing.js';
import { WORLD, mixWorld } from '../palette.js';
import { kf, kfSmooth, clamp, smooth, smoother, lerp, rgb, mix3 } from '../../engine/math.js';
import { SKY, SKY0 } from '../scenes/body/form.js';
import { footfalls } from '../scenes/body/motion.js';
export const scenes = ['body'];
const STOP = 8.4;                                                        // both feet at rest
const RISE = [7.0, 8.85];                                                // the hand comes up during the last steps: it is clear of the caption when "Watch one hand close" begins, and waits there open

// ---- light: night, sunrise, and the deep blue inner world the next shot starts in ----------------
const NIGHT = { bgTop: '#070624', bgMid: '#2a1258', bgBot: '#6a1f5c', bgGlow: '#ff6a5a', bgGlowDir: [.34, .0, -1], bgGlowSize: 10, bgGlowAmt: .10, fogColor: '#2a1258', keyColor: '#ff9a6a', key: .55, keyDir: [.60, .30, -.74], rimAColor: '#7a6cff', rimA: .9, rimADir: [-.85, .35, -.40], rimBColor: '#5a58d8', rimB: .25, rimBDir: [-.45, .30, .84], sky: '#3a37a8', ground: '#5a1f5a', ambient: .30, softbox: .25, aoTint: '#1a0a40', exposure: .92, bloom: .60, vignette: .45, shadow: .9 };
const DAWN = { bgTop: '#15178a', bgMid: '#a42c8c', bgBot: '#ff8a4e', bgGlow: '#ffcf8e', bgGlowDir: [.34, .05, -1], bgGlowSize: 9, bgGlowAmt: .16, fogColor: '#a83288', keyColor: '#ffc188', key: 4.6, keyDir: [.84, .40, -.20], rimAColor: '#3fc4ff', rimA: 2.6, rimADir: [-.85, .30, -.42], rimBColor: '#ffc2d6', rimB: .85, rimBDir: [-.35, .34, .88], sky: '#7f80ff', ground: '#ff7a5e', ambient: .36, softbox: .55, aoTint: '#4a1260', exposure: 1.0, bloom: .60, vignette: .34, shadow: .88 };
const MORNING = { ...DAWN, bgTop: '#0f44b4', bgMid: '#4a46c4', bgBot: '#f08a86', bgGlow: '#ffd0b0', bgGlowAmt: .10, fogColor: '#5a50c8', keyColor: '#fff0dc', key: 2.9, keyDir: [.52, .46, .66], rimAColor: '#8fd8ff', rimA: 1.5, rimBColor: '#ff9fc0', rimB: 1.5, rimBDir: [.80, .10, -.55], sky: '#9fc0ff', ground: '#b88fd8', ambient: .40, bloom: .50, aoTint: '#5a2a4a' };
const INNER = { bgTop: '#06092e', bgMid: '#27268e', bgBot: '#6a2aa8', bgGlow: '#a45cff', bgGlowDir: [.2, .1, -1], bgGlowSize: 5, bgGlowAmt: .24, fogColor: '#27268e', keyColor: '#ffe4d8', key: 2.6, keyDir: [.60, .62, .30], rimAColor: '#46e0ff', rimA: 2.2, rimADir: [-.8, .25, -.6], rimBColor: '#ff5fb8', rimB: 1.4, rimBDir: [.75, .05, -.65], sky: '#6f8bff', ground: '#a24dff', ambient: .42, softbox: .55, aoTint: '#1b1560', exposure: 1.0, bloom: .62, vignette: .38, shadow: .8 };
const SUN = [[-.1, .10], [1.5, .22], [4.0, .75], [7.5, 1], [11.6, .95], [13.4, .30], [14.6, .0]];
function world(t) {
  const up = smooth(.6, 6.2, t), front = smooth(6.8, 9.6, t), inn = smooth(11.6, 14.8, t), w = mixWorld(mixWorld(mixWorld(NIGHT, DAWN, up), MORNING, front), INNER, inn), sun = kf(t, SUN);
  return { ...w, bgClouds: 0, bgHook: SKY, bgUniforms: { ...SKY0, uSun: sun, uMist: 1 - .8 * inn, uBokeh: .65 * smooth(9.5, 12.5, t), uSunDir: [lerp(.13, .33, smooth(4.6, 9, t)), lerp(-.012, .088, smooth(0, 9, t)), -1], uHorizon: mix3(mix3(rgb('#ff5a3a'), rgb('#ff9a48'), up), rgb('#ffa25e'), front), uLow: mix3(rgb('#c02a78'), rgb('#f04a78'), up), uHigh: mix3(rgb('#3a1c94'), rgb('#5a34c8'), front), uRidge: mix3(mix3(mix3(rgb('#180a3c'), rgb('#4a2390'), up), rgb('#3a35b0'), front), rgb('#1a1566'), inn) },
    fogDensity: .045, fogStart: 5, shadowRadius: lerp(1.9, 1.12, smooth(2.5, 6, t)), shadowBias: .004, aoRadius: .05, chroma: .3 };
}
const CLEAR = [[-.05, 0], [.12, .02], [.80, .33], [1.35, .53], [1.85, .69], [2.75, 1], [3.2, 1]].map(([d, v]) => [CUE.skinClears + d, v]);      // the skin clears quickly along the arm, then more slowly over the chest, so the muscles can be seen arriving
// ---- camera -------------------------------------------------------------------------------------
const EYE = [[-.1, [-.70, .30, 3.9]], [2.4, [-.78, .36, 3.9]], [5.2, [-1.05, .70, 3.75]], [7.8, [-1.17, 1.20, 3.02]], [9.6, [-.90, 1.37, 2.00]], [11.6, [-.78, 1.41, 1.72]], [13.2, [-.60, 1.40, 2.0]], [14.6, [-.40, 1.40, 2.45]], [16.5, [-.18, 1.40, 2.62]], [18.6, [-.05, 1.41, 2.68]]];
const AT = [[-.1, [-1.18, .66, 0]], [2.4, [-1.16, .66, 0]], [5.2, [-1.04, .77, 0]], [7.6, [-.52, 1.15, 0]], [9.6, [-.27, 1.345, .06]], [11.6, [-.26, 1.415, .13]], [13.2, [-.16, 1.40, .06]], [14.6, [-.04, 1.30, 0]], [16.5, [.02, 1.30, 0]], [18.6, [.02, 1.31, 0]]];
// An upright picture is narrow: the same walk with the person in the middle, above the title, and a little further away, so that the face and the whole raised hand fit side by side
const TALL_EYE = [[-.1, [-.70, .31, 3.90]], [2.4, [-.74, .36, 4.15]], [5.2, [-.90, .68, 4.95]], [7.4, [-1.05, 1.10, 4.10]], [9.6, [-.92, 1.38, 2.48]], [11.6, [-.86, 1.42, 2.32]], [13.2, [-.70, 1.42, 2.85]], [14.8, [-.47, 1.40, 3.32]], [16.2, [-.32, 1.40, 3.30]], [18.6, [-.05, 1.41, 2.80]]];
const TALL_AT = [[-.1, [-.486, .39, 0]], [2.4, [-.46, .41, 0]], [5.2, [-.36, .54, 0]], [7.4, [-.20, .98, 0]], [9.6, [-.16, 1.34, .06]], [11.6, [-.16, 1.39, .13]], [13.2, [-.12, 1.37, .06]], [14.8, [-.05, 1.28, 0]], [16.2, [-.04, 1.27, 0]], [18.6, [.02, 1.31, 0]]];
const FOV = [[-.1, 24], [5.2, 25], [7.8, 26], [9.6, 25.5], [11.2, 25], [11.9, 25], [13.4, 26], [16.5, 27]];
function camera(t, S) {
  const tall = S.body.tall; let eye = kfSmooth(t, EYE), at = kfSmooth(t, AT); if (tall > 0) { eye = mix3(eye, kfSmooth(t, TALL_EYE), tall); at = mix3(at, kfSmooth(t, TALL_AT), tall); }
  const d = Math.hypot(...eye.map((v, i) => v - at[i])), h = d * .0035, hand = S.body.anchor('handR'), chest = S.body.anchor('chest');
  return { eye: [eye[0] + h * Math.sin(t * .83), eye[1] + h * .8 * Math.sin(t * .61 + 1), eye[2] + h * Math.cos(t * .7)], at, fov: kf(t, FOV), aperture: kf(t, [[0, .012], [6, .018], [9.6, .0085], [16.5, .010]]), focus: mix3(chest, hand, smooth(9.2, 10.2, t) * (1 - smooth(12.6, 13.8, t))), roll: .012 * Math.sin(t * .4) };
}
export function layer(t, u, S) {
  const K = CUE, close = smooth(K.handStarts + .92, K.handClosed + .04, t) * (1 - smooth(K.handClosed + .45, K.handClosed + 1.7, t)), clear = kfSmooth(t, CLEAR);
  const cam = camera(t, S);
  return { scene: S.body, params: {
    walk: 1, lens: cam, stopAt: STOP, raise: lerp(smoother(...RISE, t), smooth(...RISE, t), .6), close: close * 1.0, yaw: lerp(0, -.10, smooth(7, 10, t)),
    skin: 1 - clear, sweep: 1, muscle: lerp(1, .30, smooth(14.5, 16.0, t)), nerve: smooth(13.4, 15.6, t), idle: .7 * smooth(14.6, 16.2, t), flex: .75 * close * smooth(12, 12.6, t),
    ground: 1, motes: lerp(.35, 1, smooth(1, 6, t)) * (1 - .35 * smooth(12, 15, t)), deep: mix3(mix3(rgb('#0c0628'), rgb('#4a1f7a'), smooth(.6, 6, t)), rgb('#0b0a3a'), smooth(11.6, 14.8, t)), world: world(t),
  }, camera: cam };
}
export const labels = [                                                   // each is complete for at least 1.5 s; the last two stay until the push into the head begins
  { text: 'Muscles', sub: 'pull on the bones', anchor: 'shoulderMuscle', from: 13.35, to: 15.33, side: 'right', tall: { anchor: 'chestMuscle' } },
  { text: 'Brain', anchor: 'brain', from: 15.0, to: 16.93, side: 'left' },
  { text: 'Nerves', sub: 'carry the message', anchor: (b, t) => { const p = b.anchor('plexus'); return [-p[0] * .8, p[1] + .012, p[2]]; }, from: 14.95, to: 16.93, side: 'right', dx: 230, dy: -110 },
];
const STEPS = footfalls(STOP, 20).filter(f => f.t > .6);                  // every foot that meets the water: a soft step, louder as the person comes nearer
export const hits = [
  { t: .7, s: 'heartbeat', g: .30 }, { t: 1.75, s: 'heartbeat', g: .26 },
  ...STEPS.map((f, i) => ({ t: f.t, s: 'step', g: .16 + .30 * smooth(1, 7, f.t) - (i === 0 ? .14 : 0), pan: -.08 * f.side, pitch: .82 + .05 * (i % 3) })),
  { t: CUE.title - .1, s: 'title', g: .42 }, { t: 5.0, s: 'swell', g: .26, dur: 3.0 },
  { t: RISE[0] + .45, s: 'whoosh', g: .22, dur: 1.5, pan: -.2, pitch: 1.25 }, { t: CUE.handStarts + 1.05, s: 'contract', g: .40, dur: 1.4, pan: -.2 }, { t: CUE.handClosed, s: 'heartbeat', g: .34, pan: -.15 },
  { t: CUE.skinClears - .05, s: 'sparkle', g: .42, pan: -.25 }, { t: CUE.skinClears, s: 'grow', g: .36, dur: 2.5 }, { t: 14.0, s: 'sparkle', g: .24, pan: .2, pitch: .8 },
  ...[14.5, 14.8, 15.1, 15.35, 15.6].map((t, i) => ({ t, s: 'node', g: .20, pan: [0, -.25, .25, -.35, .35][i], pitch: 1.15 - .06 * i })),      // the nerves light up from the head down
];
