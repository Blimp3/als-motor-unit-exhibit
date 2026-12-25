// Shot "return", 172.5 to 206 s. Out of the cell and back to the person, standing on the same still water as in the opening.
//   172.5  the same open hand as in shot "hand": same side, same size, same framing, but it is night and the muscles of the thumb side are thin
//   174.1  one message arrives. The fingers move part of the way, stop there, hold, and sink back while the hand goes quiet (regionsDim)
//   178.0  the arm sinks and we draw back to the whole person; the other regions follow
//   181.0  head and neck: a message starts, slows and goes out on its way down, and the pink pathway fades with it (upperToo)
//   186.0  "the person is still here": skin returns, the head comes up, the sun rises behind them (stillHere)
//   189.2  the glass opens once more. Five rose rings stand still along the chain, one per place where research looks for a way in (wayIn).
//          They mark, they do not mend: every nerve that has gone quiet stays quiet
//   195.1  the rings and their names go. For about a second the glass figure stands alone, its nerves as quiet as before: nothing has been mended
//   196.4  skin and clothes come in evenly, everywhere at once, and stay. The person lifts the face and turns it to the light. The left side stays free for the end card
import { CUE, DURATION } from '../timing.js';
import { WORLD, C, mixWorld } from '../palette.js';
import { kf, kfSmooth, clamp, lerp, smooth, smoother, gate, add, sub, dot, mul, rgb, mix3, dist, span } from '../../engine/math.js';
import { SKY, SKY0 } from '../scenes/body/form.js';
import { basis } from '../camera.js';
import { WORLD_HAND, DISCS, view } from './hand.js';
export const scenes = ['body'];

