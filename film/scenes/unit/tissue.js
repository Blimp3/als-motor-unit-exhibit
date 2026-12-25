// What holds the bundle together and feeds it: a cuff of clear silk where muscle becomes tendon,
// capillaries in the grooves with red cells drifting through, and soft specks in the air.
import { C } from '../../palette.js';
import { Builder, tube, lathe, ico, merge, instances, computeNormals } from '../../../engine/geo.js';
import { rng, curve, lerp, smooth, noise3, quat, norm, TAU } from '../../../engine/math.js';
import { FIBRES, BUNDLE, X_CUT, X_TENDON, around } from './table.js';
import { v3 } from './fibres.js';

// ---- tunables ------------------------------------------------------------------------------------
const VESSELS = 6, VESSEL_R = 0.050, CELLS = 34;              // capillaries, their radius, red cells in each
const FLOW = 0.42;                                             // speed of the red cells
const CUFF = [4.6, 11];                                         // where the silk cuff starts (torn edge) and where it has melted into the tendon
const MOTES = 120;
/** Larger vessels behind the bundle, soft with distance: an artery and its vein with a few side branches. [points, radius, colour, rim] */
const TRUNKS = [
  [[[-7, 17, -13], [-4.5, 9, -14], [-5.5, 2, -15], [-2, -5, -15], [-3, -15, -13], [-6, -34, -10]], 0.62, '#8e1030', '#ff6a58'], [[[-5.5, 17, -15], [-6.6, 10, -16], [-3.6, 3, -17], [-4.6, -4, -17], [-0.5, -15, -15], [-3, -34, -12]], 0.80, '#34207c', '#8f78f0'],
  [[[-5.1, 5.6, -14.5], [-1.5, 4.8, -13.2], [3, 6.4, -13], [8, 9.5, -14]], 0.30, '#8e1030', '#ff6a58'], [[[-4.6, -1.6, -15.2], [-9, -3.4, -12], [-14, -3.0, -10], [-20, -5.5, -9]], 0.26, '#8e1030', '#ff6a58'], [[[-4.2, 0.2, -17], [-9.5, 1.4, -14], [-15, 0.2, -12.5], [-22, 1.5, -12]], 0.32, '#34207c', '#8f78f0'],
];
const wrap = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };

