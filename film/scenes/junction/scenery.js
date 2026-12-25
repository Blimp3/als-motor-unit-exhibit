// Everything around the junction that gives the landscape depth: neighbouring fibres, capillaries with red cells, connective threads, drifting motes.
import { tube, plane, lathe, instances, merge, paint, displace, transform } from '../../../engine/geo.js';
import { rgb, rng, noise3, curve, quat, lerp, mad, add, mul, norm, TAU } from '../../../engine/math.js';
import { C } from '../../palette.js';
import { R, bend, gutter } from './layout.js';
import { v3 } from './fibre.js';

// Neighbouring fibres: axis height, axis z, radius, turn in the ground plane.
const NEIGHBOURS = [[-26, -38, 13.5, 0.10], [-17, -76, 17, -0.12], [-40, 21, 15, 0.03], [2, -118, 15, 0.16]];
// Capillaries: path, radius, number of red cells, speed.
const CAPILLARIES = [
  { p: [[-48, 6, -34], [-30, 1.2, -24], [-16, -0.2, -15.5], [-3, -0.5, -14.6], [11, -2.0, -16.5], [27, -5.2, -20], [46, -8, -30]], r: 1.75, cells: 30, v: 0.016 },
  { p: [[-46, -6, 2], [-32, -4.6, 9.5], [-20, -4.3, 13.0], [-6, -5.2, 14.0], [8, -4.4, 13.3], [19, -3.6, 11.8], [30, -1.6, 7], [44, 2, -4]], r: 1.6, cells: 30, v: -0.014 },
];

