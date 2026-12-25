// The one table every part of the motor unit reads: which fibres exist, where they lie, who owns them, where their junction sits,
// and when each contact is lost or rescued. Also the shape of the bundle, once in JavaScript and once in GLSL, so nerves, contacts,
// capillaries and light always sit exactly on the fibres.
//
// Axes: x runs along the muscle (cut end at -x, tendon at +x), y up, z towards the viewer. In a cross-section the angle a is measured
// from up (y) towards the viewer (z). 1 unit is roughly 70 micrometres across, but the fibres are drawn far too short: a schematic.
import { rng, clamp, lerp, smooth, TAU } from '../../../engine/math.js';

// ---- tunables ------------------------------------------------------------------------------------
export const N = 61;                       // fibres in the bundle
export const BUNDLE = 3.3;                 // radius of the bundle
export const X_CUT = -7.2, X_TENDON = 7.4, X_END = 80;      // cut face, where muscle turns into tendon, end of the modelled tendon (out in the haze)
export const PERIOD = 0.130;               // one light plus one dark band at rest
export const PULL = 0.80, RECEDE = 0.14;   // how far a full contraction moves the tendon and the owned cut faces (little: a cut end that sinks away leaves a dark hole)
const RESCUED = 7;                         // how many abandoned fibres the neighbour takes over
const GAP = 0.970;                         // fibre size inside its cell: the rest is connective tissue
const GATHER = 0.50, CORD = 0.48;           // in the tendon: how close the fibres come together, and how thin each becomes
const BELLY = 0.13;                        // how much thicker the muscle is in the middle (fibres and bundle together, so they stay packed)

const wrap = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; }, deg = Math.PI / 180;

// ---- packing: relaxed random cells in a slightly oval disc -------------------------------------------
const pts = (() => {
  const r = rng(12), P = []; for (let i = 0; i < N; i++) { const q = BUNDLE * Math.sqrt((i + 0.5) / N) * 0.93, a = i * 2.39996; P.push([q * Math.cos(a) + r.range(-0.16, 0.16), q * Math.sin(a) + r.range(-0.16, 0.16)]); }
  const S = []; for (let y = -BUNDLE; y <= BUNDLE; y += 0.085) for (let z = -BUNDLE; z <= BUNDLE; z += 0.085) if (y * y + z * z < BUNDLE * BUNDLE) S.push([y, z]);
  for (let k = 0; k < 9; k++) { const A = P.map(() => [0, 0, 0]); for (const s of S) { let b = 0, d = 1e9; for (let i = 0; i < N; i++) { const q = (P[i][0] - s[0]) ** 2 + (P[i][1] - s[1]) ** 2 - W(i); if (q < d) { d = q; b = i; } } A[b][0] += s[0]; A[b][1] += s[1]; A[b][2]++; } A.forEach((a, i) => { if (a[2]) P[i] = [lerp(P[i][0], a[0] / a[2], 0.8), lerp(P[i][1], a[1] / a[2], 0.8)]; }); }
  return P;
})();
function W(i) { const s = Math.sin(i * 91.7 + 3) * 437.5; return 0.16 * (s - Math.floor(s) - 0.5); }     // uneven sizes, as in real muscle

