// Where everything sits. One unit is about one micrometre (cleft, vesicles and molecules are drawn 2 to 4 times larger so they can be seen).
// Flat coordinates: x along the muscle fibre, h height above its surface, w distance around it. bend() wraps them onto the cylinder.
import { curve, mix3, lerp, clamp, noise3, hash1 } from '../../../engine/math.js';

export const R = 15;            // fibre radius
export const CLEFT = 0.34;      // gap between nerve ending and muscle
export const CUT = 0.28;        // the cut-away plane sits at z = CUT, in front of the middle of the hero contact
export const FOLD = 0.3;        // distance between two folds of the muscle membrane
export const VES = 0.056;       // vesicle radius

export const bend = (x, h, w) => { const a = w / R, r = R + h; return [x, r * Math.cos(a) - R, r * Math.sin(a)]; };
export const up = w => [0, Math.cos(w / R), Math.sin(w / R)];

/** The coin-shaped contacts. 0 is the hero. ax, aw half sizes; top height above the fibre. */
export const CONTACTS = [
  { x: 0, w: 0, ax: 1.8, aw: 1.62, rot: 0, top: 1.12 },
  { x: -4.5, w: -1.0, ax: 1.5, aw: 1.3, rot: 0.5, top: 1.0 },
  { x: -8.3, w: 0.9, ax: 1.35, aw: 1.5, rot: -0.3, top: 0.95 },
  { x: -5.9, w: 4.3, ax: 1.45, aw: 1.2, rot: 0.2, top: 0.95 },
  { x: 3.9, w: -2.7, ax: 1.55, aw: 1.3, rot: -0.5, top: 1.02 },
  { x: 7.7, w: -1.1, ax: 1.4, aw: 1.55, rot: 0.3, top: 0.95 },
  { x: -2.1, w: -5.3, ax: 1.6, aw: 1.35, rot: 0.1, top: 1.05 },
  { x: 1.7, w: -8.3, ax: 1.4, aw: 1.3, rot: 0.6, top: 0.95 },
  { x: 5.4, w: 3.1, ax: 1.35, aw: 1.2, rot: 0.8, top: 0.9 },
];
export const GUTTER = 0.55;     // how deep a contact sits in the fibre
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Normalised distance from the middle of contact i: below 1 is inside. Same formula in GLSL below. */
const CS = CONTACTS.map(c => [Math.cos(c.rot), Math.sin(c.rot)]);
export function rim(i, x, w) { const c = CONTACTS[i], X = x - c.x, W = w - c.w; if (X * X + W * W > 9) return 9; const cs = CS[i][0], sn = CS[i][1], a = (X * cs + W * sn) / c.ax, b = (W * cs - X * sn) / c.aw; return Math.sqrt(a * a + b * b) * (1 + 0.06 * Math.sin(a * 2.1 + i * 1.7) + 0.06 * Math.sin(b * 2.7 + i * 2.3)); }
const dip = e => { if (e > 1.8) return 0; const q = (e - 1.22) / 0.13; return -GUTTER * (1 - sm(0.62, 1.14, e)) + (q > -4 && q < 4 ? 0.13 * Math.exp(-q * q) : 0); };
export const gutter = (x, w) => { let h = 0; for (let i = 0; i < CONTACTS.length; i++) h += dip(rim(i, x, w)); return h; };
export const heroGutter = (x, w) => dip(rim(0, x, w));

/** Up to three contacts packed for the shader: only those a branch can touch. */
export const contactArray = ids => new Float32Array(Array.from({ length: 3 }, (_, k) => { const c = CONTACTS[ids[k]]; return c ? [c.x, c.w, c.ax, c.aw, c.rot, ids[k]] : [999, 999, 1, 1, 0, 0]; }).flat());

