// The nerves of the muscle: three axons that branch to the fibres they own, their myelin, the small coin clusters where they touch,
// and the violet sprouts that grow out of the neighbour. Every branch ends exactly on a junction from table.js.
//
// How a branch can grow and withdraw: each vertex stores its place on the centre line (pos), the outward direction (nrm) and its own
// radius (col.x). The shader adds them up, and shrinks the radius to a round tip wherever the branch has not grown yet or is already gone.
import { C } from '../../palette.js';
import { Builder, ico, tube, merge, instances, displace } from '../../../engine/geo.js';
import { rgb, rng, curve, clamp, lerp, smooth, mix3, add, sub, mul, mad, dot, cross, norm, dist, quat, noise3, TAU } from '../../../engine/math.js';
import { FIBRES, BUNDLE, unitOf, rescued, around, onFibre, belly } from './table.js';
import { v3 } from './fibres.js';

// ---- tunables ------------------------------------------------------------------------------------
const EDGES = 56;                                              // room for branches per axon in the shader
const ARBOR = 0.34;                                            // length of the last little twigs over a junction
const LEAF_R = 0.031, THICK = 0.40, SHEATH = 1.38;                           // thickness of a last branch; how much thicker a branch is that carries more of them; myelin compared to its axon
const SLEEVE = 1.55, NODE = 0.13, FORK = 0.17;                   // length of one myelin sleeve, of the bare gap, and of the bare arms of a fork
const GHOST = 0.50;                                             // thickness of the empty tube a lost branch leaves behind
const BOUTONS = 9;
const deg = Math.PI / 180, wrap = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
/** Trunks: the last point is where branching starts, given as [x, angle, height above the bundle]. */
const AXONS = () => ({
  A: { color: C.nerve, deep: C.nerveDeep, tip: C.nerveTip, hub: [-0.9, 42 * deg, 1.42], up: [[7.5, 20, -9.5], [5.2, 14.6, -6.0], [3.0, 10.4, -2.6], [1.0, 7.1, 0.9]], seed: 5 },
  B: { color: C.neighbour, deep: C.neighbourDeep, tip: '#d9b8ff', hub: [2.5, 26 * deg, 1.40], up: [[8.3, 20, -9.9], [6.2, 14.4, -6.6], [4.6, 10.2, -3.4], [3.3, 7.0, -0.2]], seed: 9 },
  C: { color: '#cdbfe6', deep: '#7f6fb0', tip: '#efe6ff', hub: [4.6, -6 * deg, 1.34], up: [[8.4, 20.3, -10.6], [7.0, 14.6, -7.4], [5.9, 10.2, -4.6], [5.2, 7.2, -2.2]], seed: 14 },
});

// ---- grooves between the outer fibres: where a branch can slip inside -------------------------------
const ring = FIBRES.filter(f => f.R > BUNDLE * 0.74).sort((a, b) => a.phi - b.phi), grooves = ring.map((f, i) => { const g = ring[(i + 1) % ring.length]; return wrap(f.phi + wrap(g.phi - f.phi) / 2); });
const grooveNear = a => grooves.reduce((m, g) => (Math.abs(wrap(g - a)) < Math.abs(wrap(m - a)) ? g : m));

/** Turn a list of [x, angle, height] into points that hug the bundle. */
const hug = P => P.map(p => around(...p));