/** Straight walls of a cell: [angle, distance] to each neighbour and to the edge of the bundle. */
const walls = pts.map((p, i) => { const w = []; pts.forEach((q, j) => { if (j === i) return; const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < 2.4) w.push([Math.atan2(q[1] - p[1], q[0] - p[0]), Math.max(0.12, d / 2 + (W(i) - W(j)) / (2 * d))]); }); const R = Math.hypot(...p), f = Math.atan2(p[1], p[0]); for (const o of [-0.5, 0, 0.5]) w.push([f + o, Math.max(0.2, (BUNDLE - R) / Math.cos(o) + 0.02 + 0.03 * Math.abs(o))]); return w; });
export const ANG = 64;                     // samples around a fibre
const SHARP = 13;                          // higher = squarer corners
const cell = (i, a) => { let s = 0; for (const [t, d] of walls[i]) { const c = Math.cos(a - t); if (c > 0.02) s += Math.pow(c / d, SHARP); } return Math.pow(s, -1 / SHARP); };
const shapes = pts.map((_, i) => {
  const r = Array.from({ length: ANG }, (_, k) => cell(i, k / ANG * TAU)), mean = r.reduce((a, b) => a + b) / ANG;
  // A fibre without its nerve ends up small and pointed: three or four corners stay near the old corners, the sides sink in.
  const peaks = []; for (let k = 0; k < ANG; k++) if (r[k] >= r[(k + 1) % ANG] && r[k] > r[(k + ANG - 1) % ANG]) peaks.push([r[k], k / ANG * TAU]); peaks.sort((a, b) => b[0] - a[0]);
  const c = []; for (const [q, a] of peaks) if (c.length < (i % 3 ? 3 : 4) && c.every(b => Math.abs(wrap(a - b[0])) > 1.15)) c.push([a, q]); while (c.length < 3) c.push([c[0][0] + c.length * 2.1, mean]);
  const thin = r.map((_, k) => { let m = 0; for (const [a, q] of c) m = Math.max(m, Math.exp(-Math.pow(Math.abs(wrap(k / ANG * TAU - a)) / 0.62, 1.25)) * (0.75 + 0.25 * q / mean)); return mean * (0.25 + 0.44 * m); });
  return { r: r.map(v => v * GAP), thin, mean };
});

// ---- owners --------------------------------------------------------------------------------------
/** A = our teal neuron, B = the violet neighbour, C = other axons, '' = owner not shown. Members of a unit are scattered, never a clump. */
export const FIBRES = pts.map((p, i) => ({ i, y: p[0], z: p[1], R: Math.hypot(...p), phi: Math.atan2(p[1], p[0]), size: shapes[i].mean, unit: '', hand: 0, sprout: -1, seed: (Math.sin(i * 12.9898 + 4.1) * 43758.5453 % 1 + 1) % 1 }));
{
  const outer = FIBRES.filter(f => f.R > BUNDLE * 0.74), near = (a, not = []) => outer.filter(f => !f.unit && !not.includes(f)).reduce((m, f) => (Math.abs(wrap(f.phi - a * deg)) < Math.abs(wrap(m.phi - a * deg)) ? f : m));
  // The side the camera sees, by angle: ours and the neighbour's alternate with others in between.
  for (const [a, u] of [[6, 'A'], [50, 'A'], [93, 'A'], [133, 'A'], [-38, 'A'], [22, 'B'], [68, 'B'], [116, 'B'], [-16, 'B'], [36, 'C'], [82, 'C'], [-60, 'C'], [150, 'C'], [-90, 'C']]) near(a).unit = u;
  const grow = (u, n) => { while (FIBRES.filter(f => f.unit === u).length < n) { const own = FIBRES.filter(f => f.unit === u), s = f => Math.min(...own.map(o => Math.hypot(o.y - f.y, o.z - f.z))); FIBRES.filter(f => !f.unit).reduce((m, f) => (s(f) > s(m) + 1e-6 ? f : m)).unit = u; } };
  grow('A', 12); grow('B', 13); grow('C', 12);
}
export const unitOf = u => FIBRES.filter(f => f.unit === u);
/** Junctions: near the middle of the fibre, on the side the nerve comes from. */
for (const f of FIBRES) { const s = rng(f.i + 71), out = f.R > BUNDLE * 0.74, side = f.unit === 'A' ? -1.6 : f.unit === 'B' ? 1.5 : f.unit === 'C' ? 3.4 : 0, rank = FIBRES.filter(g => g.unit === f.unit && g.R > BUNDLE * 0.74 && g.phi < f.phi).length; f.jx = !f.unit ? -99 : out ? side + (rank % 2 ? -1 : 1) * s.range(1.0, 2.5) * (f.unit === 'C' ? 0.6 : 1) : side + s.range(-1.6, 1.6); f.ja = out ? f.phi + clamp(wrap(48 * deg - f.phi), -34 * deg, 34 * deg) : wrap(20 * deg + s.range(-0.5, 0.5)); f.xT = X_TENDON + s.range(-0.55, 0.55); f.xC = X_CUT + s.range(-0.09, 0.09);
  f.tone = f.unit === 'A' ? 0.80 : f.unit === 'B' ? 0.10 : f.unit === 'C' ? 0.45 : f.seed < 0.42 ? 0.22 + 0.3 * f.seed : 0.35 + 0.5 * f.seed; }     // fibre type: all fibres of one nerve share one type, ruby (0) to coral (1)
