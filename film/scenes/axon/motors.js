// Motor proteins that really walk, and what they carry. Geometry is modelled in nanometres; positions are worked out here, in closed form.
import { C } from '../../palette.js';
import { ico, sphere, tube, merge, instances, displace, paint, transform, computeNormals } from '../../../engine/geo.js';
import { Field, prim, meshField } from '../../../engine/sdf.js';
import { rng, rgb, mixHex, mul, add, sub, mad, norm, cross, len, noise3, quat, mat4, clamp, lerp, smooth, TAU } from '../../../engine/math.js';
import { NM, JAM, STEP, U, GLSL, tubulePath, wallR, R_AX, detail } from './space.js';
import { TUBES, R_TUB } from './inside.js';

// ---- tunables --------------------------------------------------------------------------------
const GAIT = { swing: 0.42, lift: 6.5, side: 4.2 };           // part of a step spent swinging, how high and how far sideways the free foot goes (nm)
const REACH = 1.45, SQUEEZE = 0.15;                           // how far upstream a jam is felt, and how much of the spacing is left inside it
/** Tracks: which tubule, which protofilament side, direction, speed in steps per flow unit, and the cargo riding on it (x in units, start). */
const TRACKS = [
  { mt: 0, up: [0.94, 0.34], dir: 1, v: 2.4, load: [['mito', 0.30, 1.0], ['ves', -0.14, 1], ['mito', -0.6, 0.9], ['gran', 0.78, 1], ['ves', -1.02, 1.1]], jam: 0.45 },
  { mt: 0, up: [-0.93, 0.36], dir: -1, v: 2.6, load: [['endo', 0.60, 0.62], ['ves', 1.10, 0.8], ['endo', -0.3, 0.6], ['ves', -0.8, 0.8]], jam: 0.2 },
  { mt: 1, up: [-0.75, 0.66], dir: -1, v: 3.4, load: [['endo', 0.40, 1.0], ['ves', 0.9, 0.9], ['mito', -0.98, 0.72], ['endo', -0.42, 0.8]], jam: 0.15 },
  { mt: 3, up: [0.75, -0.66], dir: 1, v: 4.4, load: [['ves', 0.1, 0.9], ['gran', -0.35, 0.85], ['ves', -0.75, 1], ['ves', 0.62, 0.8]], jam: 0.55 },
  { mt: 4, up: [-0.2, -0.98], dir: -1, v: 5.0, load: [['ves', -0.12, 0.85], ['endo', 0.48, 0.75], ['ves', 0.9, 1], ['ves', -0.7, 0.8]], jam: 0.3 },
  { mt: 5, up: [0.9, 0.42], dir: 1, v: 5.6, load: [['mito', 0.54, 0.8], ['ves', -0.1, 1], ['gran', -0.66, 0.9], ['ves', 1.0, 1]], jam: 2 },
  { mt: 2, up: [0.86, -0.5], dir: 1, v: 4.0, load: [['ves', 0.36, 0.8], ['ves', -0.3, 0.7], ['gran', -0.9, 0.7]], jam: 0.65 },
];
/** The lane past the pile: a track of its own that is never held. It is there only while `pass` runs, at the pace of `pass`, and the pile leaves LANE free for it: y, z from .. to (from the load towards the lens, so it is in plain view), room. */
const PAST = { mt: 38, up: [0.05, 1], dir: 1, v: 10, load: [['mito', -1.34, 0.92], ['endo', -0.80, 0.8], ['ves', -0.24, 1], ['ves', 0.38, 1]], jam: 2, past: true }, LANE = [0.115, 0, 0.04, 0.040];
/** The hero kinesin in closed form, for cameras and footstep sounds: where its cargo is, and how many steps it has taken. */
export const hero = { x: flow => 0.30 + (2.4 * flow + 0.30 * Math.sin(flow * 1.7 + 10)) * STEP, steps: flow => (hero.x(flow) - 2 * NM) / STEP };
const NEAR = 0.30, NEAR_PILE = { mito: 0.03, ves: 0.17, endo: 0.17, gran: 0 };                                            // cargo within this distance of the action gets the fine shapes
const CORE = [0.21, 0.15, 0.15];                              // queued cargo inside this ellipsoid is swallowed by the pile
const COME = 0.95, SLIDE = 0.64;                              // how far away the pieces of a jam start (units), and over how much of `stall` each one slides in
const FREE = 20;                                              // more tracks on other tubules, picked automatically
const FAT = 1.12, SHORT = 0.84;                               // a tired mitochondrion is rounder than a healthy one
const SIZE = { mito: { r: 50, half: 165 }, ves: { r: 36, half: 40 }, endo: { r: 52, half: 56 }, gran: { r: 38, half: 46 } };
const KIN = 32, DYN = 52, HEAD = 1.22;                                     // gap between track and cargo for each motor (nm), and how much larger than life the kinesin feet are

