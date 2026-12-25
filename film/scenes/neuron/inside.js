// Neuron scene: inside the cell body. Nucleus with pores and nucleolus, chromatin, ER stacks (Nissl), golgi, mitochondria, vesicles, filaments,
// the TDP-43 specks that leave the nucleus and the clumps they form.
import { C } from '../../palette.js';
import { rgb, rng, mad, norm, add, sub, mul, quat, mix3, dot, len, dist, noise3, cross, lerp, clamp } from '../../../engine/math.js';
import { ico, sphere, tube, torus, displace, instances, merge, paint } from '../../../engine/geo.js';
import { Field, prim, meshField, smax, smin } from '../../../engine/sdf.js';
import { tubes, wander, rounded } from './mesher.js';
import { DIM, WIN, GROUP, bodyDist, cytoSpots, axonAt } from './layout.js';
import { VEIL, DETAIL, SWAY, CALM } from './glsl.js';

const v3 = (hex, g = 1) => `vec3(${rgb(hex, g).map(v => v.toFixed(4)).join(',')})`;
const N = DIM.nucleus, NC = `vec3(${N.c.join(',')})`, fl = v => Number(v).toFixed(4);
export const COUNT = { pores: 210, mitos: 48, vesicles: 170, filaments: 170, ros: 150 };
/** Named places the camera and the labels use. The first mitochondria are placed by hand so the close-up is composed. */
export const SPOT = { mito: [1.0, 0.2, 0.42], mitos: [[1.0, 0.2, 0.42], [0.74, 0.5, 0.52], [1.18, -0.3, 0.3], [0.42, 0.80, 0.42], [1.32, 0.02, 0.1]] };

/** A tiny drift for everything that floats in the cytoplasm. */
const FLOAT = `vec3 floaty(vec3 p,float sd,float t){return vec3(sin(t*.41+sd*40.+p.y*3.),sin(t*.37+sd*70.+p.z*3.),sin(t*.33+sd*90.+p.x*3.));}\n`;
/** Extra light so organelles read through the membrane. */
const INNER = { ao: 0.6 };

/** GLSL point from an array. */
const V3 = p => `vec3(${p.map(v => v.toFixed(4)).join(',')})`;
/** Is q (measured from the centre of the nucleus) between the window and the nucleolus? */
export const inFront = (q, r = DIM.nucleolus.r + 0.015) => { const o = sub(q, sub(DIM.nucleolus.c, N.c)), h = dot(o, WIN); return h > -0.02 && len(mad(o, WIN, -h)) < r; };

