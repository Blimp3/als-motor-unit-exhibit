// Neuron scene: TDP-43. Sky-blue specks live in the nucleus. uOut 0..1 lets them drift out through the pores one after another; uClump 0..1
// gathers them into threads (skeins) and lumpy vermilion inclusions with dark cores. One group (uGroup) can stand out: larger, brighter, followed by the camera
// from the nucleus (uAway) into the first knot (uKnot). Its path is in layout.js.
import { C } from '../../palette.js';
import { rgb, rng, mad, norm, add, sub, mul, dot, dist, len, lerp, noise3, mix3, quat } from '../../../engine/math.js';
import { ico, displace, instances } from '../../../engine/geo.js';
import { Field, prim, meshField } from '../../../engine/sdf.js';
import { tubes, wander, rounded } from './mesher.js';
import { DIM, WIN, GROUP, MEMBERS, bodyDist } from './layout.js';
import { DETAIL, CALM } from './glsl.js';
import { inFront } from './inside.js';

const v3 = (hex, g = 1) => `vec3(${rgb(hex, g).map(v => v.toFixed(4)).join(',')})`, N = DIM.nucleus, NL = DIM.nucleolus;
export const COUNT = { specks: 440, threads: 200, mainThreads: 118 };
/** Where clumps form: position, size, when (0 = first). The first one is the main clump. */
export const SITES = [{ p: DIM.clump, s: 1, w: 0 }, { p: [0.93, 0.56, 0.1], s: 0.62, w: 0.25 }, { p: [-0.82, -0.52, 0.42], s: 0.6, w: 0.2 }, { p: [0.16, -0.86, 0.3], s: 0.52, w: 0.35 }, { p: [1.28, -0.34, -0.12], s: 0.55, w: 0.4 }, { p: [-0.98, 0.42, 0.36], s: 0.5, w: 0.5 }];

