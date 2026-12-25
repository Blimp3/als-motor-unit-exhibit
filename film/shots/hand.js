// Shot "hand", 97.5 to 102 s: the pay-off. The whole open hand, palm to us. The gold message arrives through the forearm, the muscles light and pull, and the hand closes completely.
// Shot "return" repeats this framing (view) with the weakened hand, so that both can be compared at a glance.
import { shot, CUE } from '../timing.js';
import { kfSmooth, clamp, smooth, smoother, span, rgb, mix3, add, lerp } from '../../engine/math.js';
import { SKY, SKY0 } from '../scenes/body/form.js';
export const scenes = ['body'];
const T0 = shot('hand').start, GO = CUE.handCloses;

export const WORLD_HAND = { bgTop: '#06185c', bgMid: '#0c3f9e', bgBot: '#3c1c96', bgGlow: '#ff4aa0', bgGlowDir: [.05, -.16, -1], bgGlowSize: 16, bgGlowAmt: .34, bgClouds: 0, bgHook: SKY, fogColor: '#1c2f9a', keyColor: '#fff0e2', key: 2.1, keyDir: [-.72, .58, .34], rimAColor: '#3fe4ff', rimA: 2.4, rimADir: [-.85, .20, -.50], rimBColor: '#ff6fc0', rimB: 1.7, rimBDir: [.80, .15, -.58],
  sky: '#86a8ff', ground: '#c04cff', ambient: .30, softbox: .5, aoTint: '#2a0a48', exposure: 1.0, bloom: .62, vignette: .42, shadow: .8, fogDensity: 6.5, shadowRadius: .40, aoRadius: .014 };
export const DISCS = { ...SKY0, uSun: 0, uMist: 0, uBokeh: 1.1, uHorizon: rgb('#ffb465'), uLow: rgb('#ff78c2'), uHigh: rgb('#4a3cf0') };                                  // far lights, out of focus
/** seconds, eye and target seen from the middle of the hand. The camera keeps off until the fingers have begun to close (GO is second 1.1), then it moves in with them. */
const EYE = [[-.4, [.262, -.092, .615]], [.6, [.260, -.088, .612]], [1.6, [.252, -.074, .592]], [2.7, [.225, -.046, .500]], [4.5, [.150, -.010, .432]], [6.6, [.095, .004, .425]]];
const BEATS = [GO + .95, GO + 1.80, GO + 2.65];                          // the fist tightens on the closing and then on both heartbeats: each time a new gold message has just arrived
const AT = [[-.4, [.040, -.030, 0]], [.6, [.040, -.030, 0]], [1.6, [.037, -.034, 0]], [2.7, [.033, -.045, 0]], [4.5, [.030, -.048, 0]], [6.6, [.030, -.047, 0]]];
/** The framing of the open and closing hand at second u, seen from the middle of the hand: { eye, at, fov, roll }. tall 0..1: in an upright picture the hand stands in the middle and a little further away. */
export const view = (u, tall = 0) => { const e = kfSmooth(u, EYE), at = add(kfSmooth(u, AT), [-.028 * tall, 0, 0]), eye = [e[0] + .003 * Math.sin(u * 1.1) - .028 * tall, e[1] + .002 * Math.sin(u * .8 + 1), e[2]]; return { eye: at.map((v, i) => v + (eye[i] - v) * (1 + .22 * tall)), at, fov: 26, roll: .02 - .012 * u }; };
export function layer(t, u, S) {
  const B = S.body, h = B.anchor('handR'), { eye, at, fov, roll } = view(u, B.tall), grip = lerp(smoother(GO, GO + 1.08, t), smooth(GO, GO + 1.08, t), .5), beat = BEATS.reduce((a, b) => a + Math.exp(-(((t - b) / (t < b ? .13 : .30)) ** 2)), 0), squeeze = .07 * beat * smooth(GO + .5, GO + .9, t);
  const again = BEATS.slice(1).map(b => span(t, b - .85, b + .135)).find(q => q > 0 && q < 1), arrive = again ? lerp(.30, 1.13, again) : lerp(.42, 1.04, smooth(T0 - .3, GO + .16, t)) + .09 * smooth(GO - .06, GO + .22, t);          // 1 = in the palm; the light has faded out there by 1.12
  const flex = smooth(GO - .16, GO + .16, t) * (.80 + .50 * beat);
  const gold = mix3(B.anchor('elbowR'), h, clamp((arrive - .42) / .58)), lit = again ? Math.sin(Math.PI * clamp(again * 1.107)) * .8 : 1 - smooth(GO + .1, GO + .7, t);                                                      // the message itself lights the arm it runs through
  const lens = { focus: add(h, [.01, -.01, .025]), aperture: .0042 };
  return { scene: B, params: {
    walk: 0, lens, raise: 1, close: grip + squeeze, yaw: -.10, skin: 0, muscle: 1, nerve: 1, armOnly: 1, armNerves: 1, dimOther: 1, idle: .25, lower: arrive > 1.12 ? -1 : arrive, flex, motes: .9 + .8 * beat, shell: lerp(.95, .50, grip), bones: lerp(.55, .75, grip), flesh: 1.1 * smooth(GO, GO + .9, t), veil: smooth(GO + .05, GO + .85, t),
    world: { ...WORLD_HAND, bgUniforms: DISCS, fogStart: Math.hypot(...eye) + .06, points: [{ pos: add(h, [.02, -.01, .05]), color: '#ffa888', power: .50 * flex, radius: .20 }, { pos: add(h, [.03, -.17, .05]), color: '#ff9078', power: .6 * flex, radius: .22 }, { pos: add(gold, [.01, 0, .03]), color: '#ffc04a', power: 1.3 * lit, radius: .16 }], shadowCenter: [h[0] + .03, h[1] - .08, h[2]] },
  }, camera: { eye: add(h, eye), at: add(h, at), fov, ...lens, roll, near: .02, far: Math.hypot(...eye) + lerp(.068, .15, smooth(GO + 2.0, GO + 3.1, t)) } };
}
export const labels = [
  { text: 'Thumb muscles', anchor: b => add(b.anchor('thumbMuscles'), [.019, -.012, .004]), from: GO + .95, to: 101.5, side: 'right', tall: { side: 'left', dx: 250, dy: 130 } },
  { text: 'Forearm muscles', sub: 'curl the fingers through long tendons', anchor: b => add(mix3(b.anchor('wristR'), b.anchor('elbowR'), .24), [.014, 0, .002]), from: GO + 1.05, to: 101.7, side: 'left', tall: { dx: 250 } },
];
export const hits = [
  { t: T0 + .05, s: 'pulse', g: .45, pan: -.05, dur: GO - T0, pitch: .9 }, ...[.3, .55, .8].map((d, i) => ({ t: T0 + d, s: 'node', g: .26 + .05 * i, pan: .1 - .1 * i, pitch: 1 + .08 * i })),
  { t: GO - .02, s: 'synapse', g: .45, pan: -.12 }, { t: GO, s: 'contract', g: .80, dur: 1.5, pan: -.1 }, { t: BEATS[0], s: 'impact', g: .55, pan: -.1 }, { t: BEATS[0] + .06, s: 'sparkle', g: .40, pan: -.05 }, { t: BEATS[1] - .05, s: 'heartbeat', g: .34 }, { t: BEATS[2] - .05, s: 'heartbeat', g: .30 }, ...BEATS.slice(1).map(b => ({ t: b - .8, s: 'pulse', g: .24, pan: -.05, dur: .8, pitch: 1.0 })),
];