/** GLSL shared by many materials. Needs uniform float uCut (0..1). */
export const GLSL = `
const float R=${R.toFixed(3)},CLEFT=${CLEFT.toFixed(3)},CUTZ=${CUT.toFixed(3)};
vec3 unroll(vec3 P){vec2 q=vec2(P.y+R,P.z);return vec3(P.x,length(q)-R,atan(q.y,q.x)*R);}
vec3 rollup(vec3 u){float a=u.z/R,r=R+u.y;return vec3(u.x,r*cos(a)-R,r*sin(a));}
/* The cut-away is a round window with a wavy, living edge. It grows out from the front of the hero contact as c goes 0 to 1.
   cutKeep: 1 = keep, 0 = removed. cutRim: 1 on the edge of the window, fading outwards */
float cutR(vec3 P){return length((P-vec3(0,-.35,CUTZ+1.25))*vec3(.85,.8,1.))+.45*(vnoise(P*1.2)-.5)+.10*(vnoise(P*5.)-.5);}
float cutQ(float c){return c*11.-.35;}
float cutKeep(vec3 P,float c){if(c<=0.||P.z<=CUTZ)return 1.;if(c>.95)return 0.;float q=cutQ(c);return smoothstep(q-.02,q+.03,cutR(P));}
float cutRim(vec3 P,float c){if(c<=0.||c>.95||P.z<=CUTZ)return 0.;float k=(cutR(P)-cutQ(c))/.10;return k<-.5?0.:exp(-k*k)+.25*exp(-max(k,0.)*.35);}
/* a thin line of light where something is sliced open */
float cutEdge(vec3 P,float w,float c){return c<=0.?0.:ramp(w,w*.2,abs(P.z-CUTZ))*(1.-cutKeep(vec3(P.xy,CUTZ+.02),c));}
/* packed round heads (lipids, granules): offset from the middle of the nearest cell in .xy, its number in .zw */
vec4 hexCell(vec2 p){const vec2 s=vec2(1.,1.7320508);vec4 c=floor(vec4(p,p-vec2(.5,.8660254))/s.xyxy)+.5;vec4 h=vec4(p-c.xy*s,p-(c.zw+.5)*s);return dot(h.xy,h.xy)<dot(h.zw,h.zw)?vec4(h.xy,c.xy):vec4(h.zw,c.zw+.5);}
/* thin bright veins, 0..1: how the electrical wave looks on a membrane */
float veins(vec3 p){float a=vnoise(p)+.35*vnoise(p*2.7+4.);return pow(sat(1.-abs(a-.67)*5.),3.);}
float smax2(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return max(a,b)+h*h*k*.25;}
`;
/** Vertex-side twin of gutter(). uCt holds up to three contacts. */
export const GUTTER_GLSL = `
float dip1(vec2 p,int o){vec2 d=p-vec2(uCt[o],uCt[o+1]);float cs=cos(uCt[o+4]),sn=sin(uCt[o+4]),I=uCt[o+5];vec2 q=vec2(d.x*cs+d.y*sn,d.y*cs-d.x*sn)/vec2(uCt[o+2],uCt[o+3]);
  float e=length(q)*(1.+.06*sin(q.x*2.1+I*1.7)+.06*sin(q.y*2.7+I*2.3)),k=(e-1.22)/.13;return -${GUTTER.toFixed(3)}*(1.-smoothstep(.62,1.14,e))+.13*exp(-k*k);}
float gutterH(vec2 p){return dip1(p,0)+dip1(p,6)+dip1(p,12);}
`;

// ---- the nerve's path --------------------------------------------------------------------------
const F1 = [3.2, 2.5, -5.4], HEMI = [6.3, 5.6, -9.6];       // main fork; end of the last myelin sleeve (flat coordinates)
const at = (i, h = 0.28) => [CONTACTS[i].x, h, CONTACTS[i].w];
/** Branches in flat coordinates. contacts: [index, 'end' or 'pass']. keep: how much of the branch is left when fully withdrawn. go: when it lets go (share of retract). */
const B = [
  { name: 'trunk', from: -1, r: [0.62, 0.42], keep: 1, go: [0, 1], pts: [HEMI, [5.4, 4.3, -8.4], [4.3, 3.2, -6.9], F1], contacts: [] },
  { name: 'hero', from: 0, r: [0.34, 0.24], keep: 0.4, go: [0.05, 1], pts: [F1, [2.0, 2.05, -4.0], [0.75, 1.45, -2.75], [0.1, 0.62, -1.75], [0, 0.32, -0.9], [0, 0.28, 0.2], [0, 0.28, 1.6]], contacts: [[0, 'end']] },
  { name: 'right', from: 0, r: [0.32, 0.18], keep: 0.22, go: [0.1, 0.92], pts: [F1, [3.6, 1.7, -4.4], at(4), [5.2, 0.7, -2.2], [6.4, 0.5, -1.5], at(5), [8.9, 0.26, -0.5]], contacts: [[4, 'pass'], [5, 'end']] },
  { name: 'rightFront', from: 2, at: 4, r: [0.2, 0.15], keep: 0, go: [0, 0.42], pts: [at(4), [4.6, 0.75, -1.0], [5.1, 0.62, 0.9], [5.3, 0.4, 2.0], at(8), [5.6, 0.24, 4.2]], contacts: [[8, 'end']] },
  { name: 'left', from: 0, r: [0.33, 0.17], keep: 0.26, go: [0.08, 1], pts: [F1, [1.6, 1.7, -6.2], [-0.4, 0.8, -6.0], at(6), [-3.4, 0.72, -3.7], [-4.0, 0.6, -2.3], at(1), [-5.9, 0.7, 0.1], [-7.2, 0.45, 0.7], at(2), [-9.4, 0.24, 1.3]], contacts: [[6, 'pass'], [1, 'pass'], [2, 'end']] },
  { name: 'leftFront', from: 4, at: 1, r: [0.2, 0.15], keep: 0, go: [0, 0.4], pts: [at(1), [-5.0, 0.75, 0.7], [-5.5, 0.62, 2.2], [-5.8, 0.4, 3.2], at(3), [-6.1, 0.24, 5.4]], contacts: [[3, 'end']] },
  { name: 'back', from: 0, r: [0.3, 0.2], keep: 0.3, go: [0.05, 0.8], pts: [F1, [2.9, 1.5, -6.9], [2.4, 0.55, -7.6], at(7), [0.7, 0.26, -8.9]], contacts: [[7, 'end']] },
];
const N = 14;                    // control points per branch handed to the shader
export const BRANCHES = B.map(b => {
  const c = curve(b.pts.map(p => bend(...p))), pts = Array.from({ length: N }, (_, i) => c.at(i / (N - 1))), near = q => { let best = 0, d = 1e9; for (let i = 0; i <= 200; i++) { const p = c.at(i / 200), e = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (e < d) { d = e; best = i / 200; } } return best * c.length; };
  return { ...b, curve: c, len: c.length, ids: [...(b.at === undefined ? [] : [b.at]), ...b.contacts.map(q => q[0])], ctrl: new Float32Array([pts[0].map((v, k) => 2 * v - pts[1][k]), ...pts, pts[N - 1].map((v, k) => 2 * v - pts[N - 2][k])].flat()), blobs: b.contacts.map(([i, kind]) => ({ i, kind, d: near(bend(...at(i))), c: CONTACTS[i] })) };
});
BRANCHES.forEach(b => { const p = BRANCHES[b.from]; b.D0 = !p ? 0 : b.at === undefined ? p.D0 + p.len : p.D0 + p.blobs.find(q => q.i === b.at).d; });
export const REACH = Math.max(...BRANCHES.map(b => b.D0 + b.len));   // farthest point of the ending, measured from the last myelin
export const NCTRL = N;