const BACK = CUE.bodyBack, DIM = CUE.regionsDim, UP = CUE.upperToo, HERE = CUE.stillHere, IN = CUE.wayIn, CARD = CUE.endCard;
// ---- the weak hand: the same gesture as in shot "hand", which does not get all the way. Digits: thumb, index, middle, ring, little; 0 open, 1 closed ---
const SPEECH = 179.40, MOVE = 174.95, SINK = 177.5, ARM = 177.95, FAR = [177.75, 180.9], EDGE = 1.15;
const SOFT = [.05, .03, .05, .08, .12], REACH = [.36, .38, .46, .52, .57], REST = [.20, 0, .04, .19, .33], LAG = [.16, .20, .12, .06, 0];
const digits = t => SOFT.map((o, i) => { const a = smoother(MOVE + LAG[i], MOVE + 1.15 + LAG[i], t), tire = 1 - .07 * smooth(MOVE + 1.4, SINK, t), b = smoother(SINK - .1 + LAG[i] * .6, SINK + 1.5, t); return lerp(lerp(o, REACH[i] * tire, a), REST[i], b); });
/** Seconds travelled after x seconds, when the speed rises softly to 1 within EDGE seconds. */
const glide = x => { const q = clamp(x / EDGE); return EDGE * q * q * q * (1 - q / 2) + Math.max(0, x - EDGE); };
/** How far the camera has drawn back from the hand to the person, 0..1, even in zoom: the distance grows about 5 times. It starts and stops softly and keeps one speed in between, so the head is in the picture when the voice says "speech" (179.4 s). */
const away = t => { const T = FAR[1] - FAR[0] - EDGE, s = (glide(t - FAR[0]) - glide(t - FAR[0] - T)) / T; return (3.4 ** s - 1) / 2.4; };
/** The middle of the raised hand just before the arm sinks. The camera draws back from here and does not follow the falling hand, so the face comes into view. */
const RAISED = [-.3684, 1.5326, .2799];
// ---- light ---------------------------------------------------------------------------------------
const NIGHT = { ...WORLD.ill, bgTop: '#04061f', bgMid: '#1b1c68', bgBot: '#5a2494', bgGlow: '#8a4ad0', bgGlowDir: [.22, .02, -1], bgGlowSize: 7, bgGlowAmt: .18, fogColor: '#1b1c68', keyColor: '#d6dcff', key: 1.9, keyDir: [.55, .60, .50], rimAColor: '#3fd0ff', rimA: 2.8, rimADir: [-.85, .30, -.45], rimBColor: '#b45cff', rimB: 2.0, rimBDir: [.75, .15, -.6], sky: '#4a5ae0', ground: '#6a2fa0', ambient: .34, softbox: .5, aoTint: '#100a3c', exposure: 1.0, bloom: .66, vignette: .42, shadow: .85 };
const DAWN = { ...WORLD.dawn, bgTop: '#1a1f8e', bgMid: '#9a3ea8', bgBot: '#ff8f5e', bgGlow: '#ffc68a', bgGlowAmt: .20, bgGlowSize: 8, bgGlowDir: [.22, .05, -1], fogColor: '#8a3aa4', keyColor: '#fff0e6', key: 2.3, keyDir: [.62, .46, .60], rimAColor: '#6fb4ff', rimA: 2.2, rimADir: [-.88, .32, -.30], rimBColor: '#ffb07a', rimB: 1.7, rimBDir: [.86, .16, -.48], sky: '#b4b8ff', ground: '#c884c0', ambient: .46, softbox: .8, aoTint: '#4a1260', exposure: 1.0, bloom: .64, vignette: .34, shadow: .82 };
const FIRST_LIGHT = { ...DAWN, bgTop: '#070a3c', bgMid: '#26186e', bgBot: '#7a2474', bgGlow: '#ff9a6a', bgGlowAmt: .14, fogColor: '#26186e', keyColor: '#ffe2cc', key: 2.4, keyDir: [.60, .55, .40], rimAColor: '#48dcff', rimA: 3.0, rimBColor: '#ff9a78', rimB: 2.2, rimBDir: [.84, .12, -.52], sky: '#6c80ff', ground: '#a24dc8', ambient: .42, softbox: .6, aoTint: '#1b1560', exposure: 1.0, bloom: .68, vignette: .38 };   // the same morning seen from inside: deeper air, so the glass and the five lights can shine
const HAND_NIGHT = { ...WORLD_HAND, bgTop: '#040a38', bgMid: '#0b2272', bgBot: '#2e1674', bgGlow: '#8a3ad0', bgGlowAmt: .26, fogColor: '#12207a', keyColor: '#e6e2ff', key: 1.8, rimAColor: '#3fd0ff', rimA: 2.4, rimBColor: '#b45cff', rimB: 1.8, sky: '#6f8cff', ground: '#8a3ae0' };      // the light of shot "hand", after dark
/** The sky of the opening shot, plus slow curtains of polar light while it is night. */
const HEAVEN = SKY.replace('vec3 background(', 'vec3 skyOf(') + `
uniform float uAurora,uFlock;
/* a few far birds, gliding and beating their wings. uFlock = seconds since they appeared */
float bird(vec2 p,float beat){ float x=abs(p.x),bend=mix(-.30,.62,.5+.5*sin(beat))*x-.55*x*x; return ramp(1.02,.92,x)*ramp(.15,.05,abs(p.y-bend)/mix(1.,.4,x)); }
float flock(vec3 d){ vec2 p=d.xy/max(-d.z,.05),c=vec2(.30-.034*uFlock,.085+.0052*uFlock); if(d.z>-.2||abs(p.x-c.x)>.18||abs(p.y-c.y)>.085)return 0.; float k=0.; for(int i=0;i<9;i++){ float f=float(i),s=mod(f,2.)*2.-1.,row=ceil(f*.5); vec2 o=vec2(row*.029+.009*sin(f*7.3),s*row*.0125+.005*sin(f*3.1))+.0016*vec2(sin(uTime*.7+f*2.),cos(uTime*.9+f*4.)); float z=.0105*(.8+.35*fract(f*.37)),g=smoothstep(-.2,.5,sin(uTime*.55+f*1.7)); k=max(k,bird((p-c-o)/z,uTime*(6.2+fract(f*.61)*1.2)*1.+f*2.1)*mix(.75,1.,g)); } return k; }
vec3 background(vec3 c,vec3 d,vec2 uv){ vec3 b=skyOf(c,d,uv); if(uFlock>0.)b=mix(b,b*vec3(.20,.12,.34),flock(d)*smoothstep(0.,2.,uFlock)*.9); if(uAurora<.003)return b; float a=atan(d.x,-d.z),y=abs(d.y),wet=step(d.y,0.);
  float bend=vnoise(vec3(a*2.2,uTime*.05,2.))*1.6,x=a*5.+bend*2.4,fold=vnoise(vec3(x,uTime*.07,5.)),ray=.55+.45*vnoise(vec3(a*46.+bend*9.,y*2.-uTime*.05,9.)),foot=.045+.10*vnoise(vec3(a*3.4+3.,uTime*.04,7.)),up=smoothstep(foot-.02,foot+.03,y)*exp(-max(y-foot,0.)*4.6);
  float k=pow(fold,2.2)*ray*up*2.2; vec3 q=mix(vec3(.02,.95,.66),vec3(.34,.16,1.),smoothstep(.0,.16,y-foot))+vec3(1.,.05,.50)*smoothstep(.10,.30,y-foot)*.75;
  return b+q*k*uAurora*mix(.46,.24,wet); }`;
