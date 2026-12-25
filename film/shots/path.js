// Shot "path", 16.5 to 33.0 s (plus 1.9 s under the next iris). One message, followed all the way, and then back to the cell that carries it.
//   16.5  push in to the head; the left motor strip sparks gold (cortexFires)
//   19.0  the brain turns to glass: the message falls through a forest of fibres and crosses low in the brainstem
//   22.6  inside the neck cord (signalReachesCord): the gold light comes down the pink path and touches a teal cell on "it excites" (TOUCH)
//   23.5  the teal cell charges up while its name is spoken, and fires only then (lowerFires)
//   25.2  the camera chases the light along the arm to an open, waiting hand; its muscles light up (signalReachesHand) and the time note ends
//   29.2  only when the word "milliseconds" is over, as a beat of its own, the fingers close (GRIP): the number belongs to the light, not to the fist
//   29.6  back along the teal nerve to where it came from (diveToNeck): the teal cell alone in the light, "that second cell is our story". The next shot opens in it
import { CUE } from '../timing.js';
import { WORLD, C } from '../palette.js';
import { kf, kfSmooth, lerp, clamp, smooth, smoother, gate, mix3, dist, sub, add, mul, norm, rgb } from '../../engine/math.js';
export const scenes = ['body'];

const FIRE = CUE.cortexFires, CORD = CUE.signalReachesCord, LOW = CUE.lowerFires, HAND = CUE.signalReachesHand, DIVE = CUE.diveToNeck, TOUCH = CORD + .85, GRIP = HAND + 1.52, HOME = DIVE + 1.65;      // GRIP: the first finger bends about .27 s later. HOME: back at the teal cell
/** Signal position (0..1) over time. The gold light rests on the teal cell while that charges (1 to 1.075); after the hand has its message no other one follows. */
const UPPER = [[FIRE - .38, -.10], [FIRE, 0], [FIRE + .8, .06], [FIRE + 1.7, .26], [FIRE + 2.6, .50], [FIRE + 3.3, .72], [CORD, .945], [TOUCH, 1], [TOUCH + .5, 1.02], [LOW - .1, 1.075], [LOW + .4, 1.12]];
const LOWER = [[LOW - .12, -.03], [LOW, 0], [LOW + .27, .05], [LOW + .69, .24], [LOW + 1.15, .50], [LOW + 1.69, .78], [HAND, 1], [HAND + .30, 1.025], [HAND + .85, 1.13]];
const upperAt = t => t < HAND ? kfSmooth(t, UPPER) : -1, lowerAt = t => t < HOME - .5 ? kfSmooth(t, LOWER) : -1;

// camera, as far as the neck: seconds, eye, target. The first keys stand exactly where the shot before ends, so its last picture melts into ours
const EYE = [[16.2, [-.21, 1.400, 2.600]], [16.6, [-.175, 1.402, 2.62]], [17.0, [-.150, 1.415, 2.52]], [17.42, [.005, 1.545, 1.80]], [17.90, [.190, 1.765, .76]], [FIRE, [.262, 1.846, .335]], [19.5, [.232, 1.848, .290]], [20.5, [.168, 1.780, .275]], [21.3, [.098, 1.690, .205]], [22.0, [.045, 1.580, .125]], [22.8, [-.010, 1.510, .020]]];
const AT = [[16.2, [.015, 1.30, 0]], [16.6, [.020, 1.30, 0]], [17.0, [.020, 1.325, -.001]], [17.42, [.018, 1.50, -.005]], [17.90, [.016, 1.680, -.012]], [FIRE, [.020, 1.710, -.020]], [19.5, [.030, 1.710, -.022]], [20.5, [.030, 1.690, -.020]], [21.3, [.024, 1.645, -.022]], [22.0, [.014, 1.552, -.045]], [22.8, [-.004, 1.500, -.043]]];
// from there on the camera is measured from the teal cell, because it comes close, leaves along the arm and returns: seconds, eye, target. 'h' = metres from the cell, otherwise a place in the world
const RIDE = [[20.5, [.168, 1.780, .275], [.030, 1.690, -.020]], [21.3, [.098, 1.690, .205], [.024, 1.645, -.022]], [22.0, [.045, 1.580, .125], [.014, 1.552, -.045]], [CORD + .15, [-.004, .012, .058], [.0009, .0025, 0], 'h'], [23.9, [-.009, .009, .050], [-.0001, .0014, 0], 'h'], [LOW, [-.013, .007, .045], [-.0003, .0006, 0], 'h'],
  [LOW + .37, [-.058, .008, .088], [-.050, -.013, .006], 'h'], [LOW + .90, [-.119, 1.403, .290], [-.185, 1.345, .030]], [LOW + 1.42, [-.352, 1.360, .690], [-.278, 1.312, .165]], [HAND - .08, [-.500, 1.480, .925], [-.283, 1.502, .255]], [GRIP, [-.480, 1.510, .905], [-.280, 1.502, .258]], [DIVE, [-.455, 1.520, .870], [-.272, 1.490, .250]], [DIVE + .50, [-.215, 1.560, .620], [-.110, 1.475, .040]],
  [HOME, [-.020, .012, .078], [-.0060, .0004, 0], 'h'], [32.2, [-.011, .010, .064], [-.0034, .0002, 0], 'h'], [33.4, [-.004, .010, .057], [-.0015, 0, 0], 'h'], [35.2, [.002, .013, .051], [0, 0, 0], 'h']];