// Who gets rescued: the abandoned fibres closest to a fibre the neighbour already owns, visible ones first. At least one is left alone.
{
  const B = unitOf('B'), seen = f => Math.cos(f.phi - 60 * deg), d = f => Math.min(...B.map(b => Math.hypot(b.y - f.y, b.z - f.z))) - 0.9 * seen(f) - (f.R > BUNDLE * 0.74 && seen(f) > 0 ? 1 : 0), alone = unitOf('A').filter(f => f.R > BUNDLE * 0.74).reduce((m, f) => (Math.abs(wrap(f.phi - 140 * deg)) < Math.abs(wrap(m.phi - 140 * deg)) ? f : m));
  unitOf('A').filter(f => f !== alone).sort((a, b) => d(a) - d(b)).slice(0, RESCUED).forEach((f, k) => { f.sprout = k; });
}
export const rescued = FIBRES.filter(f => f.sprout >= 0).sort((a, b) => a.sprout - b.sprout);
export const alone = unitOf('A').filter(f => f.sprout < 0 && f.R > BUNDLE * 0.74)[0];

// ---- shape of the bundle -------------------------------------------------------------------------
const gauss = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));
export const belly = x => 1 + BELLY * gauss(x, 0.5, 5);
/** Centre line of fibre i at material position x (rest). The fibres gather in the tendon. */
export function axis(f, x) {
  const s = belly(x) * lerp(1, GATHER, smooth(6.0, 14.0, x)), w = 0.030 * (1 - smooth(5, 8, x)), a = 0.030 * x;
  const y0 = f.y * s + w * Math.sin(x * 0.62 + f.i * 1.7), z0 = f.z * s + w * Math.sin(x * 0.55 + f.i * 2.9 + 1), c = Math.cos(a), k = Math.sin(a);
  return [x, y0 * c - z0 * k + bow(x), z0 * c + y0 * k];
}
export const bow = x => { const q = (x - 0.5) * (x - 0.5); return 0.30 - 0.0085 * q / (1 + q / 120); };
/** Radius of a fibre at x and angle a. thin 0..1 = shrunken, fat = extra thickness from contraction. */
export function radius(f, x, a, thin = 0, fat = 0) {
  const u = ((a / TAU) % 1 + 1) % 1 * ANG, k = Math.floor(u) % ANG, q = u - Math.floor(u), S = shapes[f.i], h = lerp(S.r[k], S.r[(k + 1) % ANG], q), t = lerp(S.thin[k], S.thin[(k + 1) % ANG], q);
  return lerp(h, t, thin) * (1 + fat) * belly(x) * lerp(1, CORD, smooth(f.xT - 1.0, f.xT + 2.6, x));
}
/** Point on the skin of a fibre, with the outward direction. The angle turns with the slow twist of the bundle. */
export function onFibre(f, x, a, lift = 0, thin = 0, fat = 0) { const c = axis(f, x), t = a + 0.030 * x, d = [0, Math.cos(t), Math.sin(t)], r = radius(f, x, a, thin, fat) + lift; return { p: [c[0], c[1] + d[1] * r, c[2] + d[2] * r], n: d }; }
/** A point just outside the whole bundle: s = 1 touches the outer fibres. */
export function around(x, a, s = 1.05) { const k = BUNDLE * s * belly(x) * lerp(1, GATHER, smooth(6.0, 14.0, x)) * lerp(1, 0.90, smooth(7, 9.5, x)), t = a + 0.030 * x; return [x, Math.cos(t) * k + bow(x), Math.sin(t) * k]; }

