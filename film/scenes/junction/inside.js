// Inside the nerve ending: acetylcholine vesicles, release sites, the fusing pores, mitochondria and filaments.
import { ico, plane, tube, instances, merge, paint, displace, transform, Builder } from '../../../engine/geo.js';
import { rgb, rng, noise3, curve, quat, mat4, clamp, lerp, smooth, mad, add, sub, mul, norm, cross, dot, len, TAU } from '../../../engine/math.js';
import { C } from '../../palette.js';
import { R, CLEFT, CUT, FOLD, VES, CONTACTS, GLSL, BRANCHES, bend, gutter, heroGutter, rim } from './layout.js';
import { v3, WET_GLSL } from './fibre.js';

/** Height of the hero's lower membrane (flat coordinates). */
export const ceiling = (x, w) => heroGutter(x, w) + CLEFT;
/** Half height of the hero contact above point (x,w), about. */
const roof = (x, w) => { const e = Math.hypot(x / 1.72, w / 1.55); return e >= 1 ? -9 : 0.28 + 0.80 * Math.pow(1 - Math.pow(e, 2.3), 0.55); };

// A vesicle is one opaque ball shaded as clear glass: a bright shell seen edge-on, small proteins on it, and glowing molecules at some depth inside.
export const VES_GLSL = () => `
vec3 vesicle(vec3 P,vec3 N,vec3 V,vec3 L,float seed,out float glow,out float stud){
  float nv=sat(dot(N,V)),shell=ramp(.62,.10,nv);vec3 q=N-V*.9;vec3 a=worley(q*2.3+seed*17.);float dots=ramp(.50,.08,a.x)*step(.25,a.z),haze=vnoise(q*2.4+seed*9.);
  vec3 lime=mix(vec3(.30,1.,.20),vec3(.90,1.,.14),fract(seed*7.3)),deep=mix(mix(vec3(.0,.24,.22),vec3(.06,.26,.04),fract(seed*7.3)),lime*vec3(.45,.62,.45),haze);
  vec3 ks=vec3(1.);stud=0.;if(length(P-uEye)<1.5){ks=worley(normalize(L+1e-4)*3.4+seed*5.);stud=ramp(.30,.20,ks.x)*step(.55,ks.z);}   /* proteins on the shell, close up only */
  glow=(dots*dots*.9+.22*haze*nv)*(1.-shell);
  vec3 c=mix(deep,lime,dots*.75);c=mix(c,mix(${v3('vesicle')},vec3(.70,1.,.84),.35),shell*.60);return mix(c,mix(vec3(.05,.60,.56),vec3(.75,1.,.86),ramp(.22,.05,ks.x)),stud*.85);}
/* things farther behind the opening sink into teal shade */
float deepen(vec3 P){return mix(1.,.34+.66*exp(min(P.z-CUTZ,0.)*1.5),uCut);}
`;
const VES_SURF = () => `
${GLSL}${VES_GLSL()}${WET_GLSL}
void surface(inout Surface s,FIn f){float gl,st,sh=deepen(f.P);s.albedo=vesicle(f.P,f.N,f.V,f.L,f.dat.x,gl,st)*sh;s.emis+=vec3(.50,1.,.12)*(.05+1.25*gl)*sh*(1.-.75*uIll);s.N=bump(s.N,f.P,st*ramp(3.,.8,f.z),.0022);
  s.albedo=mix(s.albedo,${v3('sick')}*.9,uIll*.5);s.rough=.2;s.spec=.6;s.sss=.5;s.sssCol=vec3(.10,.75,.35);s.rim=.7*sh;s.rimPow=2.8;s.rimCol=vec3(.80,1.,.62);s.emis+=wet(f.N,f.V,160.,1.1*sh);
  float ce=cutEdge(f.P,.0055,uCut);s.emis+=mix(${v3('ach')},vec3(1.),.45)*ce*.9;s.alpha*=cutKeep(f.P,uCut);}`;