function plan(unit) {
  const X = AXONS()[unit], r = rng(X.seed), edges = [], leaves = unitOf(unit).map(f => { const inner = f.R < BUNDLE * 0.74, a = inner ? grooveNear(f.phi + clamp(wrap(40 * deg - f.phi), -70 * deg, 70 * deg)) : f.ja; return { f, inner, x: f.jx, a: X.hub[1] + wrap(a - X.hub[1]) }; });
  const D = (p, q) => Math.hypot((p.x - q.x) * 0.9, (p.a - q.a) * BUNDLE), mid = g => ({ x: g.reduce((s, l) => s + l.x, 0) / g.length, a: g.reduce((s, l) => s + l.a, 0) / g.length });
  // A branch is a smooth arc in (x, angle, height): it leaves in the direction its parent arrived, so limbs flow like those of a tree.
  const U = q => [q.x, q.a * BUNDLE, q.s * BUNDLE], arc = (p, dp, q, dq, n, wob = 1) => { const A = U(p), B = U(q), L = dist(A, B) * 1.05, ph = r.range(0, 6), am = r.range(0.05, 0.09) * Math.min(L, 3) * wob; return Array.from({ length: n + 1 }, (_, i) => { const u = i / n, u2 = u * u, u3 = u2 * u, h = k => (2 * u3 - 3 * u2 + 1) * A[k] + (u3 - 2 * u2 + u) * L * dp[k] + (3 * u2 - 2 * u3) * B[k] + (u3 - u2) * L * dq[k], w = Math.sin(u * Math.PI) * am; return [h(0) + w * Math.sin(u * 9 + ph), (h(1) + w * Math.cos(u * 6 + ph)) / BUNDLE, Math.max(h(2) / BUNDLE, lerp(p.s, Math.min(p.s, q.s), Math.min(1, u * 3)) - 0.02)]; }); };
  const leafPath = (from, d0, l) => { const to = { x: l.x + (from.x > l.x ? 0.32 : -0.32), a: l.a - (l.inner ? 0 : 0.10) * Math.sign(l.a - from.a || 1), s: l.inner ? 1.02 : 1.072 }, d1 = norm([from.x > l.x ? -0.6 : 0.6, 0.5 * Math.sign(l.a - from.a || 1), l.inner ? -0.9 : -0.35]), P = hug(arc(from, d0, to, d1, Math.max(4, Math.round(D(from, l) / 0.45)))), e = P[P.length - 1];
    if (!l.inner) { const f = l.f, m = onFibre(f, f.jx + (from.x > l.x ? 0.12 : -0.12), f.ja - 0.13 * Math.sign(l.a - from.a || 1), 0.10).p; return [...P, m, onFibre(f, f.jx, f.ja, 0.055).p]; }
    const end = onFibre(l.f, l.x, l.f.ja, 0.03).p; return [...P, mix3(e, mix3(end, [l.x, 0.3, 0], 0.1), 0.38), mix3(e, end, 0.74), end]; };
  const hub = around(...X.hub), pre = X.up[X.up.length - 1], ht = X.hub[1] + 0.03 * X.hub[0], dh = norm(sub(hub, pre)), down = norm([dh[0], -dh[1] * Math.sin(ht) + dh[2] * Math.cos(ht), dh[1] * Math.cos(ht) + dh[2] * Math.sin(ht)]);   // arrival of the trunk, in (x, angle, height)
  const trunk = { path: [...X.up, hub], n: leaves.length, parent: -1, kids: [] }; edges.push(trunk);
  const grow = (g, from, d0, parent, level) => {
    if (g.length === 1) { const e = { path: leafPath(from, d0, g[0]), n: 1, parent, kids: [], leaf: g[0].f }; edges[parent].kids.push(edges.length); edges.push(e); return; }
    let a = g[0], b = g[1], m = -1; for (const p of g) for (const q of g) if (D(p, q) > m) { m = D(p, q); a = p; b = q; }
    for (const part of [g.filter(l => D(l, a) <= D(l, b)), g.filter(l => D(l, a) > D(l, b))]) {
      if (part.length === 1) { grow(part, from, d0, parent, level); continue; }
      const c = mid(part), k = level ? 0.55 : 0.48, to = { x: lerp(from.x, c.x, k) + (level % 2 ? 0.55 : -0.75) * Math.min(1, D(from, c) / 4), a: lerp(from.a, c.a, k), s: Math.max(1.10, from.s - 0.10 - 0.02 * level) }, go = norm(sub(U({ ...c, s: 1.09 }), U(from))), d1 = norm(add(mul(d0, 0.25), go)), n = Math.max(4, Math.round(D(from, to) / 0.45)), e = { path: hug(arc(from, d0, to, d1, n)), n: part.length, parent, kids: [] };
      if (D(from, to) < 0.75) { grow(part, from, d0, parent, level + 1); continue; }                    // too short for a limb of its own: fork here
      edges[parent].kids.push(edges.length); edges.push(e); grow(part, to, d1, edges.length - 1, level + 1);
    }
  };
  grow(leaves, { x: X.hub[0], a: X.hub[1], s: X.hub[2] }, down, 0, 0);
  const iron = e => { for (let q = 0; q < 3; q++) e.path = e.path.map((p, i, P) => (i === 0 || i === P.length - 1 ? p : mix3(p, mix3(P[i - 1], P[i + 1], 0.5), 0.5))); e.cv = curve(e.path, { samples: Math.max(48, e.path.length * 14) }); e.len = e.cv.length; };                    // iron out elbows
  for (const e of edges) { if (e.parent >= 0) iron(e); else { e.cv = curve(e.path, { samples: 96 }); e.len = e.cv.length; } e.sleeves = sleeves(e); }
  if (unit === 'B') {                                                              // sprouts leave the neighbour at a bare gap between two sleeves, wander, and end on the empty junction
    const own = edges.slice(1); for (const e of own) { const S = e.sleeves; e.bareAt = S.length ? S.map(q => q.a + q.l + NODE / 2) : [0.45 * e.len]; }
    rescued.forEach((f, k) => {
      const inner = f.R < BUNDLE * 0.74, ta = inner ? grooveNear(f.phi + clamp(wrap(40 * deg - f.phi), -70 * deg, 70 * deg)) : f.ja, target = around(f.jx + 0.3, ta, 1.06); let best = null;
      for (const e of own) for (const at of e.bareAt) { const u = at / e.len, p = e.cv.at(u), out = Math.hypot(p[1] - 0.3, p[2]) / (BUNDLE * belly(p[0])), d = dist(p, target) + (dist(p, target) < 2.3 ? 4 : 0) + (e.used || 0) * 1.6 + (e.leaf && e.leaf.R < BUNDLE * 0.74 ? 1.5 : 0); if (u < 0.97 && out > 1.03 && (!best || d < best.d)) best = { e, u, p, d }; }
      best.e.used = (best.e.used || 0) + 1; const p = best.p, q = { x: p[0], a: wrap(Math.atan2(p[2], p[1] - 0.3) - 0.03 * p[0]), s: Math.hypot(p[1] - 0.3, p[2]) / (BUNDLE * belly(p[0])) }, t = { x: f.jx + 0.35, a: q.a + wrap(ta - 0.10 - q.a), s: inner ? 1.02 : 1.08 };
      const n = Math.max(6, Math.round(dist(p, target) / 0.4)), side = k % 2 ? 1 : -1, go = norm(sub(U(t), U(q))), P = arc(q, mul(norm(add(go, [side * 0.55, 0.35 * side, 0.45])), 0.8), t, mul(norm(add(go, [-0.25 * side, 0.30, -0.35])), 0.8), n, 2.2);
      const pts = hug(P), end = onFibre(f, f.jx, f.ja, 0.05).p; pts[0] = p; const e = { path: inner ? [...pts, mix3(pts[pts.length - 1], end, 0.4), mix3(pts[pts.length - 1], end, 0.75), end] : [...pts, onFibre(f, f.jx + 0.12, f.ja - 0.13, 0.10).p, onFibre(f, f.jx, f.ja, 0.055).p], n: 1, parent: edges.indexOf(best.e), at: best.u, kids: [], leaf: f, sprout: k, sleeves: [] }; iron(e); edges.push(e);
    });
  }
  // for every point its share of the way from the start to the junctions, so that a pulse reaches all of them together
  const rest = e => e.len + (e.kids.length ? Math.max(...e.kids.map(k => rest(edges[k]))) : 0);
  edges.forEach((e, i) => { const p = edges[e.parent]; e.d0 = p ? (e.at !== undefined ? lerp(p.d0, p.d1, e.at) : p.d1) : 0; const L0 = p ? p.L1 : 0; e.L1 = L0 + e.len; e.d1 = e.kids.length ? e.L1 / (e.L1 + Math.max(...e.kids.map(k => rest(edges[k])))) : 1; });
  edges.forEach(e => { if (e.sprout === undefined) return; e.d1 = 1; });
  for (const e of edges) { e.r1 = LEAF_R * Math.pow(e.n, THICK); e.r0 = e.parent < 0 ? e.r1 : Math.min(LEAF_R * Math.pow(edges[e.parent].n, THICK), e.r1 * 1.35); if (e.sprout !== undefined) e.r0 = e.r1 = LEAF_R * 0.86; }
  return edges;
}