// ---- geometry in nm ----------------------------------------------------------------------------
const colr = (g, c, a = 1) => { const q = typeof c === 'function' ? c : () => [...rgb(c), a]; return paint(g, q); };
const at = (g, p, s = 1, q = quat.id()) => transform(g, mat4.trs(p, q, s));
const blobs = (list, k, cell, color, pad = 2) => { const f = new Field(); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const [p, r] of list) { const R = Array.isArray(r) ? Math.max(...r) : r; f.add(Array.isArray(r) ? prim.ellipsoid(p, r) : prim.sphere(p, r), { k }); lo = lo.map((v, i) => Math.min(v, p[i] - R - pad)); hi = hi.map((v, i) => Math.max(v, p[i] + R + pad)); } return meshField(f, [lo, hi], cell * 1.35, { color }); };   /* 1.35: one knob for how fine all proteins are */
function geometry() {
  const pink = rgb(C.kinesin), rose = rgb('#ff9adf'), mag = rgb('#d42aa6'), amber = rgb(C.dynein), honey = rgb('#ffcf7a'), rust = rgb('#e0631e');
  const mixC = (a, b, k) => a.map((v, i) => lerp(v, b[i], clamp(k)));
  // kinesin head: pear-shaped, one flat side on the track, a pocket for ATP at the front
  const head = blobs([[[0, 3.6, 0], [4.1, 3.3, 3.2]], [[2.6, 5.0, 0.8], 2.2], [[-2.7, 4.6, -0.8], 2.0], [[0.4, 1.2, 1.9], 1.3], [[0.6, 1.2, -1.9], 1.3], [[-1.6, 1.3, 0.3], 1.4], [[1.4, 6.6, -0.9], 1.5]], 1.1, 0.5, (x, y, z) => [...mixC(mixC(mag, pink, y / 4), rose, (y - 5) / 3), 1]);
  // coiled coil: two strands twisted round y, one unit long, stretched to length per instance
  const ropeUnit = (r, N = 26, sd = 5) => merge([0, Math.PI].map(ph => { const P = [], Q = [], I = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= sd; j++) { const u = i / N, a = u * TAU * 2.5 + ph, b = j / sd * TAU, c = Math.cos(b), d = Math.sin(b); P.push(Math.cos(a) + c * r, u, Math.sin(a) + d * r); Q.push(c, 0, d); if (i < N && j < sd) { const o = i * (sd + 1) + j; I.push(o, o + sd + 1, o + sd + 2, o, o + sd + 2, o + 1); } } const n = P.length / 3; return { pos: new Float32Array(P), nrm: new Float32Array(Q), uv: new Float32Array(n * 2), col: new Float32Array(n * 4).fill(1), idx: new Uint32Array(I) }; }));
  const rope = ropeUnit(1.15), lk = tube([[0, 0, 0], [0, 1, 0]], 1, { seg: 6, sides: 10, caps: false });
  const tail = blobs([[[-3.4, 0, 0], 2.8], [[3.4, 0.3, 0.6], 2.8], [[0, -2.2, 0], 2.2], [[-5.6, 2.6, 1.4], 2.0], [[5.8, 2.8, -1.2], 2.1], [[0, 2.4, 2.6], 2.0], [[0.6, 2.6, -2.8], 2.0]], 1.6, 0.6, (x, y) => [...mixC(pink, rose, y / 4 + 0.3), 1]);
  // dynein: a ring of six lobes, a foot, and dynactin's short rod
  const ring = (() => { const L = []; for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + 0.3; L.push([[Math.cos(a) * 4.6, Math.sin(a) * 4.6, (i % 2) * 0.8 - 0.4], [2.9, 2.9, 3.1]]); } L.push([[5.4, 5.2, 0], 1.7], [[-6.6, 1.4, 1.0], 1.7]); const g = blobs(L, 1.0, 0.78, (x, y, z) => { const k = (Math.atan2(y, x) / TAU + 1) * 6 % 2; return [...mixC(k < 1 ? amber : honey, rust, 1 - Math.hypot(x, y) / 5.2), 1]; }); return g; })();
  const foot = blobs([[[0, 1.7, 0], [2.6, 1.9, 2.1]], [[1.6, 2.4, 0.4], 1.4], [[-1.6, 2.2, -0.4], 1.4]], 0.9, 0.4, () => [...rust, 1]);
  const rod = (() => { const L = []; for (let i = 0; i < 9; i++) for (const s of [0, 1]) { const a = i * 0.9 + s * Math.PI; L.push([[(i - 4) * 4.4 + s * 2.2, Math.cos(a) * 1.9, Math.sin(a) * 1.9], 2.7]); } L.push([[-21, 1, 0], 3.6], [[21, 0.6, 0], 3.2], [[-8, -5, 1], 2.6], [[-3, -8.5, 0], 2.2], [[4, -5.4, -1], 2.4]); return blobs(L, 0.9, 1.0, (x, y, z) => [...mixC(mixC(rust, amber, (y + 8) / 7), honey, noise3(x * 0.3, y * 0.3, z * 0.3) + 0.3), 1]); })();

  // mitochondrion: smooth outer skin, folded inner membrane (shelves joined to the wall)
  const bendM = x => 9 * Math.sin(x * 0.011 + 0.5) - 4, H = 165, R = 50;
  const skin = tube(Array.from({ length: 21 }, (_, i) => { const x = (i / 20 * 2 - 1) * (H - R); return [x, bendM(x), 0]; }), (u, v) => R + 2.6 * Math.sin(u * 9 + 1) + 1.6 * Math.sin(u * 23), { seg: 48, sides: 36, capRings: 9 });
  const skinLow = tube(Array.from({ length: 21 }, (_, i) => { const x = (i / 20 * 2 - 1) * (H - R); return [x, bendM(x), 0]; }), u => R + 2.6 * Math.sin(u * 9 + 1) + 1.6 * Math.sin(u * 23), { seg: 34, sides: 24, capRings: 6 });
  const inner = (cell, shelves) => { const rr = rng(9), sl = []; for (let i = 0; i < shelves; i++) { const x = lerp(-H + 24, H - 24, (i + 0.5 + rr.range(-0.2, 0.2)) / shelves), a = (i & 1) * Math.PI + rr.range(-0.6, 0.6), tilt = rr.range(-0.14, 0.14); sl.push([x, Math.cos(a), Math.sin(a), tilt, rr.range(-34, -12), rr() * 9]); }
    const f = (x, y, z) => { y -= bendM(x); const rho = Math.hypot(y, z), e = Math.max(Math.abs(x) - (H - R), 0), q = Math.hypot(e, rho) - 43.5; let d = Math.max(q, -(q + Math.max(3.6, cell * 1.5))); /* wall, never thinner than the grid can hold */ for (const s of sl) { const dx = x - s[0] - s[3] * (y * s[1] + z * s[2]) - 2.2 * Math.sin((y * s[2] - z * s[1]) * 0.07 + s[5]); if (dx > 16 || dx < -16) continue; const slab = Math.abs(dx) - Math.max(2.9, cell * 0.75), lim = -(y * s[1] + z * s[2]) + s[4], g = Math.max(slab, q + 1, lim); const h = Math.max(3 - Math.abs(d - g), 0) / 3; d = Math.min(d, g) - h * h * h * 0.5; } return d; };
    /* open the wall towards +z so the shelves can be seen through the clear skin. The opening is a smooth solid that is subtracted, so its edge is clean on any grid */ const wall = 42.5 - Math.max(3.6, cell * 1.5), cut = (x, y, z) => Math.max(f(x, y, z), Math.min(Math.hypot(y - bendM(x), z) + Math.max(Math.abs(x) - (H - R), 0) - wall, z + 8, H - R + 6 - Math.abs(x)));      // the round ends stay closed, so it also looks right end-on
    return computeNormals(meshField(cut, [[-H - 4, -66, -56], [H + 4, 66, 56]], cell, { color: (x, y, z) => { const k = 0.5 + z / 70 + 0.5 * noise3(x * 0.05, y * 0.05, z * 0.05); return [...mixC(mixC(rgb('#8f1238'), rgb('#ff5a2c'), k * 2), rgb('#ffc061'), k * 2 - 1), 1]; }, slack: 1.8 })); };
  const mitoIn = inner(4.2, 19), mitoLow = inner(7.8, 11);
  // vesicle: lipid bag, coat of membrane proteins, contents
  const rv = rng(31), fuzz = (n, R, a, b, cols, hgt, base = ico(1, 1)) => { const out = []; for (let i = 0; i < n; i++) { const y = 1 - 2 * (i + 0.5) / n, s = Math.sqrt(1 - y * y), q = i * 2.39996 + rv() * 0.7, d = [s * Math.cos(q), y, s * Math.sin(q)], r = rv.range(a, b), h = r * rv.range(0.5, hgt), rot = quat.between([0, 1, 0], d); out.push(colr(at(base, mul(d, R + h * 0.55), [r, r * rv.range(0.9, 1.6), r], rot), mixHex(rv.pick(cols), '#ffffff', rv() * 0.12))); if (hgt > 1.4 && rv() < 0.5) out.push(colr(at(base, mul(d, R + h * 0.55 + r * 1.9), r * 0.8, rot), rv.pick(cols))); } return merge(out); };
  const seeds = (n, R, a, b, cols, base = ico(1, 1)) => merge(Array.from({ length: n }, () => { const d = rv.dir(), p = mul(d, Math.cbrt(rv()) * R), r = rv.range(a, b); return colr(at(base, p, r), rv.pick(cols)); }));
  const tiny = ico(1, 0), ball = displace(ico(1, 3), (p, n) => mad(p, n, 0.035 * noise3(p[0] * 2, p[1] * 2, p[2] * 2)));
  const ves = { skin: at(ball, [0, 0, 0], 36), solid: merge([fuzz(64, 35, 2.2, 3.8, ['#8fe04a', '#c9ff7a', '#4fc46a', '#f2ffb0'], 1.9), seeds(46, 26, 3.0, 5.2, ['#e8ff9a', '#a8ff6a', '#ffffff'], tiny)]) };
  const endo = { skin: at(ball, [0, 0, 0], 52), solid: merge([fuzz(74, 51, 2.6, 4.6, ['#4f7dff', '#8fc4ff', '#7a5cff', '#bfe4ff'], 1.7), seeds(13, 33, 8, 14, ['#7fb0ff', '#b79bff', '#5fd6ff', '#ff9fd0'])]) };
  // the same two for further away: fewer, simpler beads
  ves.low = merge([fuzz(44, 35, 2.8, 4.2, ['#8fe04a', '#c9ff7a', '#4fc46a', '#f2ffb0'], 1.3, tiny), seeds(18, 25, 4.5, 6.5, ['#e8ff9a', '#a8ff6a', '#ffffff'], tiny)]); endo.low = merge([fuzz(50, 51, 3.4, 5.2, ['#4f7dff', '#8fc4ff', '#7a5cff', '#bfe4ff'], 1.3, tiny), seeds(9, 32, 10, 15, ['#7fb0ff', '#b79bff', '#5fd6ff', '#ff9fd0'])]);
  // RNA granule: a clump of proteins with loops of RNA
  const gran = (() => { const rr = rng(8), L = []; for (let i = 0; i < 46; i++) { const d = rr.dir(); L.push([mul(d, 26 * Math.cbrt(rr())), rr.range(6.5, 11)]); } const g = blobs(L, 3, 4.1, (x, y, z) => { const k = noise3(x * 0.08, y * 0.08, z * 0.08) + 0.5; return [...mixC(rgb('#e0338f'), rgb('#ffa6da'), k), 1]; }); const loops = []; for (let i = 0; i < 11; i++) { const d = rr.dir(), e = norm(cross(d, rr.dir())), P = [0.72, 0.95, 1.25, 1.2, 0.98, 0.72].map((k, j) => add(mul(d, 34 * k), mul(e, (j - 2.5) * 4.4))); loops.push(colr(tube(P, 1.5, { seg: 18, sides: 5 }), '#ffd3f0')); } return merge([g, ...loops]); })();
  return { head, rope, lk, tail, ring, foot, rod, skin, skinLow, mitoIn, mitoLow, ves, endo, gran };
}