export function buildScenery(E, muscle) {
  const nodes = [], r = rng(41);
  // ---- neighbours -------------------------------------------------------------------------------------
  for (const [y, z, rad, turn] of NEIGHBOURS) {
    const g = tube([[-75, 0, 0], [-20, 0.6, 0.4], [20, -0.5, -0.4], [75, 0, 0]], (u, a) => rad * (1 + 0.025 * noise3(u * 14, Math.cos(a) * 1.5, Math.sin(a) * 1.5)), { seg: 90, sides: 110, caps: false, col: () => [0, 0, 0, 1] });
    nodes.push(E.mesh(g, muscle, { pos: [0, y, z], rot: quat.axis([0, 1, 0], turn), uniforms: { uFib: [y, z, rad, 0], uBump: 1.4 }, shadow: false }));
  }
  // ---- capillaries --------------------------------------------------------------------------------------
  const wall = E.material({ name: 'capillary', blend: 'alpha', side: 'front', color: C.capillary, sss: 0.7, sssColor: '#ff5a3a', rough: 0.36, spec: 0.6, rim: 0.4, rimPow: 2.2, rimColor: '#ffd2a8', uniforms: { uIll: 0 },
    surf: `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),n=fbm(f.P*.9),n2=vnoise(f.P*5.),nuc=f.col.g,m=smoothstep(.05,.4,nuc),seam=ramp(.06,.0,abs(fract(f.uv.x*9.+.35*sin(f.uv.y*6.2831+n*2.))-.5));vec3 c=mix(s.albedo,vec3(1.,.62,.36),n*.7);c=mix(c,${v3('nucleus')}*(.7+.6*n2),m*.8);
      s.albedo=mix(c,vec3(dot(c,vec3(.35,.45,.2)))*vec3(.9,.88,1.1),uIll*.4);s.N=bump(s.N,f.P,n*.7+n2*.12,.07);s.alpha=max(.20+.75*pow(1.-nv,2.)+.16*n+.25*seam,m*.75);}` });
  const flows = CAPILLARIES.map(({ p, r: rad, cells, v }, i) => {
    const c = curve(p), nuc = Array.from({ length: 9 }, (_, k) => [(k + 0.5) / 9 + r.range(-0.03, 0.03), r() * TAU]), bump1 = (u, a) => { let m = 0; for (const [cu, ca] of nuc) { const du = (u - cu) * c.length / 1.9, da = Math.atan2(Math.sin(a - ca), Math.cos(a - ca)) / 0.55, q = du * du + da * da; if (q < 1) m = Math.max(m, 1 - q); } return m; };
    const g = tube(c, (u, a) => rad * (1 + 0.05 * noise3(u * 16, Math.cos(a), Math.sin(a) + i)) + 0.22 * Math.sqrt(bump1(u, a)), { seg: 260, sides: 40, caps: false, col: (u, a) => [1, bump1(u, a), 0, 1] });
    const m = E.mesh(g, wall, { order: 3, shadow: false }); m.center = c.at(0.5); nodes.push(m);
    return { c, cells, v, rad, seed: Array.from({ length: cells }, () => [r.range(-0.3, 0.3), r() * TAU, r.range(-0.6, 0.6), r.range(0.5, 1.4), r() * TAU]) };
  });
  // A red cell: a soft disc, dimpled on both sides.
  const prof = Array.from({ length: 19 }, (_, k) => { const a = k / 18 * Math.PI, x = Math.sin(a), th = 0.13 + 0.30 * x * x - 0.17 * Math.pow(x, 6); return [x, Math.cos(a) * th * 1]; }).reverse(), disc = lathe(prof, 30);
  const red = E.material({ name: 'redCell', color: C.blood, sss: 0.6, sssColor: '#ff2a3a', rough: 0.28, spec: 0.7, rim: 0.5, rimColor: '#ffb0a0', uniforms: { uIll: 0 }, surf: 'void surface(inout Surface s,FIn f){float n=vnoise(f.L*4.);s.albedo*=.8+.35*n;s.albedo=mix(s.albedo,vec3(.42,.20,.36),uIll*.45);}' });
  const total = flows.reduce((a, f) => a + f.cells, 0), I = { count: total, pos: new Float32Array(total * 4), rot: new Float32Array(total * 4) }, blood = E.mesh(disc, red, { instances: instances(Array.from({ length: total }, () => ({}))), shadow: false }); nodes.push(blood);
  // ---- other nerve fibres far behind: a loose bundle in teal and pearl, each carrying its own small pulses ----------
  const farNerves = [[[[-70, 13, -58], [-28, 8.5, -52], [8, 9.5, -56], [40, 5, -62], [80, 6, -66]], 1.25], [[[-70, 9, -64], [-30, 5.0, -57], [6, 6.8, -60], [42, 9, -64], [80, 14, -70]], 1.05], [[[-70, 17, -72], [-24, 12, -66], [14, 12, -66], [44, 13, -68], [80, 20, -74]], 1.4]].map(([p, rad], i) => { const c = curve(p), L = c.length, SP = 13;
    return tube(c, u => { const d = Math.abs(((u * L / SP + i * 0.37) % 1) - 0.5) * SP, e = Math.min(1, (SP / 2 - d) / 1.4); return rad * (0.42 + 0.58 * Math.sqrt(Math.max(0, e))) * (1 + 0.05 * noise3(u * 30, i, 0)); }, { seg: 260, sides: 14, caps: false, col: u => { const d = Math.abs(((u * L / SP + i * 0.37) % 1) - 0.5) * SP; return [SP / 2 - d, u * L, i, 1]; } }); });
  const nerveMat = E.material({ name: 'farNerve', color: C.myelin, sss: 0.7, sssColor: '#ff8fd0', trans: 0.5, rough: 0.3, rim: 0.8, rimPow: 2.2, rimColor: '#ffe6ff', uniforms: { uT: 0, uIll: 0 },
    surf: `void surface(inout Surface s,FIn f){float gap=ramp(.55,.15,f.col.r),ring=.5+.5*sin(f.col.g*5.);s.albedo=mix(s.albedo*(.75+.25*ring),${v3('nerve')},gap);s.emis+=${v3('nerve')}*gap*.35;float k=fract(f.col.g/70.-uT*.42+f.col.b*.37),g=exp(-k*22.)*(1.-uIll);s.emis+=vec3(1.,.50,.04)*g*1.6;s.albedo=mix(s.albedo,vec3(.3,.3,.45),uIll*.6);}` });
  nodes.push(E.mesh(merge(farNerves), nerveMat, { shadow: false }));
  // ---- connective threads: fine collagen that ties the fibres together --------------------------------------
  const threads = []; for (let i = 0; i < 46; i++) {
    const x = r.range(-34, 34), w = r.range(-20, 13); if (Math.hypot(x, w + 1) < 12.5) continue; const out = r() < 0.4, L = out ? r.range(24, 44) : r.range(9, 24), a = r.range(-1.2, 1.2), pts = [0, 0.25, 0.5, 0.75, 1].map(q => bend(x + (q - 0.5) * L * Math.cos(a), out ? 0.05 + q * q * 26 : 0.10 + 0.5 * Math.sin(q * Math.PI) * r(), w + (q - 0.5) * L * Math.sin(a) + r.range(-0.8, 0.8)));
    const rad = r.range(0.035, 0.10); threads.push(tube(pts, u => rad * (1 + 0.2 * Math.sin(u * 40 + i)) * Math.pow(Math.max(0, 4 * u * (1 - u)), 0.6) + 0.002, { seg: 44, sides: 8, caps: false, col: () => [rad, 0, 0, 1] }));
  }
  /* Soft things far from the focus are drawn as wide as their blur, and fainter. The lens average then stays smooth instead of breaking up into copies.
     uLens: focus distance, lens radius. blur() is the size of the blur disc between two lens points, in world units, at distance z. */
  const LENS = `float blurAt(vec3 P){float z=max(-(uView*vec4(P,1.)).z,.01);return .42*uLens.y*abs(z-uLens.x)/uLens.x;}`;
  const threadMat = E.material({ name: 'collagen', blend: 'alpha', side: 'front', color: '#ffc9e6', sss: 0.7, sssColor: '#c86bff', trans: 0.5, rough: 0.35, rim: 0, uniforms: { uT: 0, uIll: 0, uLens: [30, 0.2] },
    vert: `${LENS}void deform(inout vec3 p,inout vec3 n,VIn v){p+=.10*vec3(0.,sin(uT*.5+p.x*.5),cos(uT*.4+p.x*.4))*smoothstep(0.,3.,length(p.yz+vec2(15.,0.))-15.);float r=v.col.r,b=blurAt(p);p+=n*b;vCol=vec4(r/(r+b),r,0.,1.);}`,
    surf: `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),k=f.col.r;s.albedo*=.55+.35*sin(f.uv.x*160.)*k+.25*vnoise(f.P*3.);s.albedo=mix(s.albedo,vec3(.42,.42,.62),uIll*.6);s.alpha=mix(smoothstep(0.,1.,nv*nv),smoothstep(0.,.35,nv),k*k)*k*.92;}` });
  const threadMesh = E.mesh(merge(threads), threadMat, { order: 4 }); threadMesh.center = [0, 4, 0]; nodes.push(threadMesh);
  // ---- motes: specks of light, drawn as soft discs that always face the lens ------------------------------------
  const motes = []; for (let i = 0; i < 520; i++) { const p = [r.range(-30, 30), r.range(-6, 17), r.range(-34, 20)]; if (Math.hypot(p[1] + R, p[2]) < R + 1.6) continue; motes.push({ pos: p, scale: 0.030 + 0.085 * r() ** 3, dat: [r(), r(), r(), 0] }); }
  const moteMat = E.material({ name: 'motes', blend: 'add', side: 'front', color: '#000000', uniforms: { uT: 0, uIll: 0, uLens: [30, 0.2] },
    vert: `${LENS}void deformWorld(inout vec3 P,inout vec3 n,VIn v){float s=v.dat.x*60.;vec3 c=v.ipos+vec3(sin(uT*.13+s),.7*sin(uT*.17+s*1.7),sin(uT*.11+s*2.3))*.9;float r0=length(P-v.ipos)/max(length(v.pos),1e-4),b=blurAt(c),r=r0+b,z=-(uView*vec4(c,1.)).z;
      vec3 rt=vec3(uView[0][0],uView[1][0],uView[2][0]),up=vec3(uView[0][1],uView[1][1],uView[2][1]);P=c+(rt*v.pos.x-up*v.pos.z)*r*1.5;n=normalize(uEye-c);vCol=vec4(v.pos.x,v.pos.z,pow(r0/r,1.6)*smoothstep(2.,6.,z),r0/r);}`,   /* they fade close to the lens */
    surf: `void surface(inout Surface s,FIn f){float q=length(f.col.rg)*1.5,k=f.col.a,disc=mix(exp(-q*q*2.2),ramp(1.,.80,q)*(.65+.35*q)+.5*exp(-q*q*9.),k)*ramp(1.5,1.2,q),tw=.75+.25*sin(uT*(.6+f.dat.z)+f.dat.x*40.);s.albedo=vec3(0);s.spec=0.;s.sss=0.;s.trans=0.;s.rim=0.;
      s.emis=mix(mix(vec3(1.,.45,.22),vec3(.62,.40,1.),step(.5,f.dat.y)),vec3(.30,.42,.80),uIll*.8)*disc*tw*(.95*f.col.b);}` });
  const moteMesh = E.mesh(plane(2, 2, 1, 1), moteMat, { instances: instances(motes), order: 7 }); moteMesh.center = [0, 4, 0]; nodes.push(moteMesh);

  return { nodes,
    update(t, p) {
      const on = p.range > 1.6; for (const m of nodes) m.visible = on; if (!on) return;
      for (const m of nodes) m.set(m.mat === muscle ? { uIll: p.ill } : { uIll: p.ill, uT: t }); for (const m of [threadMesh, moteMesh]) m.set({ uLens: [p.range, p.range * 0.012] }); let k = 0;
      for (const f of flows) for (let i = 0; i < f.cells; i++, k++) { const s = f.seed[i], u = (((i + 0.35 * s[2]) / f.cells + t * f.v * (1 - 0.35 * p.ill)) % 1 + 1) % 1, F = f.c.frame(Math.min(u, 0.9999)), o = [Math.cos(s[1]) * 0.26 * f.rad, Math.sin(s[1]) * 0.26 * f.rad]; I.pos.set([F.p[0] + F.n[0] * o[0] + F.b[0] * o[1], F.p[1] + F.n[1] * o[0] + F.b[1] * o[1], F.p[2] + F.n[2] * o[0] + F.b[2] * o[1], f.rad * 0.60], k * 4); I.rot.set(quat.mul(quat.between([0, 1, 0], norm(add(F.t, add(mul(F.n, s[2]), mul(F.b, s[0]))))), quat.axis(norm([1, 0.2, s[0]]), 0.5 * Math.sin(t * s[3] + s[4]))), k * 4); }
      blood.stream(I);
    } };
}