/** Release sites: short bars above every second fold, each with a double row of docked vesicles. Flat coordinates. */
export function releaseSites() {
  const r = rng(12), docked = [], bars = [];
  for (let k = -5; k <= 5; k++) { const x0 = (k + 0.5) * FOLD * 1.0; if (Math.abs(k) % 2) continue; for (const [a, b] of [[-1.25, -0.72], [-0.5, 0.2], [0.44, 1.0]]) { if (rim(0, x0, a) > 0.66 || rim(0, x0, b) > 0.66) continue; const tilt = r.range(-0.05, 0.05); bars.push({ x: x0, a, b, tilt }); const n = Math.round((b - a) / 0.135); for (let i = 0; i <= n; i++) for (const s of [-1, 1]) { const w = lerp(a, b, i / n) + r.range(-0.015, 0.015), x = x0 + s * 0.075 + tilt * (w - a) + r.range(-0.008, 0.008); docked.push({ x, w, seed: r(), fuse: 0, delay: 0 }); } } }
  // two vesicles sit exactly on the cut plane, so their opening is seen in profile: the omega shape
  for (const [x, delay] of [[0.12, 0.03], [-0.42, 0.24]]) { const d = docked.reduce((a, o) => (Math.hypot(o.x - x, o.w - CUT) < Math.hypot(a.x - x, a.w - CUT) ? o : a)); d.w = CUT - 0.005; d.fuse = 1; d.delay = delay; d.front = 1; for (let i = docked.length - 1; i >= 0; i--) if (docked[i] !== d && Math.hypot(docked[i].x - d.x, docked[i].w - d.w) < 0.12) docked.splice(i, 1); }
  for (let i = docked.length - 1; i >= 0; i--) if (!docked[i].front && Math.abs(docked[i].w - CUT) < VES * 1.1) docked.splice(i, 1);
  // one nerve impulse releases about 20 to 30 vesicles at a human junction: pick 28, spread out, with a few close to the cut
  const order = docked.map((d, i) => [r() - (Math.abs(d.w - 0.05) < 0.16 ? 0.35 : 0) - (Math.abs(d.x) < 0.8 ? 0.15 : 0), i]).sort((a, b) => a[0] - b[0]); let n = 2;
  for (const [, i] of order) { const d = docked[i]; if (n >= 28 || d.fuse || docked.some(o => o.fuse && Math.hypot(o.x - d.x, o.w - d.w) < 0.2)) continue; d.fuse = 1; d.delay = clamp(0.05 + 0.5 * r() + 0.12 * Math.abs(d.x)); n++; }
  return { docked, bars, fusing: docked.filter(d => d.fuse) };
}

/** A bent sausage. M places it; section() draws what the cut-away plane shows of its inside. */
function mitochondrion(seed, L = 1.0, r = 0.21, detail = 1) {
  const q = rng(seed), b1 = q.range(-0.25, 0.25), c = curve([[-L / 2, 0, 0], [-L / 6, b1 * 0.5, q.range(-0.1, 0.1)], [L / 6, b1 * 0.6, q.range(-0.1, 0.1)], [L / 2, 0, 0]]), rad = u => r * (0.92 + 0.1 * noise3(u * 4, seed, 0));
  const shell = tube(c, rad, { seg: Math.round(40 * detail), sides: Math.round(32 * detail), capRings: Math.round(8 * detail) }); paint(shell, () => [1, 0, 0, 1]); return { shell, c, rad, L, r, seed };
}
/** Flat patch in the plane z = CUT. Colour: depth below the skin, distance along the axis, distance across it, half width. */
function section(m, pos, rot) {
  const inv = [-rot[0], -rot[1], -rot[2], rot[3]], W = m.L / 2 + m.r, H = m.r * 1.9, nx = Math.ceil(2 * W / 0.011), ny = Math.ceil(2 * H / 0.011), g = plane(1, 1, nx, ny), S = Array.from({ length: 61 }, (_, i) => m.c.at(i / 60)); let hit = false;
  for (let k = 0; k < g.pos.length / 3; k++) {
    const x = pos[0] + g.pos[k * 3] * 2 * W, y = pos[1] - g.pos[k * 3 + 2] * 2 * H, p = quat.rot(inv, sub([x, y, CUT - 0.003], pos)); let best = 0, bd = 9; for (let i = 0; i <= 60; i++) { const d = len(sub(p, S[i])); if (d < bd) { bd = d; best = i; } }
    const u = best / 60, o = sub(p, S[best]), d = m.rad(u) - bd; if (d > 0) hit = true; g.pos.set([x, y, CUT - 0.003], k * 3); g.nrm.set([0, 0, 1], k * 3); g.col.set([d, clamp(p[0] / m.L + 0.5) * m.L, o[1], m.rad(u)], k * 4);
  } return hit ? g : null;
}
const MITO_SURF = () => `
${GLSL}${WET_GLSL}
void surface(inout Surface s,FIn f){float n=vnoise(f.P*16.),n2=vnoise(f.P*46.),nv=sat(dot(f.N,f.V)),rib=.5+.5*sin(f.P.x*92.+f.P.y*40.+n*5.),sh=mix(1.,.45+.55*exp(min(f.P.z-CUTZ,0.)*1.3),uCut);
  vec3 c=mix(${v3('mitoDeep')}*.75,${v3('mito')},.35+.45*rib*nv+.3*n);c=mix(c,vec3(1.,.72,.30),smoothstep(.62,.82,n2)*.45);s.emis+=vec3(1.,.26,.06)*(.10+.05*sin(uT*1.4+f.P.x*7.))*sh*(1.-uIll);s.albedo=mix(c,vec3(.42,.34,.40),uIll*.6)*sh;s.N=bump(s.N,f.P,rib*.35+n2*.4+n*.5,.007);
  s.sss=.6;s.sssCol=vec3(1.,.15,.12);s.trans=.3;s.rough=.3;s.rim=.55*sh;s.rimCol=vec3(1.,.72,.45);s.emis+=wet(f.N,f.V,90.,.8*sh);s.alpha*=cutKeep(f.P,uCut);}`;