// ---- walking -----------------------------------------------------------------------------------
const mod = (a, b) => a - b * Math.floor(a / b), eio = t => t * t * (3 - 2 * t);
/** Feet for a walker that has taken s steps: [forward (in steps), lift 0..1, side −1..1] for foot 0 and 1, plus where the neck is. */
function gait(s) {
  const k = Math.floor(s), f = s - k, q = clamp(f / GAIT.swing), g = eio(q), up = Math.sin(Math.PI * q), sw = (k & 1) ? 0 : 1;      // the foot at site k stays, the other passes it: k−1 → k+1
  const a = [k, 0, 0], b = [k - 1 + 2 * g + 0.10 * Math.sin(Math.PI * q) * q, up, up * (sw ? 1 : -1)]; return { feet: sw ? [a, b] : [b, a], neck: k - 0.5 + eio(clamp(f / 0.62)), up };
}
/** Dynein shuffles: one foot stays in front, the other behind, and they move in turn by two sites. [site, lift] for the front and the rear foot. */
function shuffle(s) {
  const k = Math.floor(s), q = clamp((s - k) / (GAIT.swing * 1.25)), g = 2 * eio(q), up = Math.sin(Math.PI * q), odd = k & 1;
  return [[odd ? k + 1 : k + g, odd ? 0 : up], [odd ? k - 2 + g : k - 1, odd ? up : 0]];
}
const basis = (X, Y, Z) => { const m = [X[0], X[1], X[2], Y[0], Y[1], Y[2], Z[0], Z[1], Z[2]], t = m[0] + m[4] + m[8]; let q; if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m[5] - m[7]) / s, (m[6] - m[2]) / s, (m[1] - m[3]) / s, s / 4]; } else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; q = [s / 4, (m[1] + m[3]) / s, (m[6] + m[2]) / s, (m[5] - m[7]) / s]; } else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; q = [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[6] - m[2]) / s]; } else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; q = [(m[6] + m[2]) / s, (m[5] + m[7]) / s, s / 4, (m[1] - m[3]) / s]; } return q; };