/** Static data for the shaders: columns 0..63 = outline (healthy r, its slope, shrunken r, its slope), 64.. = facts about the fibre. */
export function tableTexture(gl) {
  const w = ANG + 4, D = new Float32Array(w * N * 4), sl = (r, k) => (r[(k + 1) % ANG] - r[(k + ANG - 1) % ANG]) / (2 * TAU / ANG);
  for (const f of FIBRES) { const S = shapes[f.i], o = f.i * w * 4; for (let k = 0; k < ANG; k++) D.set([S.r[k], sl(S.r, k), S.thin[k], sl(S.thin, k)], o + k * 4); D.set([f.y, f.z, f.jx, f.ja, S.mean, f.xT, f.seed, f.xC, f.tone, f.phi, f.R / BUNDLE, 0], o + ANG * 4); }
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, N, 0, gl.RGBA, gl.FLOAT, D);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); return { tex };
}

/** The same shape for the shaders. Per fibre and frame: iDat = index, contraction, thinness, silence; iCol = light front, light strength, teal, violet. */
export const SHAPE = `
/* uFar > 0: a neighbouring bundle. It stays muscle for its whole length. */
uniform highp sampler2D uTab;
vec4 tab(float i,int c){return texelFetch(uTab,ivec2(c,int(i+.5)),0);}
vec4 outline(float i,float a){float u=fract(a/6.2831853)*${ANG}.;int k=int(u);return mix(tab(i,k%${ANG}),tab(i,(k+1)%${ANG}),fract(u));}
float ga(float x,float w){x/=w;return exp(-x*x);}
float bow(float x){x-=.5;x*=x;return .30-.0085*x/(1.+x/120.);}
float belly(float x){return 1.+${BELLY}*ga(x-.5,5.);}
vec3 axis(float i,vec2 c,float x){float s=belly(x)*mix(1.,${GATHER},smoothstep(6.,14.,x)*step(uFar,0.)),w=.030*(1.-smoothstep(5.,8.,x)),a=.030*x;
  vec2 q=c*s+w*vec2(sin(x*.62+i*1.7),sin(x*.55+i*2.9+1.));return vec3(x,q.x*cos(a)-q.y*sin(a)+bow(x),q.y*cos(a)+q.x*sin(a));}
float narrow(float x,float xT){return belly(x)*mix(1.,${CORD},smoothstep(xT-1.,xT+2.6,x));}
/* contraction: the bands crowd around the junction, the cut face draws in, the tendon follows. Returns the shift along x; .y = local shortening. */
vec2 squeeze(float x,float jx,float xT,float c,float pull){
  float own=sat(c*4.),j=jx<-50.?0.:jx,g=(x-j)/3.1,th=tanh(g),d=(1.-th*th)/3.1;
  float mine=th<0.?-th*c*${RECEDE.toFixed(2)}:-th*pull/tanh((xT-j)/3.1),dm=d*mix(c*.45,pull/tanh((xT-j)/3.1),smoothstep(-1.,0.,g));
  float t=sat((x-3.)/(xT-3.)),pas=-pull*t*t*(3.-2.*t),dp=x>3.&&x<xT?pull*6.*t*(1.-t)/(xT-3.):0.;if(x>xT)mine=-pull;
  return vec2(mix(pas,mine,own),mix(dp,dm+.20*c*ga(x-j,4.6),own));}
`;