const MITO_CUT = () => `
${GLSL}
float band(float d,float w){return ramp(w+fwidth(d),w*.3,abs(d));}
void surface(inout Surface s,FIn f){float d=f.col.r,a=f.col.g,v=f.col.b,w=f.col.a,n=vnoise(f.P*60.),wob=.010*sin(v*31.+a*20.)+.005*sin(v*70.);
  /* inner membrane folded into flat shelves (cristae) that reach in from alternate sides */
  float q=(a+wob)/.056,i=floor(q),x=(fract(q)-.5)*.056,sd=hash11(i+3.)>.5?1.:-1.,reach=w*mix(-.72,.15,hash11(i*1.7)),t=v*sd;float dc=length(vec2(x,max(reach-t,0.)))-.0095;float shelf=band(dc,.0036)*step(.020,d),hollow=ramp(.001,-.003,dc)*step(.020,d);
  vec3 c=mix(${v3('mitoDeep')}*.8,${v3('mito')}*.85,.35+.5*n);c=mix(c,vec3(1.,.80,.35),smoothstep(.72,.82,vnoise(f.P*34.))*.5);c=mix(c,vec3(.32,.02,.16),hollow*.85);float mem=max(max(band(d-.005,.0045),band(d-.019,.0040)),shelf);float gap=smoothstep(.006,.009,d)*ramp(.018,.014,d);c=mix(c,vec3(.36,.03,.16),gap*.7);
  c=mix(c,vec3(1.,.74,.36),mem);s.albedo=mix(c,vec3(.42,.34,.40),uIll*.6);s.N=bump(vec3(0,0,1),f.P,mem*.8+n*.2-hollow*.5,.008);s.emis+=(vec3(1.,.42,.10)*mem*.20+vec3(.8,.12,.04)*.06)*(1.-uIll);s.rough=.35;s.sss=.5;s.sssCol=vec3(1.,.15,.12);s.alpha=step(0.,d)*step(.02,uCut)*(1.-cutKeep(vec3(f.P.xy,CUTZ+.02),uCut));}`;