/** Growable instance stream. */
class Crowd {
  constructor(max) { this.max = max; this.n = 0; this.pos = new Float32Array(max * 4); this.rot = new Float32Array(max * 4); this.scl = new Float32Array(max * 3); this.dat = new Float32Array(max * 4); this.col = new Float32Array(max * 4).fill(1); }
  reset() { this.n = 0; }
  put(p, q, s = 1, sx = 1, sy = 1, sz = 1, d = 0, c = null) { const i = this.n; if (i >= this.max) return; this.n++; this.pos[i * 4] = p[0]; this.pos[i * 4 + 1] = p[1]; this.pos[i * 4 + 2] = p[2]; this.pos[i * 4 + 3] = s * NM; this.rot.set(q, i * 4); this.scl[i * 3] = sx; this.scl[i * 3 + 1] = sy; this.scl[i * 3 + 2] = sz; this.dat[i * 4] = d; if (c) this.col.set(c, i * 4); }
  /** A rope from a to b (world units). */
  link(a, b, w, c) { w *= this.thick ?? 1; const d = sub(b, a), l = len(d) || 1e-9; this.put(a, quat.between([0, 1, 0], d), 1, w, l / NM, w, 0, c); }
  get data() { return { count: this.n, pos: this.pos, rot: this.rot, scl: this.scl, dat: this.dat, col: this.col }; }
}