export function buildInside(E, dendrites) {
  const R = rng(77), nodes = [], M = {};

  // ---- nucleus ------------------------------------------------------------------------------------------------
  const nucBump = d => 1 + 0.045 * noise3(d[0] * 2.2, d[1] * 2.2, d[2] * 2.2 + 4) - 0.05 * Math.exp(-Math.pow((d[1] + 0.35 * d[0] - 0.62) * 9, 2)) * Math.max(0, d[2] * 0.7 + 0.5);
  const nucGeo = displace(ico(1, 5), (p, n) => mul(n, N.r * nucBump(n)));
  M.nucleus = E.mesh(nucGeo, E.material({
    name: 'nucleus', side: 'double', color: C.nucleus, /* deep indigo glass */ sss: 0.9, sssColor: '#3a16c9', trans: 0.5, rough: 0.3, rim: 0.85, rimPow: 2.2, rimColor: '#b39bff', ...INNER, uniforms: { uOut: 0, uSick: 0, uGold: 0, uCalm: 0, uGroup: 0, uKnot: 0 },
    vert: `void deform(inout vec3 p,inout vec3 n,VIn v){p*=1.+.012*sin(uTime*.8+v.nrm.x*3.)+.01*sin(uTime*.55+v.nrm.y*4.);p-=n*uOut*.03*(1.+sin(v.nrm.y*7.+v.nrm.x*5.));}`,
    surf: VEIL + CALM + `
/* the followed group: the envelope is open at its pore, and clearer in front of the way it takes inside */
const vec3 GA=${V3(GROUP.home)},GB=${V3(GROUP.gate)};
float ajar(){return uGroup*(1.-smoothstep(.55,1.,uKnot));}      // the pore goes back to the size of the others when they are through
float way(vec3 p){vec3 d=GB-GA;float u=sat(dot(p-GA,d)/dot(d,d));return distance(p,GA+d*u);}
void surface(inout Surface s,FIn f){bool inner=!gl_FrontFacing;float nv=sat(dot(f.N,f.V));float a=mix(.26,.97,pow(1.-nv,1.15));if(uGroup>0.){if(distance(normalize(f.L),${V3(GROUP.gateDir)})<${(GROUP.pore * 0.95 / 0.62).toFixed(4)}*(.36*uGroup+.64*ajar()))discard;if(!inner)a*=1.-.62*ajar()*ramp(.46,.20,way(f.L));}veil(inner?1.:a*smoothstep(.05,.4,f.z),inner?1.:5.);
  vec3 q=f.L*5.;float b=fbm(q),w=vnoise(f.L*34.);s.N=bump(s.N,f.P,b*.7+w*.12,.035);vec3 hi=${v3('#8f74ff')},lo=${v3('#3414b8')};
  s.albedo=mix(lo,hi,smoothstep(.3,.72,b)*(.55+.45*pow(1.-nv,.8)));vec3 dead=${v3('#5a5688')};s.albedo=mix(s.albedo,dead*(.6+.6*b),uOut*.72);s.rimCol=mix(s.rimCol,${v3('#8f8ab8')},uOut*.8);s.rim*=1.-.45*uOut;s.sssCol=mix(s.sssCol,${v3('#2c2860')},uOut*.7);
  if(inner){s.albedo*=.55;s.rim=0.;s.trans=0.;}s.emis+=${v3('#5a36ff')}*(inner?.16:.07)*(1.-.85*uOut)*(.4+b)+${v3(C.signal)}*uGold*.22*pow(1.-nv,2.);calm(s,.62);
}` }), { pos: N.c });
  // pores: rings with eightfold symmetry and a dark throat
  const ring = displace(torus(1, 0.30, 32, 6), (p, n) => mad(p, n, 0.15 * (0.5 + 0.5 * Math.cos(8 * Math.atan2(p[2], p[0]))))), throat = paint(displace(ico(0.78, 1), p => [p[0], p[1] * 0.35 - 0.1, p[2]]), () => [0.05, 0.02, 0.16, 1]);
  const pores = Array.from({ length: COUNT.pores }, (_, i) => { const y = 1 - 2 * (i + 0.5) / COUNT.pores, a = i * 2.399963 + 0.3 * noise3(i * 0.7, 1, 2), q = Math.sqrt(1 - y * y), d = norm(add([q * Math.cos(a), y, q * Math.sin(a)], mul(R.dir(), 0.05))); return { pos: mul(d, N.r * nucBump(d) + 0.002), rot: quat.between([0, 1, 0], d), scale: R.range(0.017, 0.023), dat: [R(), 0, 0, 0] }; }).filter(q => !inFront(q.pos, DIM.nucleolus.r * 0.8));
  M.pores = E.mesh(merge([ring, throat]), E.material({ name: 'pore', vertexColor: true, color: '#c3adff', sss: 0.6, sssColor: '#5a2be0', rough: 0.35, rim: 0.4, rimColor: '#e8ddff', uniforms: { uOut: 0, uCalm: 0, uGroup: 0 }, vert: `void deform(inout vec3 p,inout vec3 n,VIn v){p*=1.+.10*sin(uTime*1.6+v.dat.x*60.);p*=1.-uGroup*ramp(.13,.09,distance(v.ipos,${V3(GROUP.gate)}));}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){vec3 d=normalize(v.ipos);p+=v.ipos*(.012*sin(uTime*.8+d.x*3.)+.01*sin(uTime*.55+d.y*4.))-d*uOut*.03*(1.+sin(d.y*7.+d.x*5.));}`, surf: CALM + `void surface(inout Surface s,FIn f){s.albedo=mix(s.albedo,s.albedo*vec3(.42,.42,.55),uOut*.8);calm(s,.85);}` }), { pos: N.c, instances: instances(pores), shadow: false });
  // the one wide pore the followed group leaves by: an open ring that grows out of the envelope with uGroup. Not drawn otherwise
  M.gate = E.mesh(ring, E.material({ name: 'gate', color: '#6a3fe0', sss: 0.6, sssColor: '#4a1fd0', rough: 0.4, spec: 0.35, rim: 0.55, rimColor: '#b9a2ff', uniforms: { uOut: 0, uGroup: 0, uAway: 0, uKnot: 0 }, vert: `void deform(inout vec3 p,inout vec3 n,VIn v){p*=(.36+.64*uGroup*(1.-smoothstep(.55,1.,uKnot)))*(1.+.03*sin(uTime*1.6));}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){vec3 d=normalize(v.ipos);p+=v.ipos*(.012*sin(uTime*.8+d.x*3.)+.01*sin(uTime*.55+d.y*4.))-d*uOut*.03*(1.+sin(d.y*7.+d.x*5.));}`, surf: `void surface(inout Surface s,FIn f){float on=smoothstep(.12,.35,uAway)*(1.-smoothstep(.72,1.,uAway));s.emis+=${v3('#7a4dff')}*(.06+.16*on);}` }), { pos: N.c, instances: instances([{ pos: mul(GROUP.gateDir, N.r * nucBump(GROUP.gateDir) + 0.002), rot: quat.between([0, 1, 0], GROUP.gateDir), scale: GROUP.pore, dat: [0, 0, 0, 0] }]), shadow: false });
  // nucleolus: a dense, lumpy magenta heart
  const L = DIM.nucleolus, nf = new Field(), r2 = rng(9); nf.add(prim.sphere([0, 0, 0], 0.8)); for (let i = 0; i < 17; i++) { const d = r2.dir(); nf.add(prim.sphere(mul(d, r2.range(0.5, 0.72)), r2.range(0.3, 0.46)), { k: 0.2 }); }
  M.nucleolus = E.mesh(meshField(nf, [[-1.4, -1.4, -1.4], [1.4, 1.4, 1.4]], 0.06), E.material({ name: 'nucleolus', color: C.nucleolus, sss: 0.9, sssColor: '#c0106f', trans: 0.4, rough: 0.35, rim: 0.7, rimColor: '#ffc0f0', ...INNER, uniforms: { uOut: 0, uCalm: 0 }, surf: CALM + `void surface(inout Surface s,FIn f){float b=fbm(f.L*3.2),v=vnoise(f.L*11.);s.N=bump(s.N,f.P,b+.3*v,.03);s.albedo=mix(${v3('#d0148c')},${v3('#ff7ad8')},smoothstep(.35,.7,b));float nv=sat(dot(s.N,f.V));s.emis+=${v3(C.nucleolus)}*(.10+.55*pow(nv,2.)*smoothstep(.3,.75,b))*(1.-.15*uOut);calm(s,.72);}` }), { pos: L.c, scale: L.r * 0.86 });
  // chromatin: loose coils in the nuclear light
  const coil = []; for (let i = 0; i < 40; i++) { let p; do { p = mul(R.dir(), 0.5 * Math.cbrt(R())); } while (dist(add(p, N.c), L.c) < L.r + 0.03); const c = mix3(rgb('#7f5bff'), rgb('#4fb0ff'), R()); coil.push({ pts: wander(p, R.dir(), 46, 0.024, { curl: 0.75, freq: 5.5, seed: i, pull: q => { const l = len(q), k = sub(q, sub(L.c, N.c)), m = len(k); let v = l > 0.44 ? mul(q, -(l - 0.44) * 8 / l) : [0, 0, 0]; if (m < L.r + 0.06) v = mad(v, k, 0.6 / m); return v; } }), r: u => 0.012 * (1 + 0.5 * Math.sin(u * 160)) * Math.min(1, 8 * Math.min(u, 1 - u) + 0.2), col: [...c, 1], w: [R(), 0, 0, 0] }); }
  // nothing lies in front of the nucleolus: it is the one light left when the nucleus empties
  const clearView = coil.filter(c => !c.pts.some(q => inFront(q)));
  M.chromatin = E.mesh(tubes(clearView, 5), E.material({ name: 'chromatin', vertexColor: true, sss: 0.8, sssColor: '#4a20e0', color: '#ffffff', rough: 0.5, rim: 0.5, rimColor: '#b8a8ff', uniforms: { uOut: 0, uCalm: 0 }, vert: `void deform(inout vec3 p,inout vec3 n,VIn v){p+=.012*vec3(sin(uTime*.7+aSkW.x*40.+p.y*9.),sin(uTime*.6+aSkW.x*60.+p.z*9.),sin(uTime*.8+p.x*9.));}`, surf: CALM + `void surface(inout Surface s,FIn f){s.albedo*=mix(1.,.45,uOut);s.emis+=s.albedo*.18*(1.-uOut);calm(s,1.);}` }), { pos: N.c, shadow: false });

  // ---- ER stacks (Nissl bodies): curved sheets that wrap around the nucleus -------------------------------------
  const nissl = sd => { const q = rng(sd), blobs = Array.from({ length: 4 }, (_, i) => prim.ellipsoid([q.range(-0.17, 0.17), q.range(-0.12, 0.12), 0.86 + q.range(-0.03, 0.04)], [q.range(0.15, 0.24), q.range(0.12, 0.18), q.range(0.075, 0.12)])), P = 0.06; return meshField((x, y, z) => { let d = 1e9; for (const b of blobs) d = smin(d, b(x, y, z), 0.05); if (d > 0.06) return d; const r = Math.hypot(x, y, z) + 0.022 * noise3(x * 6 + sd, y * 6, z * 3), s = Math.abs(r / P - Math.floor(r / P) - 0.5) * P - 0.0155, hole = 0.03 - Math.hypot(x - 0.09 * Math.round(x / 0.09), y - 0.11 * Math.round(y / 0.11)) + 0.02 * noise3(x * 9, y * 9, Math.floor(r / P) * 3.7); return smax(smax(d, s, 0.014), hole - 0.012, 0.012); }, [[-0.46, -0.36, 0.7], [0.46, 0.36, 1.06]], 0.0142, { slack: 1.35 }); };
  const er = E.material({ name: 'nissl', instanceColor: true, color: '#ffffff', sss: 0.75, sssColor: '#1440c0', trans: 0.35, rough: 0.4, rim: 0.45, rimColor: '#a8e4ff', ...INNER, uniforms: { uSick: 0, uCalm: 0 }, vert: FLOAT + `void deform(inout vec3 p,inout vec3 n,VIn v){p+=.008*floaty(p*2.,v.dat.x,uTime*1.3);}`, surf: DETAIL + CALM + `void surface(inout Surface s,FIn f){float sh=seen(f.L,70.),rb=mix(.5,vnoise(f.L*70.),sh),b=vnoise(f.L*9.+f.dat.x*9.);s.N=bump(s.N,f.P,rb,.007*sh);float sheet=.5+.5*sin(length(f.L)*104.7),e=pow(1.-sat(dot(f.N,f.V)),1.6);s.albedo=mix(${v3('#1b3fc4')},s.albedo,.35+.65*b)*(.62+.5*sheet)+${v3('#7fe6ff')}*(.30*e+.16*smoothstep(.6,.85,rb)*sh);s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.33)))*vec3(.8,.85,1.2),uSick*.6);s.emis+=s.albedo*.05;calm(s,.9);}` });
  const clumpDir = norm(sub(DIM.clump, N.c)); // keep the place of the main clump free
  const fits = (rot, pts, s) => pts.every(p => bodyDist(add(N.c, mul(quat.rot(rot, p), s))) < -0.11), place = (n, sd, probe, scale, avoid = -2) => { const q = rng(sd), out = []; let tries = 4000; while (out.length < n && tries-- > 0) { const d = q.dir(); if (dot(d, WIN) > avoid || dot(d, clumpDir) > 0.78 || out.some(o => dot(o.d, d) > 0.72)) continue; const rot = quat.mul(quat.between([0, 0, 1], d), quat.axis([0, 0, 1], q() * 6.28)), s = q.range(...scale); if (!fits(rot, probe, s)) continue; out.push({ d, pos: N.c, rot, scale: s, dat: [q(), 0, 0, 0], col: mix3(rgb(C.nissl), rgb(C.er), q()) }); } return out; };
  const probe = [[0.36, 0, 0.9], [-0.36, 0, 0.9], [0, 0.26, 0.92], [0, -0.26, 0.92], [0, 0, 0.98]], spotsN = place(17, 31, probe, [0.92, 1.22], 0.8);
  const deepProbe = probe.map(p => mul(p, 1.09));   // the few stacks that would graze the skin stay out
  M.er = [0, 1].map(k => E.mesh(nissl(3 + k * 5), er, { instances: instances(spotsN.filter((s, i) => i % 2 === k && fits(s.rot, deepProbe, s.scale))) })); nodes.push(...M.er);

  // ---- golgi ribbons: five stacked, cupped bags --------------------------------------------------------------------
  const golgi = meshField((x, y, z) => { let d = 1e9; for (let j = 0; j < 5; j++) { const la = 0.2 - 0.016 * Math.abs(j - 1.5), lb = 0.075 - 0.006 * j, c = z - 0.82 - j * 0.031 - 1.0 * x * x * (1 - j * 0.12) - 0.012 * noise3(x * 14 + j * 5, y * 14, j * 3), a = Math.max(0, Math.abs(x) - la), b = Math.max(0, Math.abs(y + 0.02 * Math.sin(x * 16)) - lb), rim = Math.max(Math.abs(x) / la, Math.abs(y) / lb), t = 0.0075 + 0.0065 * clamp((rim - 0.7) * 3.3); d = Math.min(d, Math.hypot(a, b, c) - t); } return d; }, [[-0.25, -0.12, 0.79], [0.25, 0.12, 1.03]], 0.0098, { slack: 1.6 });
  const gl = place(9, 57, [[0.24, 0, 1.0], [-0.24, 0, 1.0], [0, 0.1, 1.02], [0, -0.1, 1.02]], [0.95, 1.15], 0.86).filter(g => !spotsN.some(s => dot(s.d, g.d) > 0.9));
  M.golgi = E.mesh(golgi, E.material({ name: 'golgi', color: C.golgi, sss: 0.85, sssColor: '#e0409a', trans: 0.4, rough: 0.28, rim: 0.6, rimColor: '#fff0fa', ...INNER, uniforms: { uSick: 0, uCalm: 0 }, vert: FLOAT + `void deform(inout vec3 p,inout vec3 n,VIn v){p+=.007*floaty(p*4.,v.dat.x,uTime*1.2);}`, surf: CALM + `void surface(inout Surface s,FIn f){float b=vnoise(f.L*40.);s.N=bump(s.N,f.P,b,.006);float z=sat((f.L.z-.8)*5.);s.albedo=mix(${v3('#ff8fce')},${v3('#ffd9b8')},z);s.albedo=mix(s.albedo,s.albedo*vec3(.6,.55,.75),uSick*.6);s.emis+=s.albedo*.05;calm(s,1.);}` }), { instances: instances(gl) }); nodes.push(M.golgi);

  // ---- mitochondria: glassy shell, folded cristae inside --------------------------------------------------------------
  const MITO = `
uniform float uDummy;
vec3 mitoShape(vec3 p,float sd,float k){float x=p.x;p.x*=mix(1.,.70,k);p.yz*=mix(1.,1.55,k)*(1.+.10*(1.-k)*sin(x*7.+sd*30.))*(1.-.55*k*x*x)*(1.+k*.16*(vnoise(p*3.5+sd*50.)-.5));p.y+=(x*x-.12)*(.55*sin(sd*50.))*(1.-k*.6);p.z+=.10*sin(x*4.+sd*20.+uTime*.7)*(1.-.5*k);p*=1.+.02*sin(uTime*2.1+sd*60.);return p;}
`.replace('uniform float uDummy;', '');
  const shell = tube([[-0.42, 0, 0], [0.42, 0, 0]], 0.25, { seg: 14, sides: 16, capRings: 5 });
  const crist = meshField((x, y, z) => { const cx = clamp(x, -0.42, 0.42), cap = Math.hypot(x - cx, y, z) - 0.205; if (cap > 0.05) return cap; let d = 1e9; for (let i = -5; i <= 5; i++) { const s = i % 2 ? 1 : -1, w = Math.abs(x - i * 0.118 - 0.026 * Math.sin(y * 15 + i) - 0.02 * Math.sin(z * 13 + i * 2)) - 0.021, cut = (y * s) - 0.115; d = Math.min(d, smax(w, cut, 0.03)); } return smax(cap, d, 0.02); }, [[-0.72, -0.28, -0.28], [0.72, 0.28, 0.28]], 0.044, { slack: 1.6 });
  // no organelle inside another: keep mitochondria out of the ER stacks and the golgi
  const clear = p => ![...spotsN, ...gl].some(g => { const q = sub(p, N.c), h = dot(q, g.d), side = Math.sqrt(Math.max(0, dot(q, q) - h * h)); return h > 0.62 * g.scale && h < 1.16 * g.scale && side < 0.38 * g.scale; });
  const mlist = [...SPOT.mitos, ...cytoSpots(COUNT.mitos - SPOT.mitos.length, { seed: 13, gap: 0.31, wall: 0.17, clear: 0.12, keep: p => SPOT.mitos.every(q => dist(p, q) > 0.40) && dist(p, DIM.clump) > 0.56 && clear(p) && dot(sub(p, N.c), WIN) / dist(p, N.c) < 0.74 })].map((p, i) => { const tang = norm(cross(sub(p, N.c), R.dir())); return { pos: p, rot: quat.between([1, 0, 0], i ? tang : norm([0.75, 0.5, -0.2])), scale: i < 5 ? 0.29 : R.range(0.17, 0.26), dat: [i ? R() : 0.37, i < 5 ? 0.1 : R(), 0, 0] }; });
  const fail = `float failK(vec4 d){return smoothstep(d.y*.35,d.y*.35+.65,uFail);}\n`, drift = `void deformWorld(inout vec3 p,inout vec3 n,VIn v){p+=.022*floaty(v.ipos,v.dat.x,uTime)*(1.-.5*uFail)+qrot(iRot,vec3(1,0,0))*.03*sin(uTime*.23+v.dat.x*50.);}`;
  const MU = { uFail: 0, uSick: 0, uGold: 0, uCalm: 0 };
  M.mito = E.mesh(shell, E.material({ name: 'mito-shell', side: 'double', color: C.mito, sss: 0.9, sssColor: '#d02a3a', trans: 0.6, rough: 0.36, spec: 0.7, rim: 0.9, rimPow: 2, rimColor: '#ffc890', ...INNER, uniforms: MU, vert: FLOAT + MITO + fail + `void deform(inout vec3 p,inout vec3 n,VIn v){float k=failK(v.dat);p=mitoShape(p,v.dat.x,k);n.yz*=1.+.4*(1.-k);vDat.z=k;}` + drift,
    surf: VEIL + CALM + `void surface(inout Surface s,FIn f){float k=f.dat.z,nv=sat(dot(f.N,f.V));bool inner=!gl_FrontFacing;veil((inner?.8:mix(.10,.95,pow(1.-nv,1.3))+.16*k)*smoothstep(.05,.35,f.z),inner?3.:7.);float b=vnoise(f.L*vec3(9.,14.,14.)+f.dat.x*30.),b2=vnoise(f.L*34.);s.N=bump(s.N,f.P,b*.7+b2*.10*(1.-.8*k),.018);s.albedo=mix(${v3('#ff6a24')},${v3('#ffb24a')},b);s.albedo=mix(s.albedo,${v3('#c08c98')}*(.8+.35*b),k*.9);s.rimCol=mix(s.rimCol,${v3('#f0c8cc')},k);s.rim*=1.-.25*k;s.sssCol=mix(s.sssCol,${v3('#7a4a78')},k);s.rough=mix(s.rough,.42,k);if(inner){s.rim=0.;s.albedo=mix(${v3('#a01c38')},${v3('#5c3a5a')},k);s.sssCol=s.albedo;}s.emis+=${v3(C.mito)}*.10*(1.-k);calm(s,1.);}` }), { instances: instances(mlist) });
  M.cristae = E.mesh(crist, E.material({ name: 'cristae', color: '#ffb257', sss: 0.8, sssColor: '#e0321f', rough: 0.4, rim: 0.4, rimColor: '#ffe6b0', ...INNER, uniforms: MU, vert: FLOAT + MITO + fail + `void deform(inout vec3 p,inout vec3 n,VIn v){float k=failK(v.dat);p.yz*=1.-.34*k;p.x*=1.+.12*k;p=mitoShape(p,v.dat.x,k);vDat.z=k;}` + drift,
    surf: VEIL + CALM + `void surface(inout Surface s,FIn f){float k=f.dat.z,b=vnoise(f.L*13.+f.dat.x*20.);veil(1.-.30*k,1.);s.albedo=mix(${v3('#ff9d3e')},${v3('#ffdf96')},b);s.albedo=mix(s.albedo,${v3('#c98a78')},k*.85);float p=.5+.5*sin(uTime*2.4+f.dat.x*60.+f.L.x*6.);s.emis+=${v3('#ff8a3a')}*(.16+.22*p)*(1.-k);calm(s,1.);}` }), { instances: instances(mlist), shadow: false });
  nodes.push(M.cristae, M.mito);
  // a few sparks that leak from failing mitochondria
  M.ros = E.mesh(ico(1, 1), E.material({ name: 'ros', color: C.ros, rough: 0.6, sss: 0.3, rim: 0.5, rimColor: '#ffd0a0', uniforms: MU, vert: `void deform(inout vec3 p,inout vec3 n,VIn v){float r=.35+.5*v.dat.x,x=uTime*r+v.dat.y*40.,u=fract(x),on=step(hash11(floor(x)+v.dat.x*77.),uFail*.8)*smoothstep(.1,.5,uFail);p*=on*(1.-u)*smoothstep(0.,.12,u);vDat.w=on*(1.-u);p*=1.+.4*vnoise(v.pos*3.);}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){float r=.35+.5*v.dat.x,u=fract(uTime*r+v.dat.y*40.);vec3 d=qrot(iRot,vec3(0,1,0));p+=d*(.05+.22*u)+.03*vec3(sin(uTime*3.+v.dat.x*50.),sin(uTime*2.6+v.dat.y*50.),sin(uTime*3.3+v.dat.x*90.))*u;}`, surf: `void surface(inout Surface s,FIn f){s.emis+=${v3('#ff7a2a')}*2.6*f.dat.w;}` }), { shadow: false, instances: instances(Array.from({ length: COUNT.ros }, (_, i) => ({ pos: mlist[i % 24].pos, rot: quat.between([0, 1, 0], R.dir()), scale: R.range(0.004, 0.0085), dat: [R(), R(), 0, 0] }))) }); nodes.push(M.ros);

  // ---- vesicles and small bodies -------------------------------------------------------------------------------------
  const vcol = ['#ffb765', '#8fe8ff', '#ff9ad8', '#b7a0ff', '#8fe5b4'].map(c => rgb(c));
  M.vesicles = E.mesh(ico(1, 2), E.material({ name: 'vesicle', instanceColor: true, color: '#ffffff', sss: 0.9, sssColor: '#7a3fd0', trans: 0.6, rough: 0.22, spec: 0.8, rim: 0.9, rimPow: 2, rimColor: '#ffffff', ...INNER, uniforms: { uSick: 0, uCalm: 0 }, vert: FLOAT + `void deform(inout vec3 p,inout vec3 n,VIn v){p*=1.+.12*vnoise(v.pos*1.7+v.dat.x*30.)+.03*sin(uTime*2.+v.dat.x*50.);}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){p+=.05*floaty(v.ipos*.7,v.dat.x,uTime*(1.-.4*uSick));}`, surf: VEIL + CALM + `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),core=smoothstep(.55,.95,nv+.12*vnoise(f.L*4.+f.dat.x*20.));veil(smoothstep(.05,.3,f.z)*mix(.95,.62,core*step(.5,f.dat.y)),1.);vec3 c=f.icol.rgb;s.albedo=mix(c*c*.5,c,1.-core*.75);s.rimCol=c*1.1;s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.33))),uSick*.4);s.emis+=c*.05;calm(s,1.);}` }), { shadow: false, instances: instances(cytoSpots(COUNT.vesicles, { seed: 29, gap: 0.07, wall: 0.08, clear: 0.05, keep: p => dist(p, DIM.clump) > 0.34 }).map(p => ({ pos: p, scale: 0.011 + 0.024 * Math.pow(R(), 2.6), col: R.pick(vcol), dat: [R(), R(), 0, 0] }))) }); nodes.push(M.vesicles);

  // ---- filaments: fine cables that stream around the nucleus into the branches and the axon -----------------------------
  const roots = [...dendrites.filter(d => !d.depth).map(d => d.pts.slice(2, 13)), Array.from({ length: 14 }, (_, i) => axonAt(1.0 + i * 0.42))], fil = [];
  for (let i = 0; i < COUNT.filaments; i++) {
    const road = roots[i % 3 === 0 ? roots.length - 1 : i % roots.length], a = norm(sub(road[0], N.c)), side = norm(cross(a, R.dir())), off = mul(norm(cross(sub(road[3], road[0]), R.dir())), R.range(0.02, 0.17) * (road === roots[roots.length - 1] ? 0.5 : 1)), back = R.range(0.2, 1.1), pts = [];
    for (let k = 0; k <= 9; k++) { const g = (1 - k / 9) * back * 1.9, d = add(mul(a, Math.cos(g)), mul(side, Math.sin(g))), rad = N.r + R.range(0.04, 0.09) + 0.16 * (k / 9) + 0.12 * ((i * 7) % 5) / 5; pts.push(add(N.c, mul(d, rad))); }
    road.forEach((p, k) => { if (k) pts.push(add(p, mul(off, Math.max(0.25, 1 - k * 0.07)))); }); const inside = pts.map(p => { let q = p; for (let n = 0; n < 6 && len(q) < 2 && bodyDist(q) > -0.07 && dist(q, road[0]) > 0.5; n++) q = mad(q, sub(q, N.c), -0.05); return q; });
    // relax the kinks where the arc round the nucleus joins the road into a branch, then round the corners
    for (let n = 0; n < 7; n++) for (let k = 1; k < inside.length - 1; k++) inside[k] = add(mul(inside[k], 0.5), mul(add(inside[k - 1], inside[k + 1]), 0.25));
    const q = rounded(inside);
    // keep the view through the window on the nucleus free: only a few cables cross it
    if (q.some(p => { const d = sub(p, N.c), l = len(d); return l < 1.4 && dot(d, WIN) / l > (i % 4 ? 0.3 : 0.5); })) continue;
    fil.push({ pts: q, r: (w => u => w * Math.min(1, 0.04 + 9 * u))(R.range(0.0032, 0.0062)), col: [...mix3(rgb('#7ff0ff'), rgb('#7f9bff'), R()), 1], w: [R(), 0, 0, 0] });
  }
  M.filaments = E.mesh(tubes(fil, 4), E.material({ name: 'filament', vertexColor: true, color: '#ffffff', sss: 0.6, sssColor: '#3060d0', rough: 0.5, rim: 0.4, rimColor: '#ccffff', uniforms: { uSick: 0, uGold: 0, uCalm: 0 }, vert: SWAY + `void deform(inout vec3 p,inout vec3 n,VIn v){float a=.010+.012*uSick;p+=a*vec3(sin(uTime*.9+aSkW.x*40.+v.uv.x*5.),sin(uTime*.8+aSkW.x*70.+v.uv.x*6.),sin(uTime*.7+aSkW.x*90.+v.uv.x*4.));p=sway(p,uTime);}`, surf: VEIL + CALM + `void surface(inout Surface s,FIn f){veil(smoothstep(.08,.5,f.z)*.8,3.);s.albedo*=.75;s.albedo=mix(s.albedo,vec3(.3,.3,.45),uSick*.5);s.emis+=${v3(C.signal)}*uGold*.35;calm(s,.9);}` }), { shadow: false }); nodes.push(M.filaments);

  nodes.push(M.nucleolus, M.chromatin, M.pores, M.gate, M.nucleus);
  return { nodes, M, mlist };
}