/** Myelin of a branch: [{a: start, l: length}]. The last stretch before a junction and the arms of a fork stay bare. */
function sleeves(e) {
  const L = e.len, from = e.parent < 0 ? 0.06 : FORK, to = e.leaf ? (L > 1.2 ? L * (e.leaf.R < BUNDLE * 0.74 ? 0.50 : 0.62) : 0) : L - FORK * 0.6, n = Math.max(1, Math.round((to - from) / (SLEEVE + NODE))), step = (to - from + NODE) / n;
  return to - from < 0.34 ? [] : Array.from({ length: n }, (_, k) => ({ a: from + k * step, l: step - NODE }));
}

/** Centre-line tube, see the note at the top. Beyond its ends a strand runs straight on: used for round caps. */
function strand(B, cv, S, sides, make) { const row = []; for (const s of S) { const f0 = cv.frame(clamp(s / cv.length)), over = s < 0 ? s : Math.max(0, s - cv.length), f = over ? { ...f0, p: mad(f0.p, f0.t, over) } : f0, base = B.count; for (let j = 0; j <= sides; j++) { const a = j / sides * TAU, d = add(mul(f.n, Math.cos(a)), mul(f.b, Math.sin(a))); B.v(f.p, d, s, j / sides, make(s, f)); B.extra(s, f); } row.push(base); } for (let i = 0; i < row.length - 1; i++) for (let j = 0; j < sides; j++) B.quad(row[i] + j, row[i] + j + 1, row[i + 1] + j + 1, row[i + 1] + j); }
class Wire extends Builder { constructor() { super(); this.a = []; this.b = []; this.e = () => [0, 0, 0, 0, 0, 0, 0, 0]; } extra(s, f) { const q = this.e(s, f); this.a.push(q[0], q[1], q[2], q[3]); this.b.push(q[4], q[5], q[6], q[7]); } done() { return { ...super.done(), skI: new Float32Array(this.a), skW: new Float32Array(this.b) }; } }
const steps = (a, b, d) => { const n = Math.max(2, Math.ceil((b - a) / d)); return Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n)); };

/** Coin-like contacts of one junction: offsets along and around the fibre. */
const coins = f => { const r = rng(f.i * 7 + 3); return Array.from({ length: BOUTONS }, (_, k) => { const q = Math.sqrt((k + 0.55) / BOUTONS), a = k * 2.39996 + f.seed * 6; return { u: 0.29 * q * Math.cos(a) + r.range(-0.03, 0.03), v: 0.17 * q * Math.sin(a) + r.range(-0.02, 0.02), size: r.range(0.052, 0.082) * (1.12 - 0.35 * q), far: q * ARBOR * 0.95 }; }); };