export function buildProteins(E) {
  const R = rng(1943), nodes = [];
  // ---- the lumpy inclusion, one shape reused at every site
  const f = new Field(), q = rng(3); let p = [-0.1, 0.02, 0]; for (let i = 0; i < 19; i++) { const r = q.range(0.045, 0.1) * (i < 5 ? 1.25 : 1); f.add(prim.sphere(p, r), { k: 0.035 }); const nxt = mad(p, norm(add(q.dir(), mul(p, -5))), r * 1.2); f.add(prim.cone(p, nxt, 0.028, 0.024), { k: 0.03 }); p = nxt; }
  f.displace((x, y, z) => 0.009 * noise3(x * 26, y * 26, z * 26), 0.009); const lump = meshField(f, [[-0.4, -0.4, -0.4], [0.4, 0.4, 0.4]], 0.0155);
  const rot = SITES.map(() => { const v = [R.gauss(), R.gauss(), R.gauss(), R.gauss()], l = Math.hypot(...v); return v.map(x => x / l); }), I = instances(SITES.map((s, i) => ({ pos: s.p, scale: s.s * 1.12, rot: rot[i], dat: [s.w, R(), 0, 0] })));
  const GROW = `void deform(inout vec3 p,inout vec3 n,VIn v){float w=v.dat.x*.7,k=smoothstep(w,w+.5,uClump),b=vnoise(v.pos*11.+v.dat.y*20.);p*=pow(k,.8)*mix(.62,1.,smoothstep(b*.45,b*.45+.55,k))*uCore;   // swells from a dot as one body, some lobes a little later
  p+=.006*sin(uTime*.8+v.pos.yzx*14.+v.dat.y*30.)*smoothstep(0.,.04,k);}`;
  const clump = (name, core, d, surf) => E.mesh(lump, E.material({ name, uniforms: { uClump: 0, uCore: core }, vert: GROW, surf, ...d }), { instances: I });
  // lumpy red glass around a dark, dense core: where you look straight in you see the core, at the edges the glass catches the light
  nodes.push(clump('clump', 1, { color: C.clump, sss: 0.5, sssColor: '#a00c24', trans: 0.3, rough: 0.38, spec: 0.7, rim: 0.6, rimPow: 2.2, rimColor: '#ffa070' }, DETAIL + `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),b=fbm(f.L*15.),v=vnoise(f.L*64.);s.N=bump(s.N,f.P,b+.3*v*seen(f.L,64.),.014);
  float core=smoothstep(.45,.95,nv+.35*(b-.5)); s.albedo=mix(mix(${v3('#d81f12')},${v3('#ff6a34')},smoothstep(.3,.7,b)),mix(${v3('#1c0318')},${v3('#6b0f2a')},b),core*.88);s.sssCol=mix(s.sssCol,${v3('#4a0620')},core);s.emis+=${v3('#ff4a22')}*.12*(1.-core);}`));
  // ---- threads that tangle around the clumps and between them
  const th = Array.from({ length: COUNT.threads }, (_, i) => { const S = i < COUNT.mainThreads ? SITES[0] : SITES[1 + i % (SITES.length - 1)], a = add(S.p, mul(R.dir(), 0.14 * S.s)), reach = (i % 11 === 0 ? 0.36 : 0.21) * S.s; return { pts: rounded(wander(a, R.dir(), 26 + Math.floor(R() * 14), 0.029, { curl: 0.92, freq: 6.4, seed: i * 3, pull: x => { let v = [0, 0, 0]; const d = sub(x, S.p), l = len(d); v = mad(v, d, -Math.min(0.42, Math.max(0, l - reach * 0.7) * 3.2) / l); const w = bodyDist(x); if (w > -0.2) v = mad(v, x, -Math.min(0.4, (w + 0.2) * 3)); const m = dist(x, N.c); if (m < N.r + 0.14) v = mad(v, sub(x, N.c), Math.min(0.5, (N.r + 0.14 - m) * 5) / m); return v; } }), 1), r: ((r, ph) => u => r * (0.82 + 0.34 * Math.sin(u * 74 + ph)) * Math.min(1, 0.25 + 9 * Math.min(u, 1 - u)))(R.range(0.0024, 0.0056), R() * 6), col: [...mix3(rgb('#ff5a2c'), rgb('#c81a30'), R()), 1], w: [S.w * 0.6 + R() * 0.35, R(), 0, 0] }; });
  nodes.push(E.mesh(tubes(th, 5), E.material({ name: 'skein', vertexColor: true, color: '#ffffff', sss: 0.8, sssColor: '#b01030', trans: 0.4, rough: 0.35, rim: 0.5, rimColor: '#ffa070', uniforms: { uClump: 0 }, vert: `void deform(inout vec3 p,inout vec3 n,VIn v){float k=smoothstep(aSkW.x+.06,aSkW.x+.46,uClump*1.12);vDat.x=k;p+=.010*sin(uTime*vec3(.7,.9,.8)+aSkW.y*40.+v.uv.x*8.);p-=n*.0034*smoothstep(k-.10,k,v.uv.y);}`, surf: `void surface(inout Surface s,FIn f){if(f.uv.y>f.dat.x)discard;float tip=(1.-smoothstep(0.,.12,f.dat.x-f.uv.y))*step(f.dat.x,.995);float in0=1.-smoothstep(.10,.27,length(f.L-vec3(${DIM.clump})));s.albedo*=(.62+.7*vnoise(f.L*70.))*mix(1.,.42,in0);s.sssCol*=mix(1.,.5,in0);s.albedo=mix(s.albedo,${v3('#ff9a6a')},tip*.5);s.emis+=s.albedo*.06;}` })));

  // a small folded protein: a few lobes and a tail, not a ball
  const pf = new Field(); for (const [c, r] of [[[-0.42, 0.1, 0], 0.6], [[0.42, 0.22, 0.12], 0.55], [[0.05, -0.45, -0.1], 0.5], [[0.62, -0.42, 0.3], 0.3], [[-0.2, 0.55, 0.42], 0.36]]) pf.add(prim.sphere(c, r), { k: 0.22 }); const far = n => { let a = 0, b = 1.6; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; pf.full(n[0] * m, n[1] * m, n[2] * m) < 0 ? a = m : b = m; } return a; }, protein = displace(ico(1, 2), (p, n) => mul(n, far(n)));   // an even ball of points pushed out onto the lobes: round at any size
  // ---- the specks. iPos = home in the nucleus, icol = place in the cytoplasm + order, idat = place in a clump + order
  const specks = Array.from({ length: COUNT.specks }, (_, i) => {
    let h; do { h = add(N.c, mul(R.dir(), 0.52 * Math.cbrt(R()))); } while (dist(h, NL.c) < NL.r + 0.02 || inFront(sub(h, N.c)));
    const lead = norm(sub(DIM.clump, N.c)); let c, n = 0; do { const d = norm(add(mul(lead, R() < 0.55 ? 1.1 : 0.15), add(R.dir(), mul(WIN, 0.35)))); c = add(N.c, mul(d, N.r + R.range(0.09, 0.62))); } while (bodyDist(c) > -0.1 && n++ < 60);
    const S = R() < 0.55 ? SITES[0] : R.pick(SITES), k = add(S.p, mul(R.dir(), S.s * (R() < 0.6 ? R.range(0.1, 0.2) : R.range(0.2, 0.36))));
    return { pos: h, scale: R.range(0.012, 0.019), rot: (v => { const l = Math.hypot(...v); return v.map(x => x / l); })([R.gauss(), R.gauss(), R.gauss(), R.gauss()]), col: [...c, R()], dat: [...k, S.w * 0.5 + R() * 0.5] };
  });
  nodes.push(E.mesh(protein, E.material({
    name: 'tdp43', color: C.tdp, sss: 0.8, sssColor: '#1f6fe0', trans: 0.4, rough: 0.3, rim: 0.8, rimPow: 2, rimColor: '#e6fbff', ao: 0.4, uniforms: { uOut: 0, uClump: 0, uCalm: 0 },
    vert: `
void deform(inout vec3 p,inout vec3 n,VIn v){float o=v.icol.w,b=smoothstep(v.dat.w*.62,v.dat.w*.62+.38,uClump)*step(o,.9)*step(fract(o*17.),.74);float a=uTime*(.5+o)+o*50.;p.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz;n.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*n.xz;p*=mix(1.,.62,b)*(1.-.28*uCalm*(1.-b));vDat=vec4(b,o,smoothstep(o*.76,o*.76+.26,uOut)*step(o,.9),0.);}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){
  vec3 home=v.ipos,cyto=v.icol.xyz,site=v.dat.xyz,c=vec3(${N.c.join(',')});float o=v.icol.w,sd=o*91.+v.dat.w*37.,a=vDat.z,b=vDat.x;
  // the way out passes through the envelope along the direction of its place outside
  vec3 pore=c+normalize(cyto-c)*${(N.r * 1.02).toFixed(3)};float e=a*a*(3.-2.*a);vec3 q=e<.45?mix(home,pore,smoothstep(0.,1.,e/.45)):mix(pore,cyto,1.-pow(abs(1.-(e-.45)/.55),2.));
  float spin=uTime*.05*(1.-a);vec3 r=q-c;r.xz=mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*r.xz;q=mix(q,c+r,1.-a);
  q=mix(q,site,b*b*(3.-2.*b));float j=mix(.022,.034,a)*(1.-.85*b);
  q+=j*vec3(sin(uTime*1.1+sd)+.5*sin(uTime*2.7+sd*1.7),sin(uTime*.9+sd*1.3)+.5*sin(uTime*2.3+sd*2.1),sin(uTime*1.3+sd*.7)+.5*sin(uTime*2.9+sd*1.1));p+=q-home;}`,
    surf: CALM + `void surface(inout Surface s,FIn f){float b=f.dat.x,h=vnoise(f.L*3.+f.dat.y*40.);s.albedo=mix(${v3('#2b9df2')},${v3('#a6ecff')},h);s.albedo=mix(s.albedo,mix(${v3('#e02a18')},${v3('#ff7a42')},h),b);s.sssCol=mix(s.sssCol,${v3('#c01030')},b);s.rimCol=mix(s.rimCol,${v3('#ffb08a')},b);s.emis+=s.albedo*mix(.22,.08,b);calm(s,.9*(1.-b));}`,
  }), { shadow: false, instances: instances(specks) }));

  // ---- the followed group: the same protein, a little larger and clearer. iPos = home, icol = place outside + order, idat = seat in the first knot + seed
  const V3 = p => `vec3(${p.map(v => v.toFixed(4)).join(',')})`, fine = displace(ico(1, 3), (p, n) => mul(n, far(n)));
  const group = E.mesh(fine, E.material({
    name: 'tdp43-group', color: C.tdp, sss: 0.8, sssColor: '#1f6fe0', trans: 0.4, rough: 0.26, spec: 0.7, rim: 0.9, rimPow: 2, rimColor: '#e6fbff', ao: 0.4, uniforms: { uGroup: 0, uAway: 0, uKnot: 0, uClump: 0 },
    vert: `
float seatK(float o){return smoothstep(o*${GROUP.lateKnot},o*${GROUP.lateKnot}+${(1 - GROUP.lateKnot).toFixed(3)},uKnot);}
void deform(inout vec3 p,inout vec3 n,VIn v){float o=v.icol.w,b=seatK(o),sd=v.dat.w,a=uTime*(.35+.3*sd)*(1.-b)+sd*50.;mat2 m=mat2(cos(a),-sin(a),sin(a),cos(a));p.xz=m*p.xz;n.xz=m*n.xz;p*=mix(.5,1.,uGroup)*mix(1.,1.12,b);vDat=vec4(b,o,sd,0.);}
vec3 herm(vec3 a,vec3 b,vec3 ma,vec3 mb,float u){float v=u*u,w=v*u;return a*(2.*w-3.*v+1.)+ma*(w-2.*v+u)+b*(3.*v-2.*w)+mb*(w-v);}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){
  const vec3 G=${V3(GROUP.gate)},T=${V3(GROUP.push)},C=${V3(N.c)};float o=v.icol.w,b=vDat.x,a=clamp(uAway*${(1 + GROUP.late).toFixed(3)}-o*${GROUP.late},0.,1.),sd=v.dat.w*61.+o*17.;
  vec3 home=v.ipos-C,q=a<.5?herm(home,G,vec3(0),T,a*2.):herm(G,v.icol.xyz,T,vec3(0),a*2.-1.),seat=${V3(sub(DIM.clump, N.c))}+v.dat.xyz*mix(.058,.205,smoothstep(0.,.5,uClump));q=mix(q,seat,b);
  // alive, but quiet while it squeezes through the pore and once it is stuck
  float g=(1.-.88*b)*(1.-.75*exp(-pow(abs((a-.5)*7.),2.)));q+=.013*g*vec3(sin(uTime*1.1+sd)+.5*sin(uTime*2.7+sd*1.7),sin(uTime*.9+sd*1.3)+.5*sin(uTime*2.3+sd*2.1),sin(uTime*1.3+sd*.7)+.5*sin(uTime*2.9+sd*1.1));p+=q+C-v.ipos;}`,
    // it touches the others and turns: pale blue, a short violet blush, then the vermilion of the clump
    surf: `void surface(inout Surface s,FIn f){float b=f.dat.x,h=vnoise(f.L*3.+f.dat.y*40.),c=smoothstep(.55,.95,b),m=smoothstep(.40,.68,b)*(1.-smoothstep(.70,.95,b));
  vec3 blue=mix(${v3('#2ea2f8')},${v3('#a4e6ff')},h),red=mix(${v3('#e02a18')},${v3('#ff7a42')},h);s.albedo=mix(mix(blue,red,c),${v3('#c86bff')},m*.75);s.sssCol=mix(s.sssCol,${v3('#c01030')},c);s.rimCol=mix(s.rimCol,${v3('#ffb08a')},c);s.emis+=s.albedo*mix(mix(.18,.26,uGroup),.13,c);}`,
  }), { instances: instances(MEMBERS.map(q => ({ pos: add(N.c, add(GROUP.home, q.h)), scale: GROUP.size * q.k, rot: (v => { const l = Math.hypot(...v); return v.map(x => x / l); })([R.gauss(), R.gauss(), R.gauss(), R.gauss()]), col: [...add(GROUP.meet, q.m), q.o], dat: [...q.s, q.r] }))) });
  nodes.push(group);
  return { nodes, group };
}