/** The nerve-side wall of the gap: two leaflets of membrane with real holes where vesicles open, and the bilayer seen edge-on at the cut. */
const BILAYER = 0.034;
function roofGeo(sites) {
  const lift = (x, w) => ceiling(x, w) + 0.06 * smooth(0.84, 0.97, rim(0, x, w));                // the wall curls up into the contact's side
  const X = 1.9, xs = [], ws = [], g = 0.0265; for (let x = -X; x <= X + 1e-6; x += g) xs.push(x); for (let w = CUT; w >= -1.75; w -= g) ws.unshift(w); for (let w = CUT + g; w <= 1.75; w += g) ws.push(w);
  const fus = sites.docked.filter(q => q.fuse), nearest = (x, w) => fus.reduce((a, q) => (Math.hypot(q.x - x, q.w - w) < Math.hypot(a.x - x, a.w - w) ? q : a)), info = (x, w, b) => [x - b.x, w - b.w, b.delay, Math.min(1, sites.docked.reduce((a, q) => a + Math.exp(-((q.x - x) ** 2 + (q.w - w) ** 2) / 0.0022), 0))];
  const B = new Builder(), N = xs.length, near = ws.map(w => xs.map(x => nearest(x, w))), id = [new Map(), new Map()], nrm = (x, w) => { const k = 0.02; return norm([-(lift(x + k, w) - lift(x - k, w)) / (2 * k), 1, -(lift(x, w + k) - lift(x, w - k)) / (2 * k)]); };
  const vert = (s, i, j, site) => { const key = (j * N + i) * 64 + fus.indexOf(site); let k = id[s].get(key); if (k === undefined) { const x = xs[i], w = ws[j], n = nrm(x, w), a = w / R, m = [n[0], n[1] * Math.cos(a) - n[2] * Math.sin(a), n[2] * Math.cos(a) + n[1] * Math.sin(a)]; k = B.v(bend(x, lift(x, w) + s * BILAYER, w), s ? m : mul(m, -1), rim(0, x, w), s, info(x, w, site)); id[s].set(key, k); } return k; };
  // each quad belongs to one release site, so the offsets never blend from one pore to the next
  for (const s of [0, 1]) for (let j = 0; j < ws.length - 1; j++) for (let i = 0; i < N - 1; i++) { if (rim(0, xs[i], ws[j]) > 1.0) continue; const q = near[j][i], a = vert(s, i, j, q), b = vert(s, i + 1, j, q), c = vert(s, i, j + 1, q), d = vert(s, i + 1, j + 1, q); s ? B.quad(a, c, d, b) : B.quad(a, b, d, c); }
  for (let x = -X; x < X; x += 0.012) { const y = x + 0.012; if (Math.max(rim(0, x, CUT), rim(0, y, CUT)) > 0.965) continue; const q = nearest(x, CUT), c = (x, s) => B.v(bend(x, lift(x, CUT) + s * BILAYER, CUT + 0.001), [0, 0, 1], x, 2 + s, info(x, CUT, q)); B.quad(c(x, 0), c(y, 0), c(y, 1), c(x, 1)); }
  return B.done();
}
const ROOF_SURF = () => `
${GLSL}${WET_GLSL}
void surface(inout Surface s,FIn f){float side=f.uv.y,open=sat((uRel*1.85-f.col.b)/.8),r=length(f.col.rg),hole=${VES.toFixed(3)}*(.94*smoothstep(.06,.55,open)+.05)*(1.-smoothstep(.5,1.,open)*.0)*step(.02,open)*(1.-smoothstep(.93,1.,open));
  float pore=smoothstep(.0,.15,open)*(1.-smoothstep(.80,1.,open)),near=ramp(2.6,.9,f.z);
  vec3 u=unroll(f.P);float n=vnoise(f.P*7.),n2=fbm(f.P*3.);vec4 hx=hexCell(u.xz*120.+vnoise(f.P*20.)*1.5);float bead=ramp(.54,.08,length(hx.xy)),hb=hash12(hx.zw);near*=ramp(.42,.14,length(fwidth(u.xz))*120.)*(.30+.70*smoothstep(.30,.62,n2));
  vec4 k=hexCell(u.xz*34.+vnoise(f.P*30.)*.5);float lit=f.col.a,on=step(.35,hash12(k.zw+3.))*smoothstep(.04,.35,lit)*step(hole+.014,r),kn=ramp(.36,.16,length(k.xy))*on;vec3 beadN=bump(s.N,f.P,bead*near*.5+n*.8,.006),knob=bump(beadN,f.P,kn*1.2,.008);   /* before the if: they need their neighbours */
  if(side<1.5){vec3 c=mix(vec3(.004,.05,.20),vec3(.0,.30,.46),smoothstep(.25,.75,n2));c=mix(c,vec3(.02,.62,.58),smoothstep(.45,.85,n)*.45);c=mix(c,vec3(.10,.10,.52),ramp(.55,.25,n2)*.5);c*=mix(1.,.55+(.45+.5*fract(hb*13.))*bead,near*.85);c=mix(c,vec3(.62,.45,1.),step(.955,hb)*bead*near*.9);c=mix(c,vec3(.95,1.,.75),step(.985,hash11(hb*91.))*bead*near*.7);
    s.albedo=c;s.N=beadN;{float ca=vnoise(vec3(u.xz*9.+uT*.10,uT*.35)),cb=vnoise(vec3(u.xz*9.-uT*.12+5.,uT*.3)),net=pow(sat(1.-abs(ca-cb)*5.),4.);   /* slow ripples of light, as under water */
      s.emis+=(vec3(.0,.10,.16)*.35+vec3(.05,.55,.60)*net*.10)*(side<.5?1.:.3)+vec3(.30,.95,.10)*lit*lit*(.16+.05*sin(uT*1.7+f.P.x*9.))*(side<.5?1.:.3)*(1.-uIll);}
    s.emis+=vec3(.55,1.,.15)*pore*(1.6*exp(-pow(max(r-hole,0.)/.016,2.))+.40*exp(-r*r/.012));s.alpha=ramp(.985,.955,f.uv.x);s.emis+=wet(f.N,f.V,60.,.12);s.spec=.05;s.rough=.6;s.sssCol=vec3(.02,.35,.85);s.rim=.10;s.rimCol=vec3(.2,.9,1.);
    if(side<.5&&lit>.02){s.albedo=mix(s.albedo,mix(vec3(.10,.12,.75),vec3(.45,.75,1.),ramp(.34,.05,length(k.xy))),kn);s.emis+=vec3(.10,.30,1.)*kn*.10;s.N=knob;}
  }else{float v=side-2.,x=f.uv.x/.0092,id=floor(x),q=(fract(x)-.5)*.0092,y=v*${BILAYER.toFixed(3)},h1=length(vec2(q,y-.0050))/.0047,h2=length(vec2(q,y-${(BILAYER - 0.005).toFixed(4)}))/.0047,head=max(ramp(1.,.75,h1),ramp(1.,.75,h2)),dome=sqrt(max(1.-min(h1,h2)*min(h1,h2),0.));
    const float B2=${(BILAYER / 2).toFixed(4)};float ex=r-hole-B2,ey=y-B2,turn=step(.0005,hole)*step(ex,0.),er=length(vec2(ex,ey)),an=atan(ey,-ex)*(B2-.005)/.0092,h3=length(vec2((fract(an+.5)-.5)*.0092,er-(B2-.005)))/.0047;   /* the lip of an open pore */
    if(turn>.5){head=ramp(1.,.75,h3);dome=sqrt(max(1.-h3*h3,0.));if(er>B2)hole=r+1.;}
    float tail=(1.-turn)*ramp(.0011,.0004,abs(abs(q+.0008*sin(y*420.+id*2.+uT*1.5))-.0021))*step(.009,y)*step(y,${(BILAYER - 0.009).toFixed(4)})*step(.0012,abs(y-${(BILAYER / 2).toFixed(4)}));float close1=ramp(3.4,1.3,f.z);
    vec3 c=mix(vec3(.01,.12,.34),vec3(.10,.62,.86),tail*.85),hc=mix(${v3('nerve')},vec3(.62,1.,.88),.35+.5*dome);c=mix(c,hc,head);vec3 far=mix(vec3(.02,.25,.5),vec3(.42,1.,.86),smoothstep(.3,.5,abs(v-.5)));c=mix(far,c,close1);s.albedo=c;s.emis+=c*(.22+.25*head);s.N=normalize(vec3(0,0,1)+vec3(q/.0047,0.,0.)*head*.7);s.alpha=step(.02,uCut)*(1.-cutKeep(vec3(f.P.xy,CUTZ+.02),uCut));}
  s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.33)))*vec3(.8,.85,1.1),uIll*.5);s.alpha*=step(hole,r)*cutKeep(vec3(f.P.xy,side>1.5?CUTZ-.01:f.P.z),uCut)*uOn;}`;