const WIRE_VERT = `
out vec4 vW;out float vG;  /* vW: how much of the branch is left beyond this point, pulse coordinate, edge, arc. vG: 1 = only the empty tube is left here */
void deform(inout vec3 p,inout vec3 n,VIn v){int e=int(v.col.z+.5);float s=v.uv.x,k=uKeep[e]-max(s,0.),whole=step(50.,uKeep[e]),r=v.col.x;
  float t=sat(k/(.03+r*2.));float grow=whole>.5?1.:sqrt(t*(2.-t));float bulb=(1.-whole)*exp(-pow(abs((k-.09)/.075),2.))*uBulb;
  float nz=vnoise(vec3(s*5.,v.col.z*3.,1.));vG=aSkW.x*(1.-whole)*ramp(.02,-.10,k);r*=max(grow*(1.+bulb)*(1.+.32*(nz-.5)),vG*aSkW.x*(${GHOST}*.70+${GHOST}*.6*nz));
  vec3 c=v.pos+aSkI.xyz*uLift[e];float w=(1.-whole)*uWag[e]*exp(-max(k,0.)/.30);c+=w*vec3(sin(uT*1.3+v.col.z*2.1),.55*sin(uT*1.9+v.col.z*1.3+1.),.7*cos(uT*1.1+v.col.z*.7));
  c+=.012*vec3(sin(s*2.1+uT*.8+v.col.z),sin(s*1.7+uT*.63+v.col.z*2.),cos(s*1.9+uT*.7))*aSkI.w;
  p=c+n*r;vW=vec4(k,v.col.y,v.col.z,s);}`;
const PULSE = () => `
const vec3 GOLD=${v3('signal')},HOT=${v3('signalHot')};
/* the message: sharp front, soft tail */
/* pointed out: how far the colour has run down this nerve, how strongly; .z = how far this nerve steps back while another is pointed out */
float marked(float d){return uShow.y*smoothstep(0.,.12,uShow.x*1.15-d);}
float pulse(float d){float k=uFront-d;return uFront<=0.?0.:(k<0.?exp(-k*k*2600.):exp(-k*13.)*.8+.2*exp(-k*4.))*uAmp;}
`;
const WIRE = () => `in vec4 vW;in float vG;` + PULSE() + `
void surface(inout Surface s,FIn f){
  if(uPass>.5)return;
  float a=f.uv.y*6.2831853,x=vW.w,n=vnoise(vec3(x*3.,cos(a)*1.3,sin(a)*1.3+vW.z)),st=vnoise(vec3(x*2.2,cos(a)*7.,sin(a)*7.+vW.z*3.)),sp=vnoise(vec3((x-uT*.16)*8.,cos(a)*2.4,sin(a)*2.4+vW.z*5.));
  vec3 c=mix(uDeep,uColor,.45+.5*n);c=mix(c,uTip,smoothstep(.62,.80,sp)*.55);c*=.82+.36*st;c=mix(c,vec3(dot(c,vec3(.3,.5,.2)))*vec3(.92,.86,1.15),uSick);
  s.albedo=c;s.N=bump(s.N,f.P,st*.6+n*.5+.4*smoothstep(.6,.8,sp),.012);s.rough=.30+.25*uSick;s.spec=.75;s.sss=.8;s.sssCol=uColor*vec3(.8,1.,1.2);s.trans=.5;s.rim=.75*(1.-.6*uSick);s.rimPow=2.2;s.rimCol=uTip;
  if(vG>.01){float fr=1.-sat(dot(s.N,f.V));vec3 gc=mix(vec3(.36,.27,.47),vec3(.72,.62,.86),st*.6+.4*fr);s.albedo=mix(s.albedo,gc*.86,vG);s.rim=mix(s.rim,.22,vG);s.rimCol=mix(s.rimCol,vec3(.75,.66,1.),vG);s.sssCol=mix(s.sssCol,vec3(.6,.4,.7),vG);}
  float mk=marked(vW.y)*(1.-vG);s.albedo*=1.-.35*uShow.z;s.rim*=1.-.5*uShow.z;s.emis+=uColor*uGlow*(1.-vG)*((.16+.30*smoothstep(.60,.82,sp))*(1.-.7*uShow.z)+.55*mk);if(vW.x<20.&&vG<.5)s.emis+=uTip*uGlow*(1.-uSick)*.55*exp(-max(vW.x,0.)*2.2);                 /* a growing end glows */
  float w=pulse(vW.y);if(w>.004){s.albedo=mix(s.albedo,GOLD*vec3(1.,.75,.3),sat(w*1.4)*.8);s.emis+=mix(GOLD,HOT,.5*w)*w*(1.9+1.2*w);s.rimCol=mix(s.rimCol,GOLD,sat(w*2.));}
}`;
// Myelin: pearl sleeves that keep standing after the axon inside them has gone, only paler and a little collapsed.
const SLEEVE_VERT = `
out vec4 vW;out float vE;
void deform(inout vec3 p,inout vec3 n,VIn v){int e=int(v.col.z+.5);float s=v.uv.x,k=uKeep[e]-s,q=aSkW.x,sd=aSkW.y,a=v.uv.y*6.2831853;vE=1.-smoothstep(-.15,.15,k);
  float R=v.col.x,sh=pow(max(0.,1.-pow(abs(q),7.)),.6),r=R*mix(.62,1.,sh);
  float na=wrapA(a-sd*40.),nq=pow(abs((q-(sd-.5)*.6)/.34),2.)+na*na/.55;r+=R*.17*exp(-nq*nq);r*=1.+.22*(vnoise(vec3(s*1.7+sd*9.,cos(a)*.8,sin(a)*.8))-.5);
  float sag=vE*(.44+.40*vnoise(vec3(s*2.4,sd*50.,cos(a)*1.4)));r*=1.-sag;
  vec3 c=v.pos+.012*vec3(sin(s*2.1+uT*.8+v.col.z),sin(s*1.7+uT*.63+v.col.z*2.),cos(s*1.9+uT*.7))*aSkI.w;
  p=c+n*r;n=normalize(n+aSkI.xyz*sign(q)*pow(abs(q),8.)*1.3);vW=vec4(q,v.col.y,sd,s);}`;