/** The myelinated nerve fibre that brings the message in, from off screen to the heminode (world coordinates). */
export const ROOT = curve([[30, 24, -40], [22, 17.5, -30], [14.5, 11.2, -20], [9.6, 7.6, -14], bend(...HEMI)]);

// ---- the folded membrane under the hero contact ------------------------------------------------
// Slow wander of the folds along w, and the depth of each fold, are tabulated once: the mesher asks for them millions of times.
const TN = 512, TW = 2.8, tab = f => { const T = new Float32Array(TN + 2); for (let k = 0; k < TN + 2; k++) T[k] = f((k / TN * 2 - 1) * TW); return w => { const q = (w / TW + 1) * 0.5 * TN, k = q < 0 ? 0 : q > TN ? TN : q | 0; return T[k] + (T[k + 1] - T[k]) * (q - k); }; };
const wander = tab(w => 0.13 * noise3(w * 0.75, 3.3, 0) + 0.035 * noise3(w * 2.6, 1.7, 9)), NF = 20, fold = Array.from({ length: NF }, (_, k) => { const i = k - NF / 2, r1 = hash1(i + 3), r2 = hash1(i * 1.7 + 41), r3 = hash1(i * 2.3 + 17); return { r1, r2, fork: r3 > 0.42, D: tab(w => 0.78 + 0.42 * r1 + 0.22 * noise3(w * 1.3, i * 5.1, 1.5)) }; });
/** Distance to the nearest groove between folds, negative inside it. depth is measured from the gutter floor. */
export function groove(x, w, depth, e = rim(0, x, w)) {
  if (e >= 1.06) return 1; const m = 1 - sm(0.82, 1.06, e), u = x + wander(w) + 0.025 * Math.sin(depth * 4.5 + w * 2.2 + x * 0.7), i = Math.floor(u / FOLD), a0 = u - (i + 0.5) * FOLD, F = fold[clamp(i + NF / 2, 0, NF - 1)];
  const D = F.D(w) * Math.sqrt(m), t = depth / D; let a = Math.abs(a0 - (F.r2 - 0.5) * 0.1 * t * t);
  if (F.fork) a = Math.abs(a - 0.078 * sm(0.42 + 0.16 * F.r1, 0.92, t));                                                         // many grooves fork near the bottom
  const q = depth / 0.045, hw = 0.03 + (q < 3 ? 0.024 * Math.exp(-q * q) : 0) + 0.018 * sm(0.55, 0.95, t);
  return Math.max(a - hw, (depth - D) * 0.9);
}
const smaxJ = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
/** Signed distance to the hero's folded muscle membrane, negative inside the muscle. Flat coordinates. */
export function folds(x, h, w, e = rim(0, x, w)) { const d0 = h - dip(e); if (d0 > 0.2 || d0 < -1.9) return d0; return smaxJ(d0, -groove(x, w, -d0, e), 0.045); }
/** A softer height map of the same folds, for the other contacts (seen from farther away). */
export function shallowFolds(i, x, w) {
  const c = CONTACTS[i], e = rim(i, x, w), m = 1 - sm(0.8, 1.05, e), t = c.rot * 1.3 + i, u = (x - c.x) * Math.cos(t) + (w - c.w) * Math.sin(t), v = (w - c.w) * Math.cos(t) - (x - c.x) * Math.sin(t);
  const a = (u + 0.16 * noise3(v * 0.8, i * 3.1, 0.5) + 0.04 * noise3(v * 2.7, u, i)) / FOLD, q = Math.abs(a - Math.floor(a) - 0.5) * 2; return { m, crest: m * sm(0.16, 0.42, q), h: gutter(x, w) - m * 0.34 * (1 - sm(0.05, 0.38, q)) };
}
