// The axon's space: sizes, the gentle bend, wall radius, microtubule paths. Everything is modelled along a straight +x axis and
// bent at the very end, so each rule exists once in GLSL (for meshes) and once in JS (for motors, anchors, lights, cameras).
// 1 unit = about 1.7 micrometres on the inside scale. Internodes are shortened and the axon is slim, so both fit one picture.
export const L = 4.6;            // node to node
export const GAP = 0.30;         // bare width of a node of Ranvier
export const NM = 0.0006;        // one nanometre
export const R_AX = 0.33, R_NODE = 0.25, R_OUT = 0.52;   // axon radius under myelin, at a node, and outer myelin radius
export const JAM = L / 2;        // possible jam sites repeat every half internode: 0 is the hero node
export const STEP = 8 * NM;      // one motor step: one tubulin dimer
const { sin, cos, abs, exp, round, hypot } = Math;

/** Sideways offset [y,z] of the whole axon at x. A slow kelp-like sway. */
export const bend = (x, t) => [0.34 * sin(x * 0.31 + 0.4) + 0.085 * sin(x * 0.83 + 1.9 + t * 0.21) - 0.21, 0.42 * sin(x * 0.23 + 2.1) + 0.07 * sin(x * 0.71 + t * 0.17) - 0.36];
/** Straight-space point → world point. */
export const toWorld = (p, t) => { const b = bend(p[0], t); return [p[0], p[1] + b[0], p[2] + b[1]]; };
/** Only the hero node swells far (and the middles of the two sleeves beside it a little): one swelling, the one the film names. JavaScript and GLSL below must stay equal. */
export const jamAmp = j => (abs(j) < 1.5 ? 0.55 + 0.45 * sin(j * 2.4 + 1.5708) : 0);
/** 0..1 closeness to the nearest jam site, weighted by how badly that site jams. Follows an ellipse and flares out softly: a balloon, not a diamond. */
export const jamAt = x => { const j = round(x / JAM), d = (x - j * JAM) / 0.50, q = d * d; return exp(-0.35 * q - 0.9 * q * q) * jamAmp(j); };
export const wallR = (x, S) => {   // S = {swell, thin}
  const d = (x - round(x / L) * L) / 0.36, node = exp(-d * d * d * d), J = jamAt(x), b = R_AX + (R_NODE - R_AX) * node;
  return b * (1 - 0.56 * S.thin * (1 - 0.75 * J * S.swell)) * (1 + 0.2 * S.thin * (1 - J * S.swell) * sin(x * 7.3 + 2 * sin(x * 2.1))) + 0.26 * S.swell * J;
};
/** Microtubule centre [y,z] at x. m = [y0, z0, phase, seed]. */
export const tubulePath = (m, x, S) => {
  const k = wallR(x, S) / R_AX, J = jamAt(x) * S.swell, a = 0.009 + 0.02 * J;
  return [m[0] * k + a * sin(x * 4.1 + m[2]) + 0.012 * J * sin(x * 23 + m[2] * 3), m[1] * k + a * cos(x * 3.3 + m[2] * 1.7) + 0.012 * J * cos(x * 19 + m[2] * 5)];
};

/** 0..1 how much of the smallest detail (walkers, side arms, bead relief) is worth drawing: all of it inside or through an open window, none from far outside. */
export const detail = p => { if (p.open > 0.01) return 1; const k = Math.min(1, Math.max(0, (p.inside - 0.51) / 0.17)); return k * k * (3 - 2 * k); };