const SLEEVE_FRAG = () => `in vec4 vW;in float vE;` + PULSE() + `
void surface(inout Surface s,FIn f){
  if(uPass>.5)return;
  float q=vW.x,sd=vW.z,a=f.uv.y*6.2831853,x=vW.w;vec3 rg=vec3(x,cos(a)*.6,sin(a)*.6);float n=vnoise(rg*3.4+sd*30.),n2=vnoise(rg*vec3(4.,9.,9.)+sd*11.),end=smoothstep(.72,.97,abs(q)),loops=.5+.5*sin((1.-abs(q))*70.);
  float nv=sat(dot(f.N,f.V)),na=wrapA(a-sd*40.),nq=pow(abs((q-(sd-.5)*.6)/.26),2.)+na*na/.34,nu=ramp(1.1,.6,nq);
  vec3 fi=mix(vec3(1.,.70,.66),vec3(.70,.62,1.12),.5+.5*cos(6.2832*(nv*1.2+n*.5+sd)));
  /* cream pearl outside; through the middle of the clear sleeve the axon inside shows in the colour of its nerve */
  vec3 c=${v3('myelin')}*mix(vec3(1.),fi,.42)*(.62+.26*n2+.14*n);float core=smoothstep(.40,.97,nv)*(1.-vE)*(1.-nu*.8);
  float mk=marked(vW.y)*(1.-vE);c=mix(c,mix(uDeep,uColor,.62+.5*n)*.85,core*.62);c=mix(c,uColor*(.55+.35*n2),mk*.55*smoothstep(.10,.60,nv));s.emis+=uColor*core*uGlow*(.08+.14*n2)*(1.-.7*uShow.z)+uColor*mk*(.10+.34*core);c*=1.-.36*uShow.z;c=mix(c,mix(uDeep,uColor,.6)*.8,end*(.30+.40*(1.-loops))*(1.-vE));c=mix(c,mix(vec3(.42,.30,.86),vec3(.72,.56,1.),n2),nu*.50);
  c=mix(c,mix(vec3(.38,.29,.48),vec3(.74,.64,.86),.5*n2+.5*(1.-nv))*.80,vE*.92);
  s.albedo=c;s.N=bump(s.N,f.P,.4*n2+.3*n+end*loops*.12+nu*.4,.010);s.rough=.16+.12*n2+.3*vE;s.spec=1.3*(1.-.7*vE);s.sss=.7;s.sssCol=mix(mix(vec3(1.,.66,.58),uColor,.18),vec3(.6,.4,.7),vE);s.trans=.35;s.rim=.50*(1.-.5*vE);s.rimPow=2.6;s.rimCol=mix(vec3(1.,.86,.80),${v3('myelinSheen')},.45+.55*vE);
  /* what is left of a lost branch is solid and pale: drawn see-through, such a thin tube looks stippled */
  s.emis+=c*.05*(1.-vE);
  float w=pulse(vW.y)*(1.-vE);if(w>.004){float ed=.50+1.1*end;s.emis+=mix(GOLD*vec3(1.,.74,.22),HOT,.45*w*w)*w*ed*(.55+1.1*pow(nv,2.));s.albedo=mix(s.albedo,GOLD*vec3(1.,.7,.25),sat(w*1.3)*.85);s.rimCol=mix(s.rimCol,GOLD,sat(w*2.));}
}`;
const WRAP = `float wrapA(float a){return atan(sin(a),cos(a));}\n`;