const FADE = ['uHorizon', 'uLow', 'uHigh'];
function world(t, tall) {
  const up = smooth(HERE - 1.6, HERE + 3.4, t), inn = smooth(IN - .2, IN + 3.4, t), w = mixWorld(mixWorld(NIGHT, DAWN, up), FIRST_LIGHT, inn), last = smooth(CARD - 2, DURATION, t), hz = mix3(mix3(rgb('#5a3ab0'), rgb('#ff9a58'), up), rgb('#c84a4e'), inn), glowUp = mix3(hz, rgb('#ff8a58'), last);
  const k = smooth(FAR[0] + .5, FAR[1] - .3, t), full = { ...w, bgClouds: 0, bgHook: HEAVEN, bgUniforms: { ...SKY0, uAurora: 1 - smooth(HERE - 2, HERE + 1.5, t), uFlock: Math.max(0, t - 195.5), uSun: .95 * smooth(HERE - 1, HERE + 3.6, t) * (1 - .34 * inn + .20 * last), uMist: lerp(.35, .9, up) - .30 * inn, uSunDir: [kfSmooth(t, [[HERE, .200], [IN, .205], [IN + 3.5, .300], [CARD + 2, .275]]) * lerp(1, .36, tall), lerp(-.045, .058, smooth(HERE - 1.2, HERE + 5, t)) - .012 * smooth(IN, CARD, t), -1], uHorizon: glowUp, uLow: mix3(mix3(mix3(rgb('#6a2aa0'), rgb('#f2517a'), up), rgb('#7a1f6e'), inn), rgb('#b8306e'), last), uHigh: mix3(mix3(rgb('#2c1c80'), rgb('#6a34c4'), up), rgb('#231668'), inn), uRidge: mix3(mix3(rgb('#17123e'), rgb('#6a2f9a'), up), rgb('#1c1258'), inn) },
    fogDensity: .045, fogStart: 6.5, shadowRadius: 1.35, shadowCenter: [0, .95, 0], shadowBias: .003, aoRadius: .04, chroma: .3 };
  if (k >= 1) return full; const n = mixWorld(HAND_NIGHT, w, k), U = full.bgUniforms;                                           // close on the hand: far soft lights instead of sky and water
  return { ...full, ...n, bgClouds: 0, bgHook: HEAVEN, bgUniforms: { ...U, uAurora: U.uAurora * k, uMist: U.uMist * k, uBokeh: .75 * (1 - k), ...Object.fromEntries(FADE.map(c => [c, mix3(mul(DISCS[c], .8), U[c], k)])) }, fogDensity: lerp(4, full.fogDensity, Math.sqrt(k)), fogStart: lerp(.75, full.fogStart, k), shadowRadius: lerp(.40, 1.35, k), aoRadius: lerp(.014, .04, k), chroma: .3 * k };
}
// ---- camera: seconds, eye, target. A target left of the person keeps them right of centre ---------------
const EYE = [[176.8, [-.86, 1.54, 3.30]], [179.2, [-.70, 1.54, 3.12]], [180.6, [-.60, 1.33, 3.00]], [182.3, [-.34, 1.50, 1.62]], [184.8, [-.20, 1.63, 1.12]], [187.6, [-.24, 1.60, 1.30]], [189.6, [-.36, 1.50, 1.85]], [192.2, [-.55, 1.29, 2.84]], [195.4, [-.66, 1.22, 2.98]], [199.4, [-.82, 1.05, 3.98]], [DURATION + .2, [-.88, .98, 4.40]]];
const AT = [[176.8, [-.38, 1.46, 0]], [179.2, [-.33, 1.46, 0]], [180.6, [-.30, 1.26, 0]], [182.3, [-.17, 1.42, 0]], [184.8, [-.10, 1.625, 0]], [187.6, [-.14, 1.590, 0]], [189.6, [-.21, 1.44, 0]], [192.2, [-.36, 1.175, 0]], [195.4, [-.47, 1.160, 0]], [199.4, [-.71, .965, 0]], [DURATION + .2, [-.80, .90, 0]]];
/** Close on the hand: exactly the framing of shot "hand" while its fingers begin to close (its second 1), with the same slow breath of the camera. */
const near = (t, tall) => view(kf(t, [[172.3, .55], [178, 1.15]]), tall);
/** An upright picture has no free left side: there the person stands in the middle, and at the end smaller and higher, above the end card. */
function upright(t, eye, at, tall) {
  const face = gate(t, 181, 183, 185, 187), x = [-at[0] - .045 * face - .10 * smooth(189.6, 192.2, t) * (1 - smooth(195.4, 199.4, t)), 0, 0], end = smooth(195.4, 200.5, t), d = 1 + .22 * face + .34 * smooth(189.2, 192.2, t) + .16 * end, a = add(at, x); a[1] = lerp(a[1], .33, end);
  return { eye: mix3(eye, a.map((v, i) => v + (eye[i] - at[i]) * d), tall), at: mix3(at, a, tall) };
}
function camera(t, S) {
  const A = n => S.body.anchor(n), tall = S.body.tall, k = away(t), c = near(t, tall), hand = A('handR'), from = mix3(hand, RAISED, smooth(FAR[0], ARM + .25, t)); let eye = kfSmooth(t, EYE), at = kfSmooth(t, AT); const h = dist(eye, at) * .0035; eye = [eye[0] + h * Math.sin(t * .71), eye[1] + h * .8 * Math.sin(t * .53 + 1), eye[2] + h * Math.cos(t * .6)];
  if (tall > 0) ({ eye, at } = upright(t, eye, at, tall));
  const focus = mix3(mix3(A('tractMark'), A('chest'), smooth(188, 191, t)), A('chest'), 1 - smooth(181.4, 183, t)), roll = .010 * Math.sin(t * .35);
  if (k < 1) { const n = add(from, c.at), aim = mix3(n, at, 1 - (1 - k) ** (2 + .7 * tall)), a = [aim[0], aim[1], lerp(n[2], at[2], k)]; return { eye: add(a, mix3(sub(c.eye, c.at), sub(eye, at), k)), at: a, fov: lerp(c.fov, 28, k), aperture: lerp(.0042, .014, k), focus: mix3(add(hand, [.01, -.01, .025]), focus, k), roll: lerp(c.roll, roll, k), near: .02 }; }
  return { eye, at, fov: 28, aperture: kfSmooth(t, [[180.6, .014], [184.6, .009], [188, .011], [192, .013], [206, .014]]), focus, roll, near: .02 };
}
/** The key of the rings: a world point that stays at one place of the picture, as far away as the sharpest things, and the radius of its small rose ring there. */
const KEY = [[.105, .205, .026], [.09, .105, .0165]];
function keyAt(c, tall) { const [x, y, s] = KEY[tall > 0 ? 1 : 0], { r, u, f } = basis(c), z = dot(sub(c.focus, c.eye), f), h = 2 * z * Math.tan(c.fov * Math.PI / 360), w = h * (tall > 0 ? 1 - .4375 * tall : 16 / 9); return { p: add(add(add(c.eye, mul(f, z)), mul(r, (x - .5) * w)), mul(u, (.5 - y) * h)), r: s * h }; }
const DUST = ['#7fe0ff', '#c9a0ff', '#ffb0c8', '#ffd9a0'].map(c => rgb(c));
const OPEN = [189.1, 190.7], RINGS = [190.35, 192.9], DONE = 195.05, SHUT = [196.4, 198.3];                                       // glass opens, the five rings come one after another, they go, and only after a calm pause skin and clothes come back for good
export function layer(t, u, S) {
  const solid = smooth(HERE - .7, HERE + 1.3, t) * (1 - smooth(...OPEN, t)) + smooth(...SHUT, t), under = 1 - smooth(HERE - .6, HERE + .25, t) + gate(t, OPEN[0] + .8, OPEN[0] + 1.7, SHUT[0] - .3, SHUT[0] + .55);                                            // the nerves leave before the skin comes, and return after it has gone, so they never cross the face
  const far = away(t), only = 1 - smooth(FAR[0] + .35, FAR[0] + 2.0, t), D = digits(t), cam = camera(t, S), d = dist(cam.eye, cam.at), hand = S.body.anchor('handR'), light = gate(t, MOVE - .1, MOVE + .5, SINK - .9, SINK + .3);
  const up = kf(t, [[180.85, -.10], [181.15, 0], [182.3, .27], [183.2, .40], [184.6, .47], [185.2, .48], [185.21, -1]]), low = t < 174.05 ? -1 : kf(t, [[174.05, .40], [174.95, 1.02], [175.18, 1.13], [175.19, -1]]);           // one message, answered by the fingers; later one that starts, slows and goes out
  const w = world(t, S.body.tall), run = low > 0 && low < 1.12 ? Math.sin(Math.PI * clamp((low - .38) / .76)) : 0, warm = (1 - far) * light;
  if (far < 1) { w.points = [{ pos: add(hand, [.02, -.01, .05]), color: '#ffa888', power: .16 * warm, radius: .20 }, { pos: add(mix3(S.body.anchor('elbowR'), hand, clamp((low - .42) / .58)), [.01, 0, .03]), color: '#ffc04a', power: .9 * run, radius: .16 }]; w.shadowCenter = mix3([hand[0] + .03, hand[1] - .08, hand[2]], [0, .95, 0], far); }
  const open = smooth(RINGS[0] - .05, RINGS[0] + .45, t), key = keyAt(cam, S.body.tall);
  return { scene: S.body, params: {
    world: w, ground: far, motes: lerp(.8, .5, far) + .5 * smooth(HERE, HERE + 5, t), deep: mix3(rgb('#0b0a34'), rgb('#4a2a8a'), smooth(HERE - 1, HERE + 6, t)),
    yaw: kfSmooth(t, [[172.3, -.10], [178, -.10], [184, .02], [190, -.10], [DURATION + .2, -.18]]), raise: 1 - smoother(ARM, ARM + 3.0, t), close: .4 * (D[2] + D[3]) * .5, digits: D, bow: .24 * (1 - smoother(HERE - .3, HERE + 2.4, t)) - .035 * smooth(HERE + 1, HERE + 4, t),
    look: [26 * smoother(198.3, 201.9, t), 7 * smoother(197.9, 200.9, t)],                                                         // the last movement of the film: the face comes up and turns to the light
    skin: solid, sweep: t < DONE ? 1 : 0, shell: kf(t, [[172.5, .90], [176, .62], [178.4, .60], [180.4, .85], [184, .60], [188, .7], [199, .75]]), nerve: under, storyArm: 1, armOnly: only, armNerves: only, muscle: 1 - smooth(178.9, 180.6, t), bones: .62 * (1 - smooth(178.9, 180.6, t)), flex: .42 * light, idle: .30 * (1 - smooth(DIM, DIM + 1, t)),
    veil: .55 * smooth(MOVE, MOVE + .9, t) * (1 - smooth(177.9, 179.0, t)), bare: .85, flesh: lerp(.25, .6, light) * (1 - smooth(177.9, 179.0, t)), atrophy: .85, thin: .85,
    upper: up, lower: low, tail: 1, speech: gate(t, SPEECH - .20, SPEECH + .15, SPEECH + .60, SPEECH + 1.35), halo: lerp(.85, 1.15, far), scalp: .10, dimArm: lerp(.25, 1, smoother(DIM - .1, DIM + 1.8, t)), dimOther: .92 * smooth(179.6, 183.2, t), dimUpper: .96 * smoother(UP + .3, UP + 3.4, t),
    brainGlass: 1, bone: .85, rings: 1, hopeSize: kf(t, [[IN, 1.7], [195, 2.0]]), hope: span(t, ...RINGS) * (1 - smooth(DONE - .25, DONE + .45, t)), ringKey: { p: key.p, r: key.r * (1.3 - .3 * open), a: open * (1 - smooth(DONE - .05, DONE + .45, t)) }, dust: { c: cam.at, r: d * .60, size: d * .0019, a: .5 * (1 - .4 * solid), colors: DUST },
  }, camera: cam };
}
export const dive = (t, S) => S.body.anchor('chest');