/** Uniforms every axon material shares. uS = swell, thin, inside, glass. uOpen = size of the window in the wall. uAt = where along x the action is, uLook = where the finest detail is. uPulse = signal position in nodes. */
export const U = { uS: [0, 0, 0, 0], uOpen: 0, uAt: 0, uLook: 0, uLate: 0.86, uPulse: -99, uPulse2: -99, uIll: 0, uGain: 1, uMelt: 0, uWall: 1 };
export const GLSL = `
const float LN=${L.toFixed(3)}, GAPW=${GAP.toFixed(3)}, NM=${NM}, R_AX=${R_AX}, R_NODE=${R_NODE}, R_OUT=${R_OUT}, JAMP=${JAM.toFixed(3)};
vec2 bendAt(float x){return vec2(.34*sin(x*.31+.4)+.085*sin(x*.83+1.9+uTime*.21)-.21,.42*sin(x*.23+2.1)+.07*sin(x*.71+uTime*.17)-.36);}
vec2 bendD(float x){return vec2(.1054*cos(x*.31+.4)+.0706*cos(x*.83+1.9+uTime*.21),.0966*cos(x*.23+2.1)+.0497*cos(x*.71+uTime*.17));}
float jamAt(float x){float j=floor(x/JAMP+.5),d=(x-j*JAMP)/.50,q=d*d;return exp(-.35*q-.9*q*q)*(.55+.45*sin(j*2.4+1.5708))*(1.-step(1.5,abs(j)));}
float wall0(float x){float d=(x-floor(x/LN+.5)*LN)/.36;return mix(R_AX,R_NODE,exp(-d*d*d*d));}      /* the healthy wall */
float wallR(float x){float d=(x-floor(x/LN+.5)*LN)/.36,nd=exp(-d*d*d*d),J=jamAt(x),b=mix(R_AX,R_NODE,nd);
  return b*(1.-.56*uS.y*(1.-.75*J*uS.x))*(1.+.2*uS.y*(1.-J*uS.x)*sin(x*7.3+2.*sin(x*2.1)))+.26*uS.x*J;}
vec2 tubulePath(vec4 m,float x){float k=wallR(x)/R_AX,J=jamAt(x)*uS.x,a=.009+.02*J;
  return m.xy*k+vec2(a*sin(x*4.1+m.z)+.012*J*sin(x*23.+m.z*3.),a*cos(x*3.3+m.z*1.7)+.012*J*cos(x*19.+m.z*5.));}
/* the leap: brightness of node k, and where the glow under the sleeves is right now */
float flare1(float p,float k){float d=p-k;return d<0.?exp(-d*d*60.):max(exp(-d*2.6)*1.08-.08,0.);}
float flare(float k){return max(flare1(uPulse,k),flare1(uPulse2,k));}
float leapX(float p){float k=floor(p),f=p-k;return LN*(k+smoothstep(.05,.9,f));}
`;
/** World-space bend for any material whose vertices are already in straight space. */
export const BEND = GLSL + `
void deformWorld(inout vec3 p,inout vec3 n,VIn v){vec2 d=bendD(p.x);p.yz+=bendAt(p.x);n=normalize(vec3(n.x-dot(n.yz,d),n.yz));}
`;
/** JS twins of flare() and leapX() for the point lights. Before the pulse lands (d < 0) a node swells for about a quarter of a leap, 0.15 to 0.2 s in the film: any faster and the whole picture jumps to gold. */
export const flare = (p, k) => { const d = p - k; return d < 0 ? exp(-d * d * 60) : Math.max(exp(-d * 2.6) * 1.08 - 0.08, 0); };
export const leapX = p => { const k = Math.floor(p), f = Math.min(1, Math.max(0, (p - k - 0.05) / 0.85)); return L * (k + f * f * (3 - 2 * f)); };
/** Tube grid along x for vertex-shader modelling: pos = (x, cos a, sin a), uv = (0..1 along, 0..1 around). xs = list of x. */
export function grid(xs, sides, flag = 0) {
  const n = xs.length, w = sides + 1, pos = new Float32Array(n * w * 3), nrm = new Float32Array(n * w * 3), uv = new Float32Array(n * w * 2), col = new Float32Array(n * w * 4), idx = new Uint32Array((n - 1) * sides * 6); let k = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < w; j++) { const o = i * w + j, a = j / sides * 2 * Math.PI, c = cos(a), s = sin(a); pos.set([xs[i], c, s], o * 3); nrm.set([0, c, s], o * 3); uv.set([i / (n - 1), j / sides], o * 2); col.set([1, 1, 1, flag], o * 4); }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) { const a = i * w + j, q = flag ? [a, a + w, a + w + 1, a, a + w + 1, a + 1] : [a, a + 1, a + w + 1, a, a + w + 1, a + w]; idx.set(q, k); k += 6; }
  return { pos, nrm, uv, col, idx };
}
export const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
export { hypot };