export function buildNerves(E) {
  const nodes = [], axons = {}, U0 = { uKeep: new Float32Array(EDGES).fill(99), uLift: new Float32Array(EDGES), uWag: new Float32Array(EDGES), uFront: 0, uAmp: 1, uSick: 0, uGlow: 1, uBulb: 0.9, uT: 0, uShow: [0, 0, 0], uDeep: [0, 0, 1], uTip: [1, 1, 1] };
  const wire = E.material({ name: 'axon', color: C.nerve, vert: WIRE_VERT, surf: WIRE(), uniforms: U0 }), sheath = E.material({ name: 'myelin', color: C.nerve, vert: WRAP + SLEEVE_VERT, surf: WRAP + SLEEVE_FRAG(), uniforms: U0 });
  for (const u of 'ABC') {
    const edges = plan(u), B = new Wire(), M = new Wire(); if (edges.length > EDGES) throw new Error('too many branches');
    edges.forEach((e, i) => {
      const L = e.len, f = e.leaf, nrm = f ? onFibre(f, f.jx, f.ja).n : [0, 0, 0], R = s => lerp(e.r0, e.r1, smooth(0, 0.35, s)) * (f ? lerp(1, 0.72, smooth(0.5, 1, s / L)) : 1), dd = s => lerp(e.d0, e.d1, s / L);
      B.e = s => { const w = f ? smooth(0.55, 1, s / L) : 0, free = e.parent < 0 ? smooth(0, 1, 1 - s / L) + 0.0 : 0; return [nrm[0] * w, nrm[1] * w, nrm[2] * w, free * 4, e.sprout !== undefined ? 0 : f ? 1 - smooth(0.30, 0.80, s / L) : 1, 0, 0, 0]; };          // an empty tube thins out before it reaches the fibre
      // Round caps at both ends and a slight swelling make parent and children melt into one soft fork; a sprout stands on a flared foot.
      const cap = [0.35, 0.65, 0.86, 0.97, 1], S0 = e.parent < 0 || e.sprout !== undefined ? [] : [...cap].reverse().map(c => -c * R(0)), S1 = e.kids.length ? cap.map(c => L + c * R(L)) : [], rd = s => { const o = s < 0 ? -s / R(0) : s > L ? (s - L) / R(L) : 0, foot = e.sprout !== undefined ? 1 + 1.1 * Math.exp(-s / 0.055) : 1 + (e.parent < 0 ? 0 : 0.16 * Math.exp(-Math.max(0, s) / 0.07)) + (e.kids.length ? 0.16 * Math.exp(-Math.max(0, L - s) / 0.07) : 0); return R(clamp(s, 0, L)) * foot * Math.sqrt(Math.max(0.0004, 1 - o * o)); };
      strand(B, e.cv, [...S0, ...steps(0, L, e.parent < 0 ? 0.12 : 0.065), ...S1], e.n > 1 ? 12 : 9, s => [rd(s), dd(clamp(s, 0, L)), i, 1]);
      if (f) for (const c of coins(f)) { const p = [0.45, 0.75, 1].map(k => onFibre(f, f.jx + c.u * k, f.ja + c.v * k / f.size, 0.05 + 0.03 * Math.sin(k * 3) - 0.02 * k).p), cv = curve([onFibre(f, f.jx, f.ja, 0.055).p, ...p], { samples: 16 }), K = c.far / cv.length; B.e = () => [...nrm, 0, 0, 0, 0, 0]; const S = steps(0, cv.length, 0.05), at = B.count; strand(B, cv, S, 6, () => [0.017, 1.01, i, 1]); for (let k = at; k < B.count; k++) B.t[k * 2] = L + B.t[k * 2] * K; }
      e.sleeves.forEach(({ a, l }, k) => {
        const r = rng(i * 31 + k + X(u)), sd = r(), mid = a + l / 2; M.e = (s, fr) => [...fr.t, e.parent < 0 ? 4 * smooth(0, 1, 1 - s / L) : 0, (s - mid) / (l / 2), sd, 0, 0];
        strand(M, e.cv, [0, 0.012, 0.035, 0.07, 0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.88, 0.93, 0.965, 0.988, 1].map(v => a + v * l), e.n > 1 ? 16 : 12, s => [(R(s) * SHEATH) + 0.006, dd(s), i, 1]);
      });
    });
    const o = AXONS()[u], set = { uKeep: new Float32Array(EDGES).fill(99), uLift: new Float32Array(EDGES), uWag: new Float32Array(EDGES), uColor: rgb(o.color), uDeep: rgb(o.deep), uTip: rgb(o.tip) }, w = E.mesh(B.done(), wire, { uniforms: { ...set } }), m = E.mesh(M.done(), sheath, { uniforms: { ...set } });
    // order of loss: neighbouring branches go together, one small cluster after another (depth-first through the tree)
    const order = []; const walk = i => { const e = edges[i]; if (e.leaf && e.sprout === undefined) order.push(e); [...e.kids].reverse().forEach(walk); }; walk(0); const sprouts = edges.filter(e => e.sprout !== undefined);
    axons[u] = { edges, wire: w, sleeves: m, set, order, sprouts, unit: u }; nodes.push(w, m);
  }
  function X(u) { return u.charCodeAt(0) * 100; }

  // ---- contacts ----------------------------------------------------------------------------------
  const spots = []; for (const u of 'ABC') for (const e of axons[u].edges) if (e.leaf) for (const c of coins(e.leaf)) { const f = e.leaf, a = f.ja + c.v / f.size, p = onFibre(f, f.jx + c.u, a, 0.012); spots.push({ e, u, c, p: p.p, n: p.n, q: quat.between([0, 1, 0], p.n) }); }
  const NB = spots.length, bI = instances(spots.map(s => ({ pos: s.p, rot: s.q, scale: s.c.size })));
  const coinGeo = displace(ico(1, 2), p => { const k = 1 + 0.10 * noise3(p[0] * 2, p[1] * 2, p[2] * 2); return [p[0] * k, p[1] * (p[1] > 0 ? 0.62 : 0.35) * k, p[2] * k]; });
  const bouton = E.material({ name: 'contact', color: '#ffffff', instanceColor: true, sss: 0.8, sssColor: '#8fd8ff', trans: 0.5, rough: 0.28, spec: 0.8, rim: 0.8, rimPow: 2.2, rimColor: '#d8f0ff',
    surf: `const vec3 GOLD=${v3('signal')},HOT=${v3('signalHot')};void surface(inout Surface s,FIn f){if(uPass>.5)return;vec3 w=worley(f.L*4.2+f.dat.x);float ves=ramp(.42,.18,w.x);s.albedo=mix(s.albedo*.72,s.albedo*1.1+.10*${v3('vesicle')},ves);s.sssCol=f.icol.rgb;s.rimCol=mix(vec3(1.),f.icol.rgb*1.6,.6);s.N=bump(s.N,f.P,ves*.6,.012);s.emis+=f.icol.rgb*(.08+.18*ves)*f.dat.z;float g=f.dat.y;s.albedo=mix(s.albedo,GOLD*.8,sat(g)*.7);s.emis+=mix(GOLD,HOT,.5*g)*g*(1.2+1.6*ves);}` });
  const coinMesh = E.mesh(coinGeo, bouton, { instances: bI }); nodes.push(coinMesh);

  // ---- growth cones: a flat soft hand with searching fingers -----------------------------------------
  const finger = (k, n) => { const a = lerp(-1.45, 1.45, k / (n - 1)), l = 2.9 + 1.2 * Math.sin(k * 2.3 + 1), d = [Math.cos(a), 0.10 * Math.sin(k * 3.1), Math.sin(a)], g = tube([mul(d, 0.35), mad(mul(d, 1.1), [0, 1, 0], 0.10), mad(mul(d, l), [0, 1, 0], -0.12)], u => 0.125 * (1 - 0.70 * u), { seg: 14, sides: 7, capRings: 3 }); for (let i = 0; i < g.pos.length / 3; i++) g.col.set([g.uv[i * 2], k, l, 1], i * 4); return g; };
  const palm = displace(ico(1, 3), p => { const k = 1 + 0.16 * noise3(p[0] * 2.2, p[1] * 2, p[2] * 2.2); return [p[0] * (p[0] > 0 ? 0.80 : 1.7) * k, p[1] * 0.30 * k, p[2] * (0.86 - 0.52 * Math.max(0, -p[0])) * k]; }); for (let i = 0; i < palm.pos.length / 3; i++) palm.col.set([0, 0, 0, 1], i * 4);
  const cone = E.material({ name: 'growthCone', color: '#b98aff', sss: 0.9, sssColor: '#c07bff', trans: 0.7, rough: 0.28, spec: 0.8, rim: 1.0, rimPow: 1.9, rimColor: '#e8ccff', uniforms: { uT: 0 },
    vert: `void deform(inout vec3 p,inout vec3 n,VIn v){float u=v.col.x,k=v.col.y,sd=iDat.x*3.7;if(u>0.){float g=.62+.38*sin(uT*2.1+k*2.6+sd);p*=mix(1.,g,u);float w=u*u;p.y+=w*.42*sin(uT*2.7+k*1.9+sd);p.z+=w*.38*sin(uT*2.2+k*2.7+sd*2.);}else p*=1.+.07*sin(uT*3.1+sd+v.pos.x*2.);}`,
    surf: `void surface(inout Surface s,FIn f){if(uPass>.5)return;float n=vnoise(f.L*3.),a=vnoise(vec3(atan(f.L.z,f.L.x+.6)*7.,length(f.L.xz)*2.-uT*.8,f.dat.x));s.albedo=mix(${v3('neighbourDeep')}*1.3,uColor*1.15,.35+.7*n);s.albedo=mix(s.albedo,vec3(.93,.80,1.),smoothstep(.55,.8,a)*.5);s.N=bump(s.N,f.P,n*.5+a*.4,.012);s.emis+=uColor*(.40+.55*f.col.x+.45*smoothstep(.5,.8,a));}` });
  const NS = axons.B.sprouts.length, cones = E.mesh(merge([palm, ...Array.from({ length: 9 }, (_, k) => finger(k, 9))]), cone, { instances: instances(axons.B.sprouts.map((e, i) => ({ dat: [i, 0, 0, 0], scale: 0 }))) }); nodes.push(cones);

  // ---- the warm bloom when a new twig touches down -------------------------------------------------------
  const halo = E.material({ name: 'welcome', color: '#ffb27a', blend: 'add', backfaces: false, surf: `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V));s.alpha=f.dat.x;s.albedo=vec3(0);s.emis=mix(vec3(1.,.36,.22),vec3(1.,.72,.50),pow(nv,3.))*pow(nv,3.2)*.42;s.rim=0.;s.spec=0.;s.sss=0.;s.trans=0.;}` });
  const HI = instances(rescued.map(f => ({ pos: onFibre(f, f.jx, f.ja, 0.05).p, scale: 1, dat: [0, 0, 0, 0] }))), hP = HI.pos.slice(), hD = new Float32Array(NS * 4), halos = E.mesh(ico(1, 3), halo, { instances: HI, order: 6 }); nodes.push(halos);

  const cP = new Float32Array(NS * 4), cR = new Float32Array(NS * 4), bP = bI.pos.slice(), bC = new Float32Array(NB * 4), bD = new Float32Array(NB * 4), tips = axons.B.sprouts.map(e => e.path[0]), RGB = { A: rgb(C.nerve), B: rgb(C.neighbour), C: rgb('#cdbfe6') };
  const wag = (t, i) => [Math.sin(t * 1.3 + i * 2.1), 0.55 * Math.sin(t * 1.9 + i * 1.3 + 1), 0.7 * Math.cos(t * 1.1 + i * 0.7)];
  return { nodes, axons, tips,
    /** G: { A:{front, amp, sick, glow, keep(edge) → length left, lift(fibre) }, ... } from unit.js */
    update(G, t, welcome) {
      for (const u of 'ABC') { const X = axons[u], g = G[u], o = X.set; X.edges.forEach((e, i) => { o.uKeep[i] = g.keep(e); o.uLift[i] = e.leaf ? g.lift(e.leaf) : 0; o.uWag[i] = e.sprout !== undefined ? 0.10 * (1 - smooth(0.80, 1, o.uKeep[i] / (e.len + ARBOR))) * smooth(0, 0.15, o.uKeep[i] / e.len) : 0; }); const v = { uKeep: o.uKeep, uLift: o.uLift, uWag: o.uWag, uFront: g.front, uAmp: g.amp, uSick: g.sick, uGlow: g.glow, uT: t, uShow: g.show || [0, 0, 0] }; X.wire.set(v); X.sleeves.set(v); }
      spots.forEach((s, i) => { const g = G[s.u], X = axons[s.u], k = s.e.idx ??= X.edges.indexOf(s.e), keep = X.set.uKeep[k], on = keep > 50 ? 1 : clamp((keep - s.e.len - s.c.far) / 0.06), l = X.set.uLift[k], b = Math.sin(t * 1.7 + i) * 0.03, sc = s.c.size * on * (1 + b + 0.10 * g.hit); bP[i * 4] = s.p[0] + s.n[0] * l; bP[i * 4 + 1] = s.p[1] + s.n[1] * l; bP[i * 4 + 2] = s.p[2] + s.n[2] * l; bP[i * 4 + 3] = Math.max(sc, 1e-4); const c = RGB[s.u], q = 1 - g.sick * 0.6; const h = g.show ? g.show[1] * smooth(0.9, 1, g.show[0] * 1.15) : 0, q2 = q * (1 - 0.4 * (g.show?.[2] || 0)); bC[i * 4] = c[0] * q2; bC[i * 4 + 1] = c[1] * q2; bC[i * 4 + 2] = c[2] * q2; bC[i * 4 + 3] = 1; bD[i * 4] = i; bD[i * 4 + 1] = g.hit; bD[i * 4 + 2] = g.glow * (1 + 1.6 * h); });
      coinMesh.stream({ count: NB, pos: bP, col: bC, dat: bD });
      const B = axons.B; B.sprouts.forEach((e, k) => { const i = B.edges.indexOf(e), keep = Math.min(B.set.uKeep[i], e.len), u = clamp(keep / e.len), f = e.cv.frame(u), w = wag(t, i), a = B.set.uWag[i], p = [f.p[0] + w[0] * a, f.p[1] + w[1] * a, f.p[2] + w[2] * a]; tips[k] = p; const live = B.set.uKeep[i] > 50 ? 0 : smooth(0.0, 0.06, u) * (1 - smooth(e.len + 0.02, e.len + 0.2, B.set.uKeep[i])), c = [0, 0.3, 0], up = norm([0, p[1] - 0.3, p[2]]), x = norm(add(f.t, mul(w, 0.35))), z = norm(cross(x, up)), y = cross(z, x), q = basis(x, y, z); cP.set([p[0], p[1], p[2], 0.120 * live], k * 4); cR.set(q, k * 4); });
      cones.stream({ count: NS, pos: cP, rot: cR }); for (let k = 0; k < NS; k++) { hD[k * 4] = welcome[k]; hP[k * 4 + 3] = 0.45 + 0.75 * Math.sqrt(1 - Math.min(1, welcome[k])); } halos.stream({ count: NS, pos: hP, dat: hD }); halos.visible = welcome.some(v => v > 0.004); cones.visible = cP.some((v, i) => i % 4 === 3 && v > 0.001); cones.set({ uT: t });
    } };
}
/** Quaternion from three axes. */
function basis(x, y, z) { const m = [x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]], t = m[0] + m[4] + m[8]; let q; if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m[5] - m[7]) / s, (m[6] - m[2]) / s, (m[1] - m[3]) / s, s / 4]; } else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; q = [s / 4, (m[3] + m[1]) / s, (m[6] + m[2]) / s, (m[5] - m[7]) / s]; } else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; q = [(m[3] + m[1]) / s, s / 4, (m[7] + m[5]) / s, (m[6] - m[2]) / s]; } else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; q = [(m[6] + m[2]) / s, (m[7] + m[5]) / s, s / 4, (m[1] - m[3]) / s]; } return q; }