/** The two rings on the forearm and in the hand, as [upper, lower]. In the forearm a nerve enters the long finger muscles: a place full of junctions. In the hand lie the small muscles of the story. So the names follow the chain down the arm: axon, junction, muscle. */
const down = b => ['hope4', 'hope5'].map(n => b.anchor(n)).sort((p, q) => dist(p, b.anchor('elbowR')) - dist(q, b.anchor('elbowR')));
/** The line that says what the rings are: its place in the picture (x, y from 0 to 1, from the upper left), wide and upright. */
const pin = (b, t) => keyAt(camera(t, { body: b }), b.tall).p;
export const labels = [
  { text: 'Hand and forearm', sub: 'one place it can begin', anchor: b => add(b.anchor('thumbMuscles'), [.019, -.012, .004]), from: DIM - .35, to: DIM + 2.0, side: 'right', tall: { anchor: b => mix3(b.anchor('wristR'), b.anchor('elbowR'), .16), side: 'left', dx: 140, dy: -34, to: DIM + 1.62 } },
  { text: 'Upper motor neurons', sub: 'can be affected early', anchor: 'crossing', from: UP + .8, to: UP + 3.6, side: 'left', dx: 230, get color() { return C.upper; } },
  { text: 'Sites under study', anchor: pin, from: RINGS[0] - .05, to: DONE, side: 'right', dx: 0, dy: 0, color: '#ffc2cf', tall: { dx: 66 } },          // a legend: a small copy of the rose rings, and what they mean. The rings mark, they mend nothing
  ...['Motor cortex', 'Spinal cord', 'Axon', 'Junction', 'Muscle'].map((text, i) => ({ text, anchor: i < 3 ? 'hope' + (i + 1) : b => down(b)[i - 3], from: RINGS[0] + .10 + i * .47, to: DONE, side: i < 2 ? 'right' : 'left', dx: i < 2 ? 150 : 120, color: '#ffc2cf' })),
];
export const hits = [
  { t: 172.6, s: 'whoosh', g: .35, dur: 3 }, { t: 174.05, s: 'pulse', g: .34, dur: .95, pan: -.05 }, { t: MOVE + .1, s: 'contract', g: .28, pan: -.05, pitch: 1.1 }, { t: DIM, s: 'fade', g: .5, dur: 3, pan: -.1 }, { t: DIM + 2.4, s: 'fade', g: .4, dur: 3.5 }, { t: 181.1, s: 'pulse', g: .16, dur: 1.6 }, { t: UP, s: 'fade', g: .45, dur: 3, pan: .1 },
  { t: HERE, s: 'swell', g: .6, dur: 4 }, { t: HERE + 1.2, s: 'heartbeat', g: .35 }, { t: OPEN[0], s: 'grow', g: .3, dur: 2.0 },
  ...[0, 1, 2, 3, 4].map(i => ({ t: RINGS[0] + .12 + i * .434, s: 'sparkle', g: .30, pan: [.05, 0, -.15, -.3, -.25][i], pitch: [1, 1.125, 1.25, 1.5, 1.875][i] })), { t: SHUT[0], s: 'swell', g: .4, dur: 3 }, { t: CARD - .1, s: 'title', g: .5 },
];