/** Keys joined without ever swinging past one of them (monotone cubic), for a camera that has to arrive and stay. */
function settle(t, K) {
  const n = K.length; if (t <= K[0][0]) return K[0][1]; if (t >= K[n - 1][0]) return K[n - 1][1]; let i = 0; while (t >= K[i + 1][0]) i++;
  const h = k => K[k + 1][0] - K[k][0], s = (k, j) => (K[k + 1][1][j] - K[k][1][j]) / h(k), m = (k, j) => { if (k === 0 || k === n - 1) return 0; const a = s(k - 1, j), b = s(k, j), p = 2 * h(k) + h(k - 1), q = h(k) + 2 * h(k - 1); return a * b <= 0 ? 0 : (p + q) / (p / a + q / b); };
  const H = h(i), u = (t - K[i][0]) / H, u2 = u * u, u3 = u2 * u; return K[i][1].map((v, j) => (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * H * m(i, j) + (3 * u2 - 2 * u3) * K[i + 1][1][j] + (u3 - u2) * H * m(i + 1, j));
}
/** Eye and target. Near the cell the distance changes evenly on a logarithmic scale, and the cell keeps its place in the picture while it grows. */
function view(t, horn) {
  const ride = t > 21.3 ? settle(t, RIDE.map(([s, e, a, h]) => { const E = h ? add(horn, e) : e, A = h ? add(horn, a) : a, d = dist(E, A); return [s, [Math.log(d), ...mul(sub(E, A), 1 / d), ...mul(sub(A, horn), 1 / d)]]; })) : null, k = smooth(21.3, 22.0, t);
  const d = ride && Math.exp(ride[0]), at = ride && add(horn, mul(ride.slice(4), d)), eye = ride && add(at, mul(norm(ride.slice(1, 4)), d)); if (k >= 1) return { eye, at };
  const e0 = kfSmooth(t, EYE), a0 = kfSmooth(t, AT); return k > 0 ? { eye: mix3(e0, eye, k), at: mix3(a0, at, k) } : { eye: e0, at: a0 };
}
const BLUR = [[16.5, .010], [FIRE, .0042], [21.2, .0032], [22.1, .0018], [CORD, .0010], [LOW, .0009], [LOW + .4, .0018], [LOW + .85, .0045], [HAND, .0090], [DIVE, .0090], [DIVE + .55, .0060], [DIVE + 1.05, .0028], [HOME, .0012], [34.7, .0010]];

// ---- the inner world: deep blue air, folds of violet and teal silk, one ember glow whose place in the picture is keyed below, far discs of light ----
const AIR = `
uniform float uMix,uWarm;uniform vec2 uEmber;
vec3 far(vec3 d,float k,float seed,float t){vec3 p=d*k+seed*3.7,i=floor(p);float h=hash13(i+seed),r=.08+.17*fract(h*7.7);vec3 o=i+.5+(vec3(hash13(i+1.3),hash13(i+4.1),hash13(i+8.7))-.5)*(1.-2.*r);float l=length(cross(normalize(o-seed*3.7),d))*k;
  vec3 q=h<.80?vec3(.03,.42,1.):h<.90?vec3(1.,.08,.50):vec3(1.,.42,.08);return q*step(.70,h)*ramp(r,r*.82,l)*(.40+.60*smoothstep(r*.3,r,l))*(.6+.4*sin(t*(.4+h)+h*90.));}
vec3 background(vec3 c,vec3 d,vec2 uv){
  vec3 w=vec3(vnoise(d*2.3+vec3(0,uTime*.03,0)),vnoise(d*2.3+vec3(7.,-uTime*.02,3.)),vnoise(d*2.1+13.))-.5;float n=fbm(d*2.2+w*1.8),m=fbm(d*3.4+w*2.2+n*1.5+4.);
  float fold=pow(abs(1.-abs(2.*n-1.)),4.),thin=pow(abs(1.-abs(2.*m-1.)),8.);vec2 q=(uv-uEmber)*vec2(1.78,1.);float r=dot(q,q),y=uv.y+w.x*.6;
  vec3 b=mix(vec3(.040,.010,.150),vec3(.006,.012,.090),smoothstep(-.05,.75,y));b=mix(b,vec3(.002,.058,.150),smoothstep(.40,.95,vnoise(d*2.4+w*1.5+21.))*.8);
  b+=vec3(.070,.030,.300)*fold*.42+vec3(.0,.17,.30)*thin*.20*smoothstep(.1,.8,y)+vec3(.34,.02,.24)*thin*.14*ramp(.7,.1,y);
  b+=(vec3(.36,.02,.32)*exp(-r*1.9)*.62+vec3(1.,.10,.12)*exp(-r*5.5)*.28+vec3(1.,.42,.12)*exp(-r*20.)*.20)*(.25+1.5*n)*uWarm;
  b+=far(d,6.5,1.,uTime)*.10+far(d,11.,2.,uTime)*.12;
  return mix(c,b,uMix);}`;
const EMBER = [[16.5, [.10, .05]], [19, [-.02, .12]], [21, [1.02, .20]], [23.5, [1.0, .10]], [LOW + .1, [.95, .20]], [LOW + .7, [.45, 1.25]], [LOW + 1.3, [-.02, .85]], [HAND, [.30, 1.40]], [GRIP, [.95, 1.05]], [DIVE + .5, [1.10, .55]], [HOME, [1.06, .10]], [33.4, [.90, -.10]]];     // seconds, place in the picture (0..1, from the lower left)
const INNER = { ...WORLD.path, bgTop: '#06092e', bgMid: '#27268e', bgBot: '#6a2aa8', bgGlow: '#a45cff', bgGlowDir: [.2, .1, -1], bgGlowSize: 5, bgGlowAmt: .24, bgClouds: 0, fogColor: '#120f52', keyColor: '#fff0f0', key: 2.7, keyDir: [.55, .70, .42], rimAColor: '#38d8ff', rimA: 2.6, rimADir: [-.85, .25, -.50], rimBColor: '#ff5aa8', rimB: 2.0, rimBDir: [.75, .0, -.65], sky: '#5a78ff', ground: '#8a2ad8', ambient: .34, softbox: .55, aoTint: '#170a44', exposure: 1.0, bloom: .60, vignette: .46, shadowBias: .002, fogStart: 2.2, fogDensity: .10, aoRadius: .014, bgHook: AIR };
const MOTES = ['#7ff0ff', '#ff9ad0', '#ffd08a', '#a890ff'].map(c => rgb(c));

export function layer(t, u, S) {
  const horn = S.body.anchor('horn'), pulse = S.body.anchor('pulse'), ride = view(t, horn), lead = mul(sub(pulse, ride.at), .7 * gate(t, LOW + .12, LOW + .42, LOW + .70, LOW + 1.10)), eye = add(ride.eye, lead), at = add(ride.at, lead), d = dist(eye, at), h = d * .006, close = clamp(d / .5, .16, 1), alone = smooth(DIVE + .7, HOME + .1, t), cord = gate(t, 21.7, 22.4, LOW + .4, LOW + 1.0);
  const grip = smoother(GRIP, GRIP + .95, t), arm = gate(t, LOW + .95, LOW + 1.7, HOME - .4, HOME), lit = smooth(HAND - .06, HAND + .16, t);      // the hand waits, open; its muscles are there before the light is
  const aim = mix3(mix3(at, pulse, gate(t, FIRE - .3, FIRE + .5, CORD - .5, CORD) * .75), horn, gate(t, CORD - .4, CORD, LOW + .12, LOW + .4)), chase = mix3(aim, pulse, gate(t, LOW + .15, LOW + .45, HAND - .5, HAND)), hand = mix3(chase, S.body.anchor('handEnd'), smooth(HAND - .6, HAND, t));
  return { scene: S.body, params: {
    world: { ...INNER, key: lerp(2.7, .75, alone), rimA: lerp(2.6, .95, alone), rimB: lerp(2.0, .45, alone), ambient: lerp(.34, .17, alone), vignette: lerp(.46, .66, alone), bgUniforms: { uMix: smooth(16.4, 18.0, t), uWarm: lerp(1, .42, alone), uEmber: kfSmooth(t, EMBER) }, shadowRadius: lerp(.62, .30, Math.max(gate(t, 17.4, FIRE, LOW + .4, LOW + .95), alone)), shadowCenter: mix3([0, 1.66, 0], [-.18, 1.40, .10], smooth(CORD, LOW + .95, t)),
      points: [{ pos: add(horn, [-.007, .010, .014]), color: '#a8fff0', power: 2.6 * alone, radius: .020 }] },
    skin: 0, nerve: 1, walk: 1, stopAt: 8.4, raise: 1, yaw: -.10 * (1 - smoother(16.6, 18.2, t)), idle: lerp(.7, .35, smooth(16.5, 18, t)), upper: upperAt(t), lower: lowerAt(t), close: grip * 1.03, shell: kf(t, [[16.5, 1], [17.3, .75], [FIRE, .42], [21.4, .34], [22.2, .10], [LOW + .3, .10], [LOW + .95, .50], [DIVE + .3, .50], [HOME, .10]]),
    muscle: Math.max(.30 * (1 - smooth(16.5, 17.3, t)), arm * lerp(.46, 1, lit)), bones: Math.max(.27 * (1 - smooth(16.5, 17.3, t)), arm), storyArm: smooth(17.4, 18, t), flex: Math.max(1.05 * lit * (1 - .40 * smooth(HAND + .30, GRIP, t)), 1.05 * grip) * (1 + .10 * Math.sin(t * 5)),     // little muscle plus full flex: only the story arm lights up
    brainGlass: smooth(FIRE + .45, FIRE + 1.5, t), showLight: .85, bone: kf(t, [[17, .55], [21.5, .8], [22.4, .45], [LOW + .2, .5], [LOW + .95, .9], [DIVE + .4, .9], [HOME - .1, .32]]), focus: smooth(16.6, 18.2, t), front: d * kf(t, [[17, .3], [FIRE, .86], [21.5, .80], [22.5, .70], [LOW + .45, .60], [LOW + 1.3, .3], [HAND + .2, 0], [DIVE, 0], [DIVE + .5, .60], [DIVE + .85, .97], [HOME, .92], [32, .74]]),
    open: Math.max(cord, smooth(HOME - .75, HOME, t)), hush: alone, halo: close, tail: clamp(d / .42, .26, 1), dust: { c: at, r: d * .62, size: d * .0021, a: .55 * smooth(16.6, 18, t), colors: MOTES },
  }, camera: { eye: [eye[0] + h * Math.sin(u * .8), eye[1] + h * .7 * Math.sin(u * .63 + 1), eye[2] + h * .5 * Math.cos(u * .7)], at, near: Math.max(.004, d * .08), fov: kf(t, [[16.5, 27], [17.5, 28], [FIRE, 28], [CORD, 27], [LOW + 1.4, 31], [HAND, 29], [DIVE, 29], [HOME, 27]]), roll: .035 * Math.sin((t - 16.5) * .33), aperture: kfSmooth(t, BLUR),
    focus: t < DIVE ? hand : mix3(mix3(S.body.anchor('handEnd'), at, smooth(DIVE, DIVE + .5, t)), horn, smooth(DIVE + .7, HOME, t)) } };
}
export const dive = (t, S) => S.body.anchor('horn');

const cell = body => add(body.anchor('horn'), [.0002, -.0012, .0024]);
export const labels = [
  { text: 'Upper motor neuron', sub: 'first cell, brain to cord', anchor: 'ahead', from: FIRE + 1.3, to: CORD - .86, side: 'right', dx: 330, color: '#ffffff', tall: { from: FIRE + 1.05 } },
  { text: 'Lower motor neuron', sub: 'second cell, cord to muscle', anchor: cell, from: CORD + .35, to: LOW + .15, side: 'left', dx: 420, dy: 170, get color() { return C.nerve; } },
  { text: 'Lower motor neuron', sub: 'second cell, cord to muscle', anchor: cell, from: HOME - .35, to: 32.9, side: 'left', dx: 420, dy: 170, get color() { return C.nerve; } },
];
export const hits = [
  { t: FIRE - .15, s: 'sparkle', g: .6, pan: .25 }, { t: FIRE, s: 'node', g: .4, pan: .2, pitch: 1.2 }, { t: FIRE + .2, s: 'pulse', g: .6, pan: .15, dur: CORD - FIRE },
  { t: FIRE + 2.95, s: 'node', g: .3, pan: 0, pitch: 1.1 },                                          // the crossing
  { t: TOUCH, s: 'synapse', g: .65, pan: -.05 }, { t: TOUCH + .2, s: 'swell', g: .30, pan: -.05, dur: LOW - TOUCH - .2 },                       // the touch, then the cell charges
  { t: LOW, s: 'node', g: .5, pan: -.1, pitch: .9 }, { t: LOW + .05, s: 'pulse', g: .65, pan: -.3, dur: HAND - LOW, pitch: .85 }, { t: HAND, s: 'synapse', g: .5, pan: -.35, pitch: .9 },      // the light is there
  { t: GRIP + .35, s: 'contract', g: .75, pan: -.35 },                                                 // and only then the hand closes
  { t: DIVE + .1, s: 'whoosh', g: .42, pan: -.2, dur: 1.7 }, { t: HOME, s: 'sparkle', g: .28, pan: -.08, pitch: .85 },                       // back to the teal cell
];