const JX = [0.02, 0.0, 0.04];                                 // centre of the pile, straight space
export function buildMotors(E) {
  const G = geometry(), blank = instances([{}]), nodes = [], M = {};
  // one material for every solid molecule, one for every membrane bag
  const solid = E.material({
    name: 'molecule', color: '#ffffff', vertexColor: true, instanceColor: true, sss: 0.75, sssColor: '#ff5a6a', trans: 0.35, rough: 0.3, spec: 0.85, rim: 0.45, rimPow: 2.4, rimColor: '#fff0f8', uniforms: { ...U, uGrain: 0.42, uRelief: 1.5 },
    vert: GLSL + `void deform(inout vec3 p,inout vec3 n,VIn v){}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){vec2 d=bendD(p.x);p.yz+=bendAt(p.x);n=normalize(vec3(n.x-dot(n.yz,d),n.yz));}`,
    surf: `void surface(inout Surface s,FIn f){vec3 w=worley(f.L*uGrain);float h=1.-w.x;s.N=bump(s.N,f.P,h,uRelief*${NM});s.albedo*=mix(.55,1.18,smoothstep(.15,.8,h));s.sssCol=mix(s.albedo,uSssCol,.35);s.rimCol=mix(uRimCol,s.albedo*2.,.4);s.emis=s.albedo*.07;s.albedo=mix(s.albedo,s.albedo*vec3(.66,.6,.86),uIll*.55);}` });
  const bag = E.material({
    name: 'bag', color: '#ffffff', instanceColor: true, side: 'front', sss: 0.8, trans: 0.7, rough: 0.27, spec: 0.8, rim: 0.8, rimPow: 1.9, uniforms: { ...U, uClear: 0.35, uMito: 0 },
    vert: GLSL + `void deform(inout vec3 p,inout vec3 n,VIn v){vec3 q=n;p+=n*1.1*sin(dot(q,vec3(3.,5.,4.))+uTime*1.7+v.dat.x*9.);}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){vec2 d=bendD(p.x);p.yz+=bendAt(p.x);n=normalize(vec3(n.x-dot(n.yz,d),n.yz));}`,
    surf: `void surface(inout Surface s,FIn f){vec3 w=worley(f.L*.16);float n=vnoise(f.L*.055+f.dat.x*7.),pore=ramp(.36,.2,w.x)*step(.55,w.z);
  s.N=bump(s.N,f.P,(1.-w.x)*.35+n*1.6+pore,2.*${NM});float nv=sat(dot(s.N,f.V));s.sssCol=s.albedo*vec3(1.,.8,.7);s.rimCol=mix(s.albedo*1.4,vec3(1.),.35);
  s.albedo*=.8+.4*n;s.albedo=mix(s.albedo,mix(s.albedo*1.5,vec3(1.),.3),pore*.7);s.emis=s.albedo*.06;
  s.alpha=sat(uClear+(1.-uClear)*pow(1.-nv,1.5)+.5*pore);s.albedo=mix(s.albedo,s.albedo*vec3(.66,.6,.86),uIll*.55);if(uPass>.5)s.alpha*=.6;}` });
  const crowd = (name, geo, mat, max, u) => { const c = new Crowd(max), m = E.mesh(geo, mat, { name, shadow: !/In$|Low$|link|tail|foot/.test(name), instances: blank, uniforms: u || {} }); /* what sits inside a bag needs no shadow of its own */ nodes.push(m); return M[name] = Object.assign(c, { mesh: m }); };
  crowd('head', G.head, solid, 260); crowd('rope', G.rope, solid, 640, { uGrain: 0.7, uRelief: 0.7 }); crowd('link', G.lk, solid, 260, { uGrain: 0.9, uRelief: 0.5 }); crowd('tail', G.tail, solid, 130); crowd('ring', G.ring, solid, 160); crowd('foot', G.foot, solid, 160); crowd('rod', G.rod, solid, 80);
  crowd('mitoIn', G.mitoIn, solid, 8, { uGrain: 0.30, uRelief: 0.9 }); crowd('mitoLow', G.mitoLow, solid, 76, { uGrain: 0.30, uRelief: 0.9 }); crowd('mitoOut', G.skin, bag, 84, { uClear: 0.2 }); crowd('mitoSkin', G.skinLow, bag, 84, { uClear: 0.2 }); crowd('vesIn', G.ves.solid, solid, 114, { uGrain: 0.3, uRelief: 1.2 }); crowd('vesLow', G.ves.low, solid, 114, { uGrain: 0.3, uRelief: 1.2 }); crowd('vesOut', G.ves.skin, bag, 114, { uClear: 0.36 }); crowd('endoIn', G.endo.solid, solid, 84, { uGrain: 0.3, uRelief: 1.4 }); crowd('endoLow', G.endo.low, solid, 84, { uGrain: 0.3, uRelief: 1.4 }); crowd('endoOut', G.endo.skin, bag, 84, { uClear: 0.26 }); crowd('gran', G.gran, solid, 58, { uGrain: 0.16, uRelief: 2.6 });
  for (const n of ['rope', 'link']) M[n].mesh.set({});
  const PINK = [...rgb(C.kinesin), 1], ROSE = [...rgb('#ff8fd8'), 1], AMB = [...rgb(C.dynein), 1], HON = [...rgb('#ffc46a'), 1], ORANGE = [...rgb('#ff8436'), 1], LIME = [...rgb('#b6f25a'), 1], BLUE = [...rgb('#5f9bff'), 1], WHITE = [1, 1, 1, 1];

  // ---- roster ------------------------------------------------------------------------------------
  const r = rng(19), tracks = TRACKS.map(t => ({ ...t })), used = new Set(tracks.map(t => t.mt)), all = [];
  const close = i => i > 5 && TUBES[i][1] > -0.09 && TUBES[i][0] > -0.22 && TUBES[i][0] < 0.03;      // around and in front of the hero track: small loads only, so the walkers stay in clear view
  for (let i = 6; i < TUBES.length && tracks.length < TRACKS.length + FREE; i++) if (!used.has(i) && r() < 0.8) tracks.push({ mt: i, dir: r() < 0.58 ? 1 : -1, v: r.range(3, 7), jam: r.range(0.1, 0.85), load: Array.from({ length: 4 }, (_, k) => [r.pick(['ves', 'ves', 'gran', 'endo', 'endo', 'mito', 'mito']), -1.1 + k * 0.575 + r.range(-0.12, 0.12), r.range(0.7, 1.1)]) });
  tracks.push({ ...PAST });      // last, so everything above stays where it was
  // a protofilament that leaves the cargo the most room
  const roomFor = (m, d) => { let best = 0, bs = -1e9; for (let p = 0; p < 13; p++) { const a = (p + 0.5) / 13 * TAU, y = TUBES[m][0] + d * Math.cos(a), z = TUBES[m][1] + d * Math.sin(a); let s = 0.31 - Math.hypot(y, z); TUBES.forEach((o, j) => { if (j !== m) s = Math.min(s, Math.hypot(o[0] - y, o[1] - z)); }); if (s > bs) { bs = s; best = p; } } return best; };
  for (const t of tracks) {
    const th = t.up ? (Math.atan2(t.up[1], t.up[0]) + TAU) % TAU : 0; t.pf = t.up ? Math.floor(th / TAU * 13) : roomFor(t.mt, 0.055); t.th = (t.pf + 0.5) / 13 * TAU; t.phase = (0.5 + t.pf * 3 / 13) * 4 * NM + (t.dir > 0 ? 0 : 4 * NM);
    t.head = r.range(0.20, 0.36); const ld = t.load.filter(q => t.past || !close(t.mt) || q[0] === 'ves').map(([type, x, s], i) => ({ t, type, x0: x, s, seed: all.length || i ? r() : 0.5, hero: !all.length && !i, fine: t.load === TRACKS.find(q => q.mt === t.mt && q.dir === t.dir)?.load }));
    all.push(...ld);
  }
  // ---- the pile: what the queues run into. Packed once so that nothing overlaps; every piece has its own moment of arrival on `stall`.
  const pile = (() => {
    const q = rng(63), P = [], kinds = [...Array(24).fill('mito'), ...Array(30).fill('ves'), ...Array(17).fill('endo'), ...Array(9).fill('gran')];
    for (const type of kinds) { const s = type === 'mito' ? q.range(0.85, 1.12) : q.range(0.85, 1.25), z = SIZE[type], a = q() * TAU, b = Math.sqrt(q()); P.push({ type, s, seed: q(), dir: q() < 0.62 ? 1 : -1, r: z.r * s * NM * (type === 'mito' ? 1.07 * FAT : 1.07), h: type === 'mito' ? (z.half * SHORT - z.r * FAT) * s * NM : 0, p: [q.range(-0.26, 0.26), 0.20 * b * Math.cos(a), 0.20 * b * Math.sin(a)], d: norm([1, q.gauss() * 0.42, q.gauss() * 0.42]), roll: q() * TAU }); }
    const balls = c => c.h ? [-1, -0.33, 0.33, 1].map(k => mad(c.p, c.d, k * c.h)) : [c.p];
    for (let it = 0; it < 90; it++) {
      for (const c of P) c.p = [c.p[0] * 0.985, c.p[1] * 0.975, c.p[2] * 0.975];
      for (let i = 0; i < P.length; i++) for (let j = 0; j < i; j++) { const A = P[i], B = P[j], R = A.r + B.r; if (Math.abs(A.p[0] - B.p[0]) > R + A.h + B.h) continue; let w = 0, n = null; for (const a of balls(A)) for (const b of balls(B)) { const d = sub(a, b), l = len(d) || 1e-6; if (R - l > w) { w = R - l; n = mul(d, 1 / l); } } if (n) { A.p = mad(A.p, n, w * 0.5); B.p = mad(B.p, n, -w * 0.5); } }
    }
    P.sort((a, b) => a.p[0] * a.dir * 0.4 + len(a.p) - (b.p[0] * b.dir * 0.4 + len(b.p))); P.forEach((c, i) => { c.on = lerp(0.52, 1, Math.pow((i + 0.5) / P.length, 0.8)); c.lane = balls(c).some(b => Math.hypot(b[1] - LANE[0], b[2] - clamp(b[2], LANE[1], LANE[2])) < c.r + LANE[3]) || (c.p[2] > 0.10 && c.p[0] < -0.10); }); return P;      // the core fills first
  })();
  const SKIN = [ORANGE, [...rgb('#e8906a'), 1], [...rgb('#f2a88a'), 1], [...rgb('#d9684a'), 1]], PALE = [[1, 1, 1, 1], [0.86, 0.80, 0.92, 1], [0.80, 0.72, 0.90, 1], [0.92, 0.86, 0.86, 1]];      // tired mitochondria lose their colour
  const heap = (t, p) => {
    if (p.stall < 0.02 || Math.abs(p.at) > 1.6) return; const lens = p.at + (p.look || 0), far = detail(p) < 0.002, open = 0.75 + 0.35 * p.swell;
    // queued cargo around the pile, as short rows of balls: the pieces give way to it
    const queue = []; for (const c of all) if (c.at && Math.abs(c.at[0] - JX[0]) < 0.6) { const h = c.type === 'mito' ? 115 * c.s * NM : 0, R = SIZE[c.type].r * c.now * NM; for (const b of h ? [-1, -0.33, 0.33, 1] : [0]) queue.push([c.at[0] + b * h, c.at[1], c.at[2], R]); }
    for (const c of pile) {
      const e = smooth(c.on - SLIDE, c.on, p.stall); if (e < 0.004 || (c.lane && p.pass > 0)) continue; const go = Math.pow(1 - e, 1.4), sd = c.seed * 60, fret = 1 + 0.6 * Math.sin(t * 0.9 + sd), n = k => Math.sin(t * k + sd * k) * fret;
      const x = JX[0] + c.p[0] * (0.9 + 0.1 * open) - c.dir * go * COME + NM * 3 * n(2.3), f = lerp(1, 0.62, Math.min(1, go * 3)), pc = [x, JX[1] - 0.035 * Math.min(1, go * 3) + c.p[1] * open * f + NM * 3 * n(2.9), JX[2] - 0.115 * eio(Math.min(1, go * 2.6)) + c.p[2] * open * f + NM * 3 * n(2.6)], k = smooth(1, 0.8, go) * smooth(0.02, 0.10, p.stall);
      const d = norm(add(mul(c.d, 1), [Math.min(1, go * 4) * 3, 0.03 * n(1.7), 0.03 * n(1.9)]));
      let gx = 0, gy = 0, gz = 0; for (const b of c.h ? [-1, -0.33, 0.33, 1] : [0]) { const bx = pc[0] + d[0] * c.h * b, by = pc[1] + d[1] * c.h * b, bz = pc[2] + d[2] * c.h * b; for (const o of queue) { const X = bx - o[0], Y0 = by - o[1], Z0 = bz - o[2], R = c.r + o[3], q = X * X + Y0 * Y0 + Z0 * Z0; if (q >= R * R) continue; const l = Math.sqrt(q) || 1e-6, w = (R - l) / l * (c.h ? 0.42 : 0.8); gx += X * w; gy += Y0 * w; gz += Z0 * w; } }
      const gl = Math.hypot(gx, gy, gz), gs = k / (1 + gl / 0.10); pc[0] += gx * gs; pc[1] += gy * gs; pc[2] += gz * gs;      // a soft limit keeps every shove small and smooth
      const Y = norm(cross([0.1, 0.2, 1], d)), Z = cross(d, Y), rot = quat.mul(basis(d, Y, Z), quat.euler(c.type === 'mito' ? 0.4 * Math.sin(c.roll) - 0.2 : c.roll, 0.03 * n(1.3), 0.03 * n(1.6)));
      const low = far || x - lens > NEAR_PILE[c.type] || x - lens < -NEAR, im = c.type === 'mito' ? Math.floor(c.seed * 3.99) : 0, m = { mito: [M.mitoLow, low ? M.mitoSkin : M.mitoOut, SKIN[im]], ves: [low ? M.vesLow : M.vesIn, M.vesOut, LIME], endo: [low ? M.endoLow : M.endoIn, M.endoOut, BLUE], gran: [M.gran, null, null] }[c.type], sx = c.type === 'mito' ? SHORT : 1, sy = c.type === 'mito' ? FAT : 1;
      m[0].put(pc, rot, c.s * k, sx, sy, sy, c.seed, PALE[im]); if (m[1]) m[1].put(pc, rot, c.s * k, sx, sy, sy, c.seed, m[2]); c.at = pc;
    }
  };
  const heroD = all.find(c => c.t === tracks[1]), A = { kinesin: [0, 0, 0], dynein: [0, 0, 0], cargo: [0, 0, 0], tubule: [0, 0, 0] };

  /** Where cargo c is. Healthy: steady with small hesitations. Stalled: the road ahead of a jam site is squeezed together, so traffic runs up,
   *  queues, creeps and is let through at the front. Always forward, never overtaking on one track, periodic in JAM, so nothing ever jumps. */
  function progress(c, t, p) {
    const T = c.t, flow = T.jam > 1.5 && p.pass > 0 ? p.pass : p.flow, free = c.x0 * T.dir + (T.v * flow + 0.30 * Math.sin(flow * 1.7 + c.seed * 20)) * STEP, s = T.jam > 1.5 ? 0 : smooth(T.jam - 0.30, Math.min(1, T.jam + 0.40), p.stall);
    const D = JAM - mod(free + T.head, JAM), near = 1 - smooth(0.25, REACH, D), held = s * near;                                  // D: free road left to the head of the queue
    let x = free + s * D * near * (1 - SQUEEZE) + held * STEP * 0.42 * Math.sin(t * 2.1 + c.seed * 50) * Math.sin(t * 0.83 + c.seed * 31);
    let X = x * T.dir; X += JAM * Math.round((p.at - X) / JAM); return { X, stuck: held, k: smooth(JAM / 2, JAM / 2 - 0.06, Math.abs(X - p.at)) };
  }
  const place = (c, t, p, S) => {
    if (c.t.past && !(p.pass > 0)) { c.at = null; return; }
    const T = c.t, m = TUBES[T.mt], { X, stuck, k: k0 } = progress(c, t, p), dx = X - p.at, mid = tubulePath(m, X, S), k = k0 * (1 - (T.past ? 0 : smooth(0.45, 0.8, p.stall)) * (1 - smooth(0.78, 1.1, Math.hypot((X - JX[0]) / CORE[0], (mid[0] + 0.06 * Math.cos(T.th) - JX[1]) / CORE[1], (mid[1] + 0.06 * Math.sin(T.th) - JX[2]) / CORE[2])))); c.now = c.s * k; if (k < 0.01 || (dx < -0.7 && p.inside > 0.99)) { c.at = null; return; }
    const dir = T.dir, st = (X - T.phase) / STEP * dir, g = gait(st), er = [0, Math.cos(T.th), Math.sin(T.th)], ez = cross([dir, 0, 0], er), lod = Math.abs(dx - (p.look || 0)) < 0.42 && p.fine_ > 0.002, fineC = lod && Math.abs(dx - (p.look || 0)) < NEAR, isK = dir > 0, sd = c.seed * 60, z = SIZE[c.type], sc = c.s * k;
    const P = (x, y, w) => { const o = tubulePath(m, x, S), h = R_TUB + y * NM; return [x, o[0] + er[1] * h + ez[1] * w * NM, o[1] + er[2] * h + ez[2] * w * NM]; };
    const siteX = q => T.phase + q * STEP * dir, gap = isK ? KIN : DYN, n1 = Math.sin(t * 5.3 + sd), n2 = Math.sin(t * 7.9 + sd * 2), n3 = Math.sin(t * 3.7 + sd * 3), hz = c.hero ? 1 : 1 + stuck;
    // the load: hangs behind the neck, sways and is tugged at every step
    const cy = gap + z.r * c.s + 1.6 * n1 + (isK ? 1.5 : 2.4) * g.up, cw = (3.2 * n3 + 1.6 * n2) * hz + (c.type === 'mito' ? 0 : 3 * Math.sin(st * 1.3)), pc = P(X - dir * NM * (isK ? 4 : -2) + NM * 1.6 * n2 * hz, cy, cw);
    const roll = 0.10 * n3 + 0.05 * n1, q0 = basis([dir, 0, 0], er, ez), tilt = quat.mul(q0, quat.euler(c.type === 'mito' ? 0.5 * Math.sin(t * 0.31 + sd) + (c.hero ? -0.25 : 0) : t * 0.12 * (c.seed - 0.5) + sd, roll + 0.03 * Math.sin(st * TAU), 0.05 * n2 + 0.05 * Math.sin(st * TAU + 1)));
    const col = { mito: [c.fine && fineC ? M.mitoIn : M.mitoLow, fineC ? M.mitoOut : M.mitoSkin, ORANGE], ves: [fineC ? M.vesIn : M.vesLow, M.vesOut, LIME], endo: [fineC ? M.endoIn : M.endoLow, M.endoOut, BLUE], gran: [M.gran, null, null] }[c.type]; col[0].put(pc, tilt, sc, 1, 1, 1, c.seed, WHITE); if (col[1]) col[1].put(pc, tilt, sc, 1, 1, 1, c.seed, col[2]);
    if (c.hero) { A.cargo = pc; A.kinesin = P(siteX(g.neck) + NM * 2.2 * dir, 14, 0); A.tubule = P(X + 0.05, 0, 3); } if (c === heroD) A.dynein = P(siteX(g.neck) + dir * 6 * NM, 24.5, 4); c.at = pc; const kw = k * p.fine_; if (!lod || kw < 0.02) return;
    // one motor in the middle, a second further along for long cargo
    const motors = c.type === 'mito' ? [0, dir * -62] : [0];
    motors.forEach((off, mi) => {
      const s2 = mi ? st + off * dir / 8 + 0.37 : st, w = mi ? gait(s2) : g, xn = siteX(w.neck), yb = (1.0 + 0.8 * w.up);
      if (isK) {
        const neck = P(xn + NM * 2.2 * dir, 13 + yb + 0.5 * n2, 0.7 * n1), top = P(X + off * NM - dir * 3 * NM, gap - 1.5 + 0.6 * n1, 0.4 * cw), hinge = mad(mul(add(neck, top), 0.5), ez, NM * (3.4 + 1.2 * n3));
        w.feet.forEach((f, i) => { const o = P(siteX(f[0]), f[1] * GAIT.lift, f[2] * GAIT.side), pitch = -0.75 * f[1] * (1 - 0.3 * i), q = quat.mul(q0, quat.euler(0.25 * f[2], 0.35 * f[2], pitch)), j = 0.25 * NM * Math.sin(t * 31 + i * 2 + sd); o[0] += j; M.head.put(o, q, kw * HEAD); const tip = add(o, mul(quat.rot(q, [2.2, 6.8, 0]), NM * HEAD)); M.link.link(tip, neck, 0.95, ROSE); });
        M.rope.link(neck, hinge, 1.0, PINK); M.rope.link(hinge, top, 1.0, ROSE); M.tail.put(top, quat.mul(q0, quat.euler(0, 0.4 * n3, 0)), kw);
        if (c.hero && !mi) A.kinesin = neck;
      } else {
        // two rings side by side on thin stalks, tails up to the dynactin rod that holds the load
        const rodP = P(X + off * NM - dir * 2 * NM, gap - 5 + 0.8 * n1, 0.3 * cw), rq = quat.mul(q0, quat.euler(0.2 * n3, 0.06 * n2, 0.06 * n1)); M.rod.put(rodP, rq, 1.0 * kw);
        shuffle(mi ? s2 : st).forEach(([site, up], i) => { const sd2 = i ? -1 : 1, ft = P(siteX(site), up * GAIT.lift * 1.1, sd2 * 1.8 + 2 * up), hub = P(siteX(w.neck) + dir * (sd2 * 9.6 - 4) * NM, 24.5 + 1.0 * n1 * sd2 + 1.8 * up, sd2 * 2.0 + 1.2 * n3);
          const aim = quat.mul(q0, quat.euler(0.10 * sd2, 0.22 * sd2 + 0.12 * n2, -0.25 + 0.30 * up + 0.05 * n1)); M.foot.put(ft, quat.mul(q0, quat.euler(0, 0, -0.5 * up)), kw * 1.15); M.rope.link(mad(ft, er, 2.6 * NM), add(hub, mul(quat.rot(aim, [2.0, -7.6, 0]), NM)), 0.62, HON); M.ring.put(hub, aim, kw * 1.16); const a0 = add(hub, mul(quat.rot(aim, [-1.6, 7.6, 0]), NM)); M.rope.link(a0, add(rodP, mul(quat.rot(rq, [sd2 * 9, -4, sd2]), NM)), 1.0, AMB); });
      }
    });
  };
  return {
    nodes, anchors: A, cargo: all, pile,
    update(t, q) { const p = { ...q, fine_: detail(q) }, S = { swell: p.swell, thin: p.thin }; M.rope.thick = M.link.thick = p.fine_; for (const n in M) M[n].reset(); for (const c of all) place(c, t, p, S); heap(t, p); for (const n in M) M[n].mesh.stream(M[n].data); },
  };
}