export function buildTissue(E) {
  const r = rng(41), nodes = [], ring = FIBRES.filter(f => f.R > BUNDLE * 0.74).sort((a, b) => a.phi - b.phi), grooves = ring.map((f, i) => f.phi + wrap(ring[(i + 1) % ring.length].phi - f.phi) / 2);

  // ---- capillaries: they wind along the grooves and hop from one to the next -------------------------------
  const pick = grooves.filter(a => Math.cos(a - 0.8) > -0.25), lanes = Array.from({ length: VESSELS }, (_, k) => { const a0 = pick[Math.floor((k + 0.5) / VESSELS * pick.length)], P = []; let a = a0; for (let x = X_CUT + 0.25; x < X_TENDON + 2.6; x += 0.62) { if (r() < 0.05) a = grooves.reduce((m, g) => (Math.abs(wrap(g - a - 0.35 * (k % 2 ? 1 : -1))) < Math.abs(wrap(m - a - 0.35 * (k % 2 ? 1 : -1))) ? g : m)); P.push(around(x, a + r.range(-0.016, 0.016), 1.005 + 0.02 * r())); } return curve(P); });
  const vessel = E.material({ name: 'capillary', color: C.capillary, blend: 'alpha', side: 'front', backfaces: false, rough: 0.2, spec: 0.9, sss: 0.7, sssColor: '#ff6a4a', rim: 1.0, rimPow: 1.7, rimColor: '#ffb08a', uniforms: { uIll: 0 },
    surf: `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),a=f.uv.y*6.2831853,n=vnoise(vec3(f.uv.x*60.,cos(a)*2.,sin(a)*2.)),cell=smoothstep(.52,.70,vnoise(vec3(f.uv.x*22.,cos(a)*1.1+7.,sin(a)*1.1)));s.alpha=(mix(.80,.42,pow(nv,1.3))+.12*n)*(1.-smoothstep(.86,.98,f.uv.x))*smoothstep(0.,.34,nv);s.albedo=mix(uColor*vec3(.70,.22,.20),${v3('nucleus')},cell*.45);s.albedo=mix(s.albedo,mix(s.albedo,vec3(.42,.10,.22),.55)*vec3(.80,.8,1.1),uIll);s.rimCol=mix(s.rimCol,vec3(.75,.45,.70),uIll);s.N=bump(f.N,f.P,n*.5+cell*.6,.01);float ed=smoothstep(.08,.50,nv);s.spec*=ed;s.rough=mix(.55,s.rough,ed);}` });          // the wall fades and loses its gloss at the outline: a glossy edge sparkles
  nodes.push(E.mesh(merge(lanes.map((c, k) => tube(c, u => VESSEL_R * (1 + 0.10 * Math.sin(u * 40 + k)), { seg: 220, sides: 14 }))), vessel, { order: 2 }));
  const disc = lathe(Array.from({ length: 17 }, (_, i) => { const u = i / 16, a = (u - 0.5) * Math.PI, q = Math.cos(a), h = 0.30 * (0.45 + 0.75 * q * q - 0.25 * q ** 4); return [Math.max(q, 0.0001), Math.sin(a) * h * (i === 0 || i === 16 ? 0.5 : 1)]; }), 18);
  const blood = E.material({ name: 'redCell', color: C.blood, rough: 0.28, spec: 0.8, sss: 0.9, sssColor: '#ff5a3a', trans: 0.5, rim: 0.7, rimPow: 2.2, rimColor: '#ff9a7a', surf: `void surface(inout Surface s,FIn f){float q=length(f.L.xz);s.albedo*=.62+.50*smoothstep(.1,.85,q);}` });
  const NC = VESSELS * CELLS, cp = new Float32Array(NC * 4), cr = new Float32Array(NC * 4), cells = E.mesh(disc, blood, { instances: instances(Array.from({ length: NC }, () => ({ pos: [0, 0, 0], scale: 0.042 }))), shadow: false }); nodes.push(cells);

  // ---- the larger vessels in the distance ----------------------------------------------------------------
  for (const [P, R, color, rimColor] of TRUNKS) {
    const m = E.material({ name: 'vessel', color, rough: 0.34, spec: 0.7, sss: 0.7, sssColor: color, rim: 0.65, rimPow: 2.0, rimColor, uniforms: { uIll: 0, uT: 0 },
      surf: `void surface(inout Surface s,FIn f){float a=f.uv.y*6.2831853,n=vnoise(vec3(f.uv.x*70.,cos(a)*1.4,sin(a)*1.4)),run=vnoise(vec3(f.uv.x*26.-uT*.9,cos(a)*.8+3.,sin(a)*.8));s.albedo=uColor*(.42+.60*n)*(.65+.6*run);s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.4,.4,.2)))*vec3(.9,.7,1.3),uIll*.55);s.rim*=1.-.45*uIll;s.emis+=uColor*uColor*(.05+.16*run)*(1.-.6*uIll);}` });
    nodes.push(E.mesh(tube(curve(P.map(q => [q[0] + 1.5, q[1], q[2] - 4])), u => R * (1 + 0.05 * Math.sin(u * 23)), { seg: 90, sides: 18 }), m, { shadow: false }));
  }

  // ---- the sheath: a cuff of clear silk where the muscle gathers into its tendon, torn open towards the belly ----------
  const B = new Builder(), nx = 70, na = 150;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= na; j++) { const a = j / na * TAU, ca = Math.cos(a), sa = Math.sin(a), u = i / nx, x0 = CUFF[0] + 1.1 * noise3(ca * 1.6, sa * 1.6, 3) + 0.35 * noise3(ca * 5, sa * 5, 8), x = lerp(x0, CUFF[1], u), lift = 0.05 * Math.exp(-((u / 0.05) ** 2)) * (1 + noise3(ca * 4, sa * 4, 1)); B.v(around(x, a, 1.022 + lift + 0.012 * noise3(x * 0.9, ca * 3, sa * 3)), [0, 1, 0], u, j / na); }
  for (let i = 0; i < nx; i++) for (let j = 0; j < na; j++) { const a = i * (na + 1) + j; B.quad(a, a + 1, a + na + 2, a + na + 1); }
  const silk = E.material({ name: 'sheath', color: '#ffd9cf', blend: 'alpha', side: 'double', rough: 0.26, spec: 1.0, sss: 0.6, sssColor: '#ff8f8a', trans: 0.5, rim: 0.5, rimPow: 2.4, rimColor: '#ffc4d8', uniforms: { uIll: 0, uT: 0 },
    surf: `void surface(inout Surface s,FIn f){float a=f.uv.y*6.2831853,x=f.P.x;vec2 rg=vec2(cos(a),sin(a));float n=vnoise(vec3(x*.8,rg*4.)),l1=abs(vnoise(vec3(x*1.1+a*2.4,rg*11.))-.5),l2=abs(vnoise(vec3(x*1.2-a*2.8,rg*9.+9.))-.5),fib=ramp(.07,.0,l1)+.8*ramp(.05,.0,l2),nv=sat(abs(dot(f.N,f.V))),lip=ramp(.030,.0,f.uv.x);
      s.alpha=sat(.07+.12*n+.26*fib+.42*pow(1.-nv,2.5)+.35*lip)*smoothstep(0.,.006,f.uv.x)*(1.-smoothstep(.80,1.,f.uv.x));
      s.albedo=mix(vec3(1.,.60,.58),vec3(1.,.88,.82),sat(fib));s.albedo=mix(s.albedo,vec3(.70,.60,.90),uIll*.7)*.8;s.N=bump(f.N,f.P,n*.5+fib*.5,.02);s.spec*=smoothstep(.05,.45,nv);}` });
  nodes.push(E.mesh(computeNormals(B.done()), silk, { order: 3, shadow: false }));

  // ---- soft specks between lens and muscle ------------------------------------------------------------------
  const mote = E.material({ name: 'mote', color: '#ffd9e6', blend: 'add', emissive: '#ffb0c8', surf: `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V));s.alpha=pow(nv,2.5)*f.dat.x*.20;s.albedo=vec3(0);s.emis=mix(vec3(1.,.55,.60),vec3(.72,.60,1.),f.dat.y);}` });
  const M = Array.from({ length: MOTES }, (_, i) => ({ p: i % 5 ? [r.range(-14, 12), r.range(-4, 9), r.range(-7, 12)] : [r.range(-15, 6), r.range(-3, 8), r.range(7, 14)], s: i % 5 ? r.range(0.012, 0.05) : r.range(0.05, 0.11), k: r.range(0, 99), g: r() })), mp = new Float32Array(MOTES * 4), motes = E.mesh(ico(1, 2), mote, { instances: instances(M.map(m => ({ pos: m.p, scale: m.s, dat: [0.4 + 0.6 * m.g, m.g, 0, 0] }))), order: 5 }); nodes.push(motes);

  return { nodes, lanes,
    update(t, ill, slow) {
      lanes.forEach((c, k) => { for (let i = 0; i < CELLS; i++) { const n = k * CELLS + i, j = Math.sin(i * 12.9 + k * 4.1) * 0.5, u = (((i + 0.32 * j) / CELLS + t * FLOW * slow * (0.8 + 0.08 * k) / c.length) % 1 + 1) % 1, f = c.frame(u), w = 0.22 * VESSEL_R; cp.set([f.p[0] + f.n[0] * w * Math.sin(i * 3.1 + t * 0.7), f.p[1] + f.n[1] * w * Math.sin(i * 3.1 + t * 0.7), f.p[2] + f.n[2] * w * Math.cos(i * 2.3 + t * 0.6), 0.037 * smooth(0, 0.02, u) * (1 - smooth(0.84, 0.92, u))], n * 4); const ax = norm([f.t[0] + 0.9 * f.n[0] * Math.sin(i * 5.7 + t * 0.5), f.t[1] + 0.9 * f.n[1] * Math.sin(i * 5.7 + t * 0.5), f.t[2] + 0.9 * f.b[2] * Math.cos(i * 4.3 + t * 0.4)]); cr.set(quat.between([0, 1, 0], ax), n * 4); } });
      cells.stream({ count: NC, pos: cp, rot: cr });
      M.forEach((m, i) => mp.set([m.p[0] + 0.5 * Math.sin(t * 0.13 + m.k), m.p[1] + 0.4 * Math.sin(t * 0.17 + m.k * 2) + 0.02 * t % 1, m.p[2] + 0.4 * Math.cos(t * 0.11 + m.k), m.s], i * 4)); motes.stream({ count: MOTES, pos: mp });
      for (const n of nodes) if (n.mat.d.uniforms) n.set({ uIll: ill, uT: t });
    } };
}