export function buildInside(E, sites) {
  const nodes = [], hero = E.group(), r = rng(5), uni = { uCut: 0, uIll: 0, uT: 0 };
  const heroNodes = [], put = m => { nodes.push(m); heroNodes.push(m); return m; };

  // ---- mitochondria in the upper half; one is sliced open by the cut-away ------------------------
  const mitos = [[[-0.72, 0.42, CUT - 0.05], 0.95, 0.2, [0, 0.35, 0.12], 3], [[0.68, 0.52, -0.02], 1.05, 0.21, [0, -0.5, -0.08], 7], [[-0.1, 0.60, -0.55], 1.0, 0.2, [0, 0.25, 0.05], 11], [[-0.95, 0.25, -0.75], 0.7, 0.17, [0, 1.0, 0], 15], [[0.95, 0.22, -0.85], 0.7, 0.17, [0, -0.9, 0.1], 19], [[0.1, 0.45, 0.85], 0.9, 0.19, [0, 0.2, 0], 23]];
  const shells = [], faces = []; for (const [p, L, rad, e, seed] of mitos) { const m = mitochondrion(seed, L, rad), q = quat.euler(...e), g = section(m, p, q); shells.push(transform(m.shell, mat4.trs(p, q, 1))); if (g) faces.push(g); }
  put(E.mesh(merge(shells), E.material({ name: 'mito', color: C.mito, side: 'double', surf: MITO_SURF(), uniforms: uni }), { parent: hero }));
  put(E.mesh(merge(faces), E.material({ name: 'mitoCut', color: C.mito, side: 'double', surf: MITO_CUT(), uniforms: uni }), { parent: hero, shadow: false }));
  const roofMesh = put(E.mesh(roofGeo(sites), E.material({ name: 'roof', color: C.nerve, side: 'double', sss: 0.5, rough: 0.35, surf: ROOF_SURF(), uniforms: { ...uni, uRel: 0, uOn: 0 } }), { parent: hero, shadow: false }));

  // ---- the reserve of vesicles, crowded towards the lower membrane --------------------------------
  const pool = [], busy = mitos.map(([p, L, rad, e]) => { const d = mul(quat.rot(quat.euler(...e), [1, 0, 0]), L / 2 - rad * 0.4); return { a: sub(p, d), b: add(p, d), r: rad }; });
  const segDist = (p, s) => { const ab = sub(s.b, s.a), t = clamp(dot(sub(p, s.a), ab) / dot(ab, ab)); return len(sub(p, mad(s.a, ab, t))) - s.r; }, cell = new Map(), key = (a, b, c) => a + '_' + b + '_' + c, G = VES * 2.1;
  const free = (p, rad) => { const [i, j, k] = p.map(v => Math.floor(v / G)); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const q of cell.get(key(i + a, j + b, k + c)) || []) if (len(sub(p, q)) < rad * 1.95) return false; return true; }, mark = p => { const k = key(...p.map(v => Math.floor(v / G))); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(p); };
  for (const d of sites.docked) mark(bend(d.x, ceiling(d.x, d.w) + VES, d.w));
  for (let n = 0; n < 14000 && pool.length < 760; n++) {
    const x = r.range(-1.7, 1.7), w = r.range(-1.5, 1.5), ed = rim(0, x, w), lo = ceiling(x, w) + VES * 1.3 + 0.40 * smooth(0.55, 0.9, ed), hi = roof(x, w) - 0.1; if (hi < lo || ed > 0.86) continue; const near = sites.bars.reduce((m, b) => Math.min(m, Math.abs(x - b.x) + Math.max(0, b.a - w, w - b.b)), 9), h = lo + Math.pow(r(), 1.9 + 0.8 * (near < 0.25)) * (hi - lo); if (near > 0.5 && r() < 0.35) continue;
    const p = bend(x, h, w), rad = VES * r.range(0.88, 1.08); if (busy.some(b => segDist(p, b) < rad * 1.1) || !free(p, rad)) continue; mark(p); pool.push({ pos: p, scale: rad, rot: quat.axis(r.dir(), r() * 6), dat: [r(), r(), r(), h - lo] });
  }
  const vesMat = E.material({ name: 'vesicle', color: C.vesicle, surf: VES_SURF(), uniforms: { ...uni, uDrift: 1 },
    vert: `const float CUTZ=${CUT.toFixed(3)};void deformWorld(inout vec3 P,inout vec3 n,VIn v){if(abs(v.ipos.z-CUTZ)<.064)P=mix(P,v.ipos,smoothstep(0.,.35,uCut));   /* vesicles the cut would slice step aside */
  float s=v.dat.x*50.,a=.012+.03*sat(v.dat.w);P+=a*uDrift*vec3(sin(uT*.7+s),sin(uT*.53+s*1.7),sin(uT*.61+s*2.3));}` });
  const facets = q => len(sub(q.pos, [0, -0.15, 0.7])) < 0.95 ? 3 : q.pos[2] > -0.45 ? 2 : 1, vesMeshes = [3, 2, 1].map(d => [d, pool.filter(q => facets(q) === d)]).map(([d, list]) => put(E.mesh(ico(1, d), vesMat, { instances: instances(list), parent: hero, shadow: false })));   // round where the lens comes close, fewer facets farther back

  // ---- docked and fusing vesicles: one shape that opens from a ball into an omega and flattens away -
  const g = new Builder(), NA = 30, NQ = 30; for (let i = 0; i <= NQ; i++) for (let k = 0; k <= NA; k++) g.v([0, 0, 0], [0, 1, 0], k / NA, i / NQ); for (let i = 0; i < NQ; i++) for (let k = 0; k < NA; k++) { const a = i * (NA + 1) + k; g.quad(a, a + NA + 1, a + NA + 2, a + 1); }
  const omegaMat = E.material({ name: 'omega', color: C.vesicle, side: 'double', uniforms: { ...uni, uRel: 0 },
    vert: `
float fuseAt(vec4 d){return d.z<.5?0.:sat((uRel*1.85-d.y)/.8);}
/* profile of the vesicle: q 0 = rim of the skirt in the membrane, 1 = top of the ball. f = 0 docked .. 1 merged */
vec2 omega(float q,float f){float a=.94*smoothstep(.06,.55,f)+.015,flat1=smoothstep(.5,1.,f),th=asin(min(a,.999)),yc=cos(th);if(q<.34){float k=q/.34,e=1.-k;return vec2(mix(a+.05,1.5,pow(e,1.5)),.02+.05*exp(-e*9.)*(1.-flat1));}
  float k=(q-.34)/.66,t=mix(th,3.14159,k);return vec2(sin(t)*(1.+.25*flat1),(yc-cos(t))*(1.-flat1)+.02+.04*(1.-k)*(1.-flat1));}
void deform(inout vec3 p,inout vec3 n,VIn v){float f=fuseAt(v.dat),q=v.uv.y,a=v.uv.x*6.2831853;vec2 o=omega(q,f),d=omega(min(q+.012,1.),f)-omega(max(q-.012,0.),f);float c=cos(a),s=sin(a);p=vec3(o.x*c,o.y,o.x*s);vec2 m=normalize(vec2(-d.y,d.x)+1e-6);n=normalize(vec3(-m.x*c,-m.y,-m.x*s));if(q>.985)n=vec3(0,1,0);vCol=vec4(f,q,0.,1.);}`,
    surf: `${GLSL}${VES_GLSL()}${WET_GLSL}
void surface(inout Surface s,FIn f){float fu=f.col.r,q=f.col.g,gl,st,sh=deepen(f.P);bool inside=!gl_FrontFacing;float pore=vnoise(f.L*8.+f.dat.x*40.),skirt=ramp(.36,.30,q),full=1.-smoothstep(.25,.85,fu),nv=sat(dot(f.N,f.V));
  vec3 body=vesicle(f.P,f.N,f.V,f.L,f.dat.x,gl,st);body=mix(mix(${v3('nerve')},${v3('nerveTip')},.5+.4*pore),body,full);if(inside)body=mix(${v3('nerveTip')}*.7,mix(vec3(.10,.50,.10),vec3(.50,.95,.20),nv),full);vec3 mem=mix(vec3(.0,.24,.42),vec3(.05,.60,.42),smoothstep(.10,.33,q));
  s.albedo=mix(body,mem,skirt)*sh;s.emis+=vec3(.50,1.,.12)*((inside?(.10+.28*nv)*full+.10*(1.-smoothstep(.8,1.,fu)):.05+1.25*gl*full))*(1.-skirt)*sh*(1.-.75*uIll);
  s.emis+=(vec3(.0,.10,.14)+vec3(.20,.75,.10)*smoothstep(.12,.34,q)*.35*smoothstep(.05,.3,fu)*(1.-smoothstep(.85,1.,fu)))*skirt*(1.-.8*uIll);
  float lip=exp(-pow(abs((q-.34)/.035),2.))*smoothstep(.05,.3,fu)*(1.-smoothstep(.85,1.,fu));s.emis+=mix(${v3('ach')},vec3(1.),.35)*lip*1.4;
  s.N=bump(s.N,f.P,st*(1.-skirt)*ramp(3.,.8,f.z),.0022);s.rough=.22;s.sss=.5;s.sssCol=mix(vec3(.10,.75,.35),vec3(.05,.6,.8),skirt);s.rim=.7*sh*(1.-skirt);s.spec=mix(.5,.0,skirt);s.rough=mix(.22,.7,skirt);s.rimPow=2.8;s.rimCol=vec3(.80,1.,.66);if(!inside)s.emis+=wet(f.N,f.V,160.,1.1*sh*(1.-skirt));   /* the flat skirt must not mirror the lamps */
  float ce=cutEdge(f.P,.0055,uCut);s.emis+=mix(${v3('ach')},vec3(1.),.45)*ce*.9;
  s.alpha*=cutKeep(f.P,uCut)*mix(1.,smoothstep(0.,.55,q/.34),skirt)*mix(1.,.0,skirt*(1.-smoothstep(.02,.2,fu)))*(1.-smoothstep(.93,1.,fu));}` });
  const omegaMesh = put(E.mesh(g.done(), omegaMat, { parent: hero, instances: instances(sites.docked.map(d => ({ pos: bend(d.x, ceiling(d.x, d.w) - 0.004, d.w), scale: VES, rot: quat.axis([1, 0, 0], d.w / R), dat: [d.seed, d.delay, d.fuse, 0] }))) }));

  // ---- release-site bars and filaments --------------------------------------------------------------
  const pegs = []; for (const b of sites.bars) for (let w = b.a - 0.04; w <= b.b + 0.04; w += 0.042) for (const s of [-1, 1]) { const x = b.x + s * 0.02 + b.tilt * (w - b.a), h = ceiling(x, w); pegs.push({ pos: bend(x + r.range(-0.004, 0.004), h + BILAYER + 0.013, w), scale: r.range(0.015, 0.021), rot: quat.axis(r.dir(), r() * 6), dat: [r(), 0, 0, 0] }); }
  const pegMat = E.material({ name: 'releaseSite', color: C.nerveTip, sss: 0.6, sssColor: C.nerve, rough: 0.35, rim: 0.5, rimColor: '#dffff4', uniforms: uni, surf: `${GLSL}void surface(inout Surface s,FIn f){float n=vnoise(f.L*3.+f.dat.x*20.);s.albedo*=.6+.6*n;s.emis+=s.albedo*.12;s.alpha*=cutKeep(f.P,uCut);}` });
  put(E.mesh(displace(ico(1, 2), (p, n) => mad(p, n, 0.18 * noise3(p[0] * 2.4, p[1] * 2.4, p[2] * 2.4))), pegMat, { parent: hero, shadow: false, instances: instances(pegs) }));
  const strands = [], ids = [...pool.keys()].filter(i => pool[i].dat[3] < 0.55); for (let i = 0; i < 230; i++) { const a = pool[ids[Math.floor(r() * ids.length)]].pos; let best = null, bd = 9; for (let k = 0; k < 12; k++) { const b = pool[ids[Math.floor(r() * ids.length)]].pos, d = len(sub(a, b)); if (d > VES * 2.2 && d < 0.34 && d < bd) { bd = d; best = b; } } if (!best) continue; const m = mad(mul(add(a, best), 0.5), r.dir(), bd * 0.14); strands.push(paint(tube([a, m, best], 0.0052, { seg: 7, sides: 5, caps: false }), () => [0.45, 1.0, 0.9, 1])); }
  for (let i = 0; i < 7; i++) { const x = r.range(-0.12, 0.12), h = r.range(-0.1, 0.1); strands.push(paint(tube([bend(x + 0.1, 0.5 + h, -1.85), bend(x, 0.34 + h, -1.3), bend(x * 3 + r.range(-0.3, 0.3), 0.36 + h, -0.4), bend(x * 5 + r.range(-0.7, 0.7), 0.3 + h, 0.5), bend(x * 6 + r.range(-0.9, 0.9), 0.2 + h, 1.05)], 0.017, { seg: 70, sides: 9 }), () => [0.4, 0.75, 1.0, 1])); }
  const threadMat = E.material({ name: 'filament', color: '#ffffff', vertexColor: true, sss: 0.5, sssColor: C.tubule, rough: 0.4, rim: 0.5, rimColor: '#e8ffff', uniforms: uni, surf: `${GLSL}void surface(inout Surface s,FIn f){s.albedo*=.75+.35*sin(f.P.z*60.)*sin(f.P.x*40.);s.alpha*=cutKeep(f.P,uCut);}` }); put(E.mesh(merge(strands), threadMat, { parent: hero }));

  // ---- a simpler filling for the other contacts, seen through their skin ------------------------------
  const fill = [], fr = rng(77); for (let i = 0; i < 150; i++) { const x = fr.range(-1, 1), w = fr.range(-1, 1); const e2 = x * x + w * w; if (e2 > 0.74) continue; const top = 0.72 * Math.sqrt(1 - e2); fill.push(paint(transform(ico(0.062, 1), mat4.trs([x, -0.3 + 0.3 * e2 + Math.pow(fr(), 1.8) * top, w])), () => [0.62, 1.0, 0.3, 1])); }
  for (const [p, a] of [[[-0.35, 0.22, 0.1], 0.5], [[0.35, 0.28, -0.2], -0.6], [[0.05, 0.1, 0.5], 0.1]]) fill.push(paint(transform(mitochondrion(31, 0.72, 0.13, 0.6).shell, mat4.trs(p, quat.euler(0, a, 0.1))), () => [1.0, 0.3, 0.08, 1]));
  const fillMat = E.material({ name: 'contents', color: '#ffffff', vertexColor: true, sss: 0.6, sssColor: '#9dff6a', rough: 0.35, rim: 0.5, rimColor: '#e8ffd0', emissive: [0.02, 0.05, 0.02], uniforms: { uIll: 0, uCut: 0 }, surf: `${GLSL}void surface(inout Surface s,FIn f){s.alpha*=cutKeep(f.P,uCut);float mi=step(f.col.g,.5);s.albedo*=mix(1.,.65+.45*sin(f.L.x*60.+f.L.z*20.),mi);s.sssCol=mix(s.sssCol,vec3(1.,.2,.1),mi);s.emis+=f.col.rgb*.10*(1.-uIll);s.albedo=mix(s.albedo,${v3('sick')},uIll*.4);}` });
  const others = CONTACTS.map((c, i) => i).filter(i => i), I = { count: others.length, pos: new Float32Array(32), rot: new Float32Array(32), scl: new Float32Array(24) }, fillMesh = E.mesh(merge(fill), fillMat, { instances: instances(others.map(() => ({}))) }); nodes.push(fillMesh);

  const home = BRANCHES[1].curve.at(1 - 1.6 / BRANCHES[1].len);
  return {
    nodes, hero, omega: omegaMesh, sites,
    /** term: the terminal builder, so the contents travel with their contact. */
    update(t, p, term) {
      const full = p.retract < 0.02, z = smooth(0, 0.25, p.retract); hero.pos = [0, 0, 0]; hero.scale = 1;
      const b = BRANCHES[1], q = term.shape(b, p.retract), c = b.curve.at(clamp(q.k - q.uTip[2] / b.len)), k = lerp(1, 0.34, q.loose); hero.scale = k; hero.pos = sub(c, mul(home, k));
      for (const m of heroNodes) { m.set({ uCut: p.cut, uIll: p.pale, uT: t }); m.visible = p.range < 11 || p.cut > 0.001; }   /* from farther away the skin paints its own contents */
      omegaMesh.set({ uRel: p.release }); roofMesh.set({ uRel: p.release, uOn: smooth(0, 0.35, p.cut) }); roofMesh.visible = p.cut > 0.005 && z < 0.9; omegaMesh.visible = z < 0.9 && (p.range < 11 || p.cut > 0.001); omegaMesh.fade = 1 - z; 
      others.forEach((id, n) => {
        const br = BRANCHES.find(x => x.blobs.some(o => o.i === id)), blob = br.blobs.find(o => o.i === id), s = term.shape(br, p.retract), ct = CONTACTS[id]; let d = blob.d, sx = ct.ax * 0.86, sy = 0.9, sz = ct.aw * 0.86;
        if (blob.kind === 'end') { d = br.len * s.k - s.uTip[2]; sx = s.uTip[0] * 0.84; sy = lerp(0.88, 0.42, s.loose) * (s.uTip[0] > 0.02 ? 1 : 0); sz = s.uTip[2] * 0.84; } else { const pr = br.blobs.filter(o => o.kind !== 'end').indexOf(blob), B = pr ? s.uB1 : s.uB0; sx = B[2] * 0.84; sy = B[3] * 1.05; sz = B[1] * 0.8; if (d > br.len * s.k) sx = sy = sz = 0; }
        const f = br.curve.frame(clamp(d / br.len)), a = Math.atan2(f.p[2], f.p[1] + R), yaw = Math.atan2(f.t[0], f.t[2]), rot = quat.mul(quat.axis([1, 0, 0], a), quat.axis([0, 1, 0], yaw)); I.pos.set([f.p[0], f.p[1], f.p[2], 1], n * 4); I.rot.set(rot, n * 4); I.scl.set([sx, sy, sz].map(v => Math.max(v, 1e-3)), n * 3);
      });
      fillMesh.visible = p.range < 14 && p.range > 1.45; fillMesh.stream(I); fillMesh.set({ uIll: p.pale, uCut: p.cut });
    },
  };
}
