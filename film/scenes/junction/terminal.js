// The nerve side seen from outside: myelinated axon, the thin twigs, the coin-shaped contacts, their ghost, and the Schwann cap.
// Twigs and contacts are not fixed meshes: the vertex shader builds them around a path, so they can breathe, let go, round up and pull back.
import { plane, tube, merge, Builder, computeNormals } from '../../../engine/geo.js';
import { rgb, noise3, curve, clamp, lerp, smooth, mad, add, mul, norm, cross, dot, rng } from '../../../engine/math.js';
import { C } from '../../palette.js';
import { R, CLEFT, CONTACTS, GLSL, GUTTER_GLSL, BRANCHES, NCTRL, REACH, ROOT, contactArray, bend, gutter, rim } from './layout.js';
import { v3, WET_GLSL } from './fibre.js';

const TERM_VERT = `
${GLSL}${GUTTER_GLSL}
vec3 cp(int i){return vec3(uC[i*3],uC[i*3+1],uC[i*3+2]);}   /* the array is padded by one extra point at each end */
vec3 path(float u,out vec3 T){float x=clamp(u,-.05,1.05)*${NCTRL - 1}.;int i=int(clamp(floor(x),0.,${NCTRL - 2}.));float f=x-float(i);vec3 a=cp(i),b=cp(i+1),c=cp(i+2),d=cp(i+3),k1=c-a,k2=2.*a-5.*b+4.*c-d,k3=3.*b-a-3.*c+d;T=normalize(k1+2.*k2*f+3.*k3*f*f);return b+.5*(k1*f+k2*f*f+k3*f*f*f);}
struct Sec{vec3 c,T,S,U;float W,H,B,bulb;};
/* One cross-section of the twig. uBr: length, radius at start, radius at end, share of the length left. uTip: half width, height, half length of the end contact, conform. uB0,uB1: contacts on the way (distance, half length, half width, height). */
Sec section(float s){
  Sec q;float L=uBr.x,tip=L*uBr.w,D=s*tip,u=D/L;q.c=path(u,q.T);vec3 U=normalize(vec3(0,q.c.y+R,q.c.z));q.S=normalize(cross(U,q.T));q.U=cross(q.T,q.S);
  float n=mix(uBr.y,uBr.z,u)*(.93+.14*sin(D*3.1+uSeed)*sin(D*1.3+uSeed*2.)),end=sat((D-(tip-n))/n);n*=sqrt(max(1.-end*end,0.));vec4 r=vec4(n,n,n,0.);
  float x0=abs((D-uB0.x)/uB0.y),x1=abs((D-uB1.x)/uB1.y),k0=pow(max(1.-pow(x0,2.3),0.),.62)*step(.001,uB0.z),k1=pow(max(1.-pow(x1,2.3),0.),.62)*step(.001,uB1.z),t=(D-(tip-uTip.z))/uTip.z,k2=t>-1.?pow(max(1.-pow(abs(t),2.3),0.),t>0.?.5:.62)*step(.001,uTip.x):0.;
  if(uBr.w<.9995){vec2 a=max(vec2(uB0.z,uB1.z),.2)*ramp(1.,.94,uBr.w)+1e-4,e=clamp((D-tip+a)/a,0.,1.);e=sqrt(1.-e*e);k0*=e.x;k1*=e.y;}   /* a branch that ends inside one of its contacts closes with a round cap */
  r.x=smax2(smax2(smax2(r.x,uB0.z*k0,.12*k0+.002),uB1.z*k1,.12*k1+.002),uTip.x*k2,.12*k2+.002);r.y=smax2(smax2(smax2(r.y,uB0.w*k0,.12*k0+.002),uB1.w*k1,.12*k1+.002),uTip.y*k2,.12*k2+.002);r.z=smax2(r.z,mix(.55,.98,uTip.w)*max(max(uB0.w*k0,uB1.w*k1),uTip.y*k2),.08*max(k0,max(k1,k2))+.002);
  float up1=.17*uTip.w*max(k0,max(k1,k2));q.c+=q.U*up1;r.y=max(r.y-up1,.02);r.z+=up1;      /* a seated contact is widest above the rim of its gutter */
  q.W=r.x;q.H=r.y;q.B=r.z;q.bulb=smoothstep(0.,.6,max(k0,max(k1,t>0.?step(.001,uTip.x):k2)));return q;}
vec3 skin(Sec q,float a){
  float ca=cos(a),sa=sin(a);float ex=sa>0.?1.0:.72;ca=mix(ca,sign(ca)*pow(abs(ca),ex),q.bulb);sa=mix(sa,sign(sa)*pow(abs(sa),ex),q.bulb);vec3 o=q.S*ca*q.W+q.U*sa*(sa>0.?q.H:q.B),p=q.c+o;
  /* organic outline: slow lobes that breathe */
  p+=o*(vnoise(p*vec3(.95,1.3,.95)+vec3(uSeed,uT*.06,0.))-.5)*.38*mix(.5,1.,q.bulb)+normalize(o+q.T*1e-3)*(vnoise(p*3.1+uSeed+vec3(0,uT*.1,0))-.5)*.07*min(1.,q.W*2.);
  vec3 v=unroll(p);float g=gutterH(v.xz)+CLEFT;v.y=smax2(v.y,g,mix(.02,.22,sat(uTip.w)));return rollup(v);}
void deform(inout vec3 p,inout vec3 n,VIn v){
  float s=v.uv.x,a=v.uv.y*6.2831853,e=s>.996?-.0035:.0035;Sec q=section(s),q2=section(s+e);p=skin(q,a);vec3 pa=skin(q,a+.045)-p,ps=(skin(q2,a)-p)*sign(e);
  n=cross(pa,ps);float l=length(n);n=l>1e-8&&s<.9985?n/l:q.T;
  vec3 fl=unroll(p);vCol=vec4(q.bulb,uBr0+s*uBr.x*uBr.w,s,(1.-smoothstep(.035,.075,fl.y-gutterH(fl.xz)-CLEFT))*step(sin(a),0.));vL=p;}   /* a: 1 where the skin is the roof of the cleft */
`;
const TERM_UNI = { uC: new Float32Array(NCTRL * 3 + 6), uCt: contactArray([]), uBr: [1, 0.3, 0.2, 1], uBr0: 0, uTip: [0, 0, 1, 1], uB0: [0, 1, 0, 0], uB1: [0, 1, 0, 0], uSeed: 0, uT: 0 };
/** Gold light at path distance D. uPulse: front position, trail length, strength, resting glow of the whole ending. */
export const PULSE_GLSL = `float pulse(float D){float k=(uPulse.x-D);return uPulse.z*(k<0.?exp(-k*k*5.):exp(-k/uPulse.y))+uPulse.w;}`;

const TERM_SURF = () => `
${GLSL}${PULSE_GLSL}${WET_GLSL}
void surface(inout Surface s,FIn f){
  float bulb=f.col.r,D=f.col.g,roof=f.col.a*uGlass;bool back=!gl_FrontFacing;float keep=cutKeep(f.P,uCut);if(keep<=0.||roof>.999)discard;vec3 P=f.L,u=unroll(P);float nv=sat(dot(f.N,f.V)),fr=pow(1.-nv,2.4),ht=mix(.42,smoothstep(-.1,1.15,u.y),bulb);
  float big=fbm(P*1.15+uSeed),fine=vnoise(P*8.),grain=vnoise(P*24.);
  /* deep blue where the contact turns down into its gutter, clear teal on the body, mint where light gathers */
  vec3 c=mix(${v3('nerveDeep')}*vec3(.7,.85,1.),${v3('nerve')},smoothstep(.0,.62,ht+.35*(big-.5)));c=mix(c,${v3('nerveTip')}*vec3(.75,1.,1.),smoothstep(.55,1.05,ht+.5*(big-.5))*.55*bulb);c*=.86+.20*fine;
  float lip=f.z<4.?vnoise(P*95.)*ramp(4.,1.,f.z):0.;c*=1.+.35*(lip-.4)*ramp(4.,1.,f.z);
  float h=.60*big+.22*fine+.07*grain+.05*lip;
  /* the crowd of vesicles gives every contact a lime glow from below */
  float mist=bulb*ramp(.75,.05,u.y)*(1.-fr);s.emis+=${v3('ach')}*mist*(.10+.16*fine)*(1.-.75*uIll);
  c=mix(c,mix(${v3('sick')}*vec3(.45,.60,.95),${v3('nerve')}*.55,.35),uIll*(.55+.35*big));
  /* from afar the crowd inside is painted: a refracted layer of lime vesicles and orange mitochondria under the clear skin. Up close they are real */
  float inner=bulb*smoothstep(5.5,8.5,f.z)*(1.-uGlass);if(inner>.01&&!back){vec3 q=P-f.V*(.22+.25*nv);q.y-=.10;vec3 a=worley(q*8.6);float ves=ramp(.56,.10,a.x)*(1.-smoothstep(.30,.85,q.y+.35*(big-.5))),mv=worley(q*vec3(1.25,2.9,1.7)+uSeed*3.).x,mi=ramp(.36,.20,mv)*(1.-smoothstep(.75,1.05,q.y));vec3 jelly=mix(vec3(.0,.10,.32),vec3(.0,.46,.54),ht);
    vec3 ci=mix(jelly,mix(vec3(.50,.05,.12),vec3(1.,.30,.07),ramp(.32,.06,mv))*(.82+.30*sin(q.x*34.+q.z*21.)),mi*.88);ci=mix(ci,mix(vec3(.08,.42,.06),vec3(.50,.95,.14),a.z)*(.30+.8*ves),ves*.82);ci=mix(ci,vec3(dot(ci,vec3(.33)))*vec3(.62,.80,1.15),uIll*.62);float k=inner*(1.-smoothstep(.45,.9,fr))*.86;c=mix(c,ci,k);s.emis+=(vec3(.36,1.,.08)*ves*(.08+.26*a.z)+vec3(1.,.20,.04)*mi*(1.-ves)*.12)*k*(1.-.8*uIll);}
  s.albedo=c;s.N=bump(s.N,P,h,mix(.05,.035,bulb)*(1.+.8*uIll));s.rough=.30+.15*fine+.2*uIll;
  s.sss=.35;s.sssCol=mix(vec3(.01,.42,.85),vec3(.10,.16,.48),uIll*.7);s.trans=.55*(1.-.4*uIll);s.rim=.75-.40*uIll;s.rimPow=2.5;s.rimCol=mix(${v3('nerveTip')},vec3(.55,.92,1.),.45);
  if(!back)s.emis+=wet(normalize(mix(f.N,s.N,.35)),f.V,90.,.8*(1.-.5*uIll));
  s.emis+=c*uFill*(.7+.5*fine);
  /* contacts are see-through: their vesicles and mitochondria are real objects inside. The far wall of an opened contact is solid, a teal cave behind its contents */
  float gl=mix(1.,mix(mix(.46,.28,uGlass),.96,max(pow(1.-nv,1.7),smoothstep(5.5,8.5,f.z)*(1.-uGlass))),bulb);
  if(back&&uGlass>0.){gl=mix(gl,1.,uGlass);float cave=smoothstep(.15,1.2,u.y);vec3 w=mix(vec3(.0,.16,.40),vec3(.02,.55,.62),cave*.8+.5*(big-.5));s.albedo=mix(s.albedo,w*(.8+.4*fine),uGlass);s.emis+=mix(vec3(.0,.06,.20),vec3(.02,.42,.46),cave)*(.35+.4*fr+.25*fine)*uGlass*(1.-.7*uIll);s.rim*=1.-.6*uGlass;s.trans*=1.-uGlass;}
  gl*=1.-roof;                                                                     /* the roof of the cleft is a mesh of its own (inside.js) */
  float edge=cutEdge(P,.045,uCut)*uGlass;gl=max(gl,edge*(1.-roof));s.emis+=${v3('nerveTip')}*edge*.75;
  s.alpha*=gl*keep;{float e=cutRim(P,uCut);s.emis+=vec3(.30,1.,.85)*e*.9;s.alpha=max(s.alpha,sat(e)*keep*.9);}
  /* the message: a hot front, then a web of gold that lingers. Teal stays visible between the veins */
  float k=uPulse.x-D,front=uPulse.z*exp(-k*k*(k<0.?7.:1.6)),tail=k<0.?0.:uPulse.z*exp(-k/uPulse.y),rest=uPulse.w;if(front+tail+rest>.004){float v=veins(P*mix(3.4,2.9,bulb)+vec3(0.,uT*.5,uSeed));vec3 gold=vec3(1.,.60,.055);float own=sat(front*1.3+tail*(.35+.65*v)+rest*v*v*1.1);
    s.albedo=mix(s.albedo,vec3(.62,.30,.02),own*.92);s.emis*=1.-.85*own;s.rimCol=mix(s.rimCol,vec3(1.,.80,.30),own);s.sssCol=mix(s.sssCol,vec3(1.,.45,.05),own);
    s.emis+=gold*(front*(.50+.7*fr+1.9*v)+tail*(.12+1.7*v+.40*fr)+rest*(.06+.55*v*v*bulb+1.2*ramp(.55,.0,u.y)*bulb))+vec3(1.,.82,.38)*front*front*(.12+v)*.9;}
}`;
const GHOST_SURF = () => `
void surface(inout Surface s,FIn f){float nv=sat(abs(dot(f.N,f.V))),r=pow(1.-nv,2.6),d=vnoise(f.P*5.+vec3(0,uT*.2,0));s.albedo=vec3(0);s.spec=0.;s.sss=0.;s.trans=0.;s.rim=0.;s.emis=${v3('nerveTip')}*r*(.45+.8*d)*uGhost*smoothstep(.4,1.8,f.col.g-uBr0);s.alpha=1.;}`;

export function buildTerminal(E) {
  const nodes = [], uTerm = { ...TERM_UNI, uCut: 0, uGlass: 0, uIll: 0, uFill: 0, uPulse: [-99, 1, 0, 0] };
  const mat = E.material({ name: 'terminal', color: C.nerve, side: 'double', vert: TERM_VERT, surf: TERM_SURF(), uniforms: uTerm });
  const ghostMat = E.material({ name: 'ghost', blend: 'add', color: '#000000', vert: TERM_VERT, surf: GHOST_SURF(), uniforms: { ...TERM_UNI, uGhost: 0 }, backfaces: false });
  /** Rings bunch up around contacts and at the rounded end. */
  const grid = (b, rings, sides) => { const dens = u => { let d = 0.35; for (const q of b.blobs) { const L = 1.5, k = (u * b.len - (q.kind === 'end' ? b.len - L : q.d)) / L; if (Math.abs(k) < 1.15) d += 0.9 + 1.5 * k * k; } return d + 5 * Math.exp(-((1 - u) * b.len / 0.12)); }; const M = 2000, acc = [0]; for (let i = 0; i < M; i++) acc.push(acc[i] + dens((i + 0.5) / M)); const S = []; let j = 0; for (let i = 0; i <= rings; i++) { const t = i / rings * acc[M]; while (j < M - 1 && acc[j + 1] < t) j++; S.push((j + (t - acc[j]) / (acc[j + 1] - acc[j])) / M); }
    const B = new Builder(); for (let i = 0; i <= rings; i++) for (let k = 0; k <= sides; k++) B.v([0, 0, 0], [0, 1, 0], S[i], k / sides); for (let i = 0; i < rings; i++) for (let k = 0; k < sides; k++) { const a = i * (sides + 1) + k; B.quad(a, a + 1, a + sides + 2, a + sides + 1); } return B.done(); };
  const parts = BRANCHES.map((b, i) => {
    const hero = b.name === 'hero', geo = grid(b, hero ? 190 : 60 + 60 * b.blobs.length, hero ? 110 : b.blobs.length ? 56 : 28), base = { uC: b.ctrl, uCt: contactArray(b.ids), uSeed: i * 3.7 + 1, uBr0: b.D0 };
    const mesh = E.mesh(geo, mat, { uniforms: { ...base } }), ghost = b.blobs.length ? E.mesh(geo, ghostMat, { uniforms: { ...base }, order: 6 }) : null; if (ghost) ghost.center = b.curve.at(0.7);
    nodes.push(mesh); if (ghost) nodes.push(ghost); return { b, mesh, ghost, hero };
  });
  /** Shape of branch b when the ending has let go by r (0 seated .. 1 withdrawn). Also used for anchors. */
  const shape = (b, r) => {
    const q = clamp((r - b.go[0]) / (b.go[1] - b.go[0])), loose = smooth(0, 0.5, q), k = lerp(1, b.keep, Math.pow(smooth(0.12, 1, q), 1.15)), out = { q, loose, k, uBr: [b.len, b.r[0] * (1 - 0.35 * loose), b.r[1] * (1 - 0.3 * loose), Math.max(k, 0.004)], uTip: [0, 0, 1, 1], uB0: [0, 1, 0, 0], uB1: [0, 1, 0, 0] }; let pass = 0;
    for (const m of b.blobs) { const c = m.c, H = c.top - 0.28; if (m.kind === 'end') { const gone = b.keep ? 1 : 1 - smooth(0.6, 1, q); out.uTip = [lerp(c.ax * 0.97, 0.5, loose) * gone, lerp(H, 0.46, loose) * gone, lerp(c.aw * 0.98, 0.62, loose), 1 - loose]; } else { const s = smooth(0.0, 0.55, q); out[pass++ ? 'uB1' : 'uB0'] = [m.d, c.aw * lerp(1, 0.5, s), c.ax * 0.97 * lerp(1, 0.14, s), H * lerp(1, 0.25, s)]; } }
    return out;
  };
  const tip = r => { const b = BRANCHES[1], q = shape(b, r); return b.curve.at(Math.max(0, q.k - q.uTip[2] / b.len)); };

  // ---- incoming nerve fibre: pearl myelin sleeves with a bare gap, ending where the twigs begin --
  const len = ROOT.length, u = d => 1 - d / len, sleeveMeshes = [], sleeves = [[1.1, 15.2], [16.6, 34], [35.4, len]], MR = 1.55;
  const myelin = E.material({ name: 'myelin', color: C.myelin, sss: 0.7, sssColor: '#ff8fb0', trans: 0.7, rough: 0.2, spec: 0.8, rim: 0.7, rimPow: 2.4, rimColor: C.myelinSheen, uniforms: { uPulse: [-99, 1, 0, 0], uIll: 0 },
    surf: `${PULSE_GLSL}${WET_GLSL}void surface(inout Surface s,FIn f){float D=-f.col.g,nv=sat(dot(f.N,f.V)),an=f.uv.y*6.2831,n=fbm(f.L*.8),fine=vnoise(f.L*9.),loops=f.col.b;
      /* many turns of membrane: fine spiral ledges, each shifted a little in hue like mother of pearl */
      float turn=an*.159*2.+D*1.9+n*.9,lay=fract(turn),ledge=smoothstep(0.,.16,lay)*(1.-smoothstep(.70,1.,lay)),id=hash11(floor(turn));vec3 film=.5+.5*cos(6.2831*(vec3(.0,.33,.60)+.95*nv+.35*n+.30*id));
      vec3 c=mix(${v3('myelin')},film*vec3(1.05,.95,1.2),.50*(1.-.5*loops));c=mix(c,${v3('myelinSheen')},.40*(1.-nv));c=mix(c,vec3(1.,.70,.62),loops*.35);c*=.62+.36*ledge+.06*fine;
      c=mix(c,vec3(dot(c,vec3(.35,.45,.2)))*vec3(.80,.84,1.10),uIll*.6);s.albedo=c*.86;s.N=bump(s.N,f.P,ledge*.30*(1.-loops)+fine*.04+n*.3,.05);s.emis+=wet(normalize(mix(f.N,s.N,.4)),f.V,120.,1.2);
      float g=pulse(D);if(g>.003){float own=sat(g*1.1);s.albedo=mix(s.albedo,vec3(.80,.42,.05),own*.8);s.sssCol=mix(s.sssCol,vec3(1.,.5,.05),own);s.emis+=vec3(1.,.62,.07)*g*(.30+.95*nv*nv)*(.55+.8*ledge);}}` });
  // the sleeve ends in a stack of loops, each a little narrower than the last: a paranode
  const TAPER = 2.6, LOOPS = 7, prof = e => { const t = clamp(e / TAPER), k = t * LOOPS, i = Math.floor(k), f = k - i, step = (i + smooth(0, 0.55, f)) / LOOPS, puff = 0.045 * Math.sin(Math.PI * clamp(f)) * (1 - smooth(0.8, 1, t)); return 0.60 + (MR - 0.60) * Math.pow(Math.min(1, step), 0.62) + puff; };
  for (const [a, b] of sleeves) { const L = b - a, g = tube(ROOT, (q, v) => { const d = (1 - q) * len; return prof(Math.min(d - a, b - d)) * (1 + 0.04 * noise3(d * 0.45, 4, 1) + 0.02 * noise3(d * 0.9, Math.cos(v * 6.283), Math.sin(v * 6.283))); }, { seg: Math.round(L * 12), sides: 48, u0: Math.max(0, u(b)), u1: u(a), caps: false, col: q => { const d = (1 - q) * len; return [1, d, 1 - smooth(TAPER * 0.6, TAPER * 1.3, Math.min(d - a, b - d)), 1]; } }); const m = E.mesh(g, myelin); sleeveMeshes.push(m); nodes.push(m); }
  const IN = 1.1, OUT = 2.4, trunk = BRANCHES[0], endCurve = curve([...[1, 0.66, 0.33, 0].map(k => ROOT.at(1 - k * OUT / len)), trunk.curve.at(0.5 * IN / trunk.len), trunk.curve.at(IN / trunk.len)]), dOf = q => endCurve.length * (q - 1) + IN;      // dOf: distance from the end of the myelin
  const bareGeo = merge([tube(endCurve, q => 0.64 - 0.24 * smooth(-0.5, IN, dOf(q)), { seg: 60, sides: 32, caps: false, col: q => [0, dOf(q), 0, 1] }), tube(ROOT, 0.64, { seg: 200, sides: 20, u0: 0, u1: 1 - (OUT - 0.4) / len, caps: false, col: q => [0, -(1 - q) * len, 0, 1] })]);
  const bare = E.material({ name: 'bareAxon', color: C.nerve, surf: TERM_SURF(), uniforms: { uCut: 0, uGlass: 0, uIll: 0, uFill: 0.34, uPulse: [-99, 1, 0, 0], uSeed: 2, uT: 0 } }), bareMesh = E.mesh(bareGeo, bare); nodes.push(bareMesh);

  // ---- the terminal Schwann cell: a thin veil draped over twigs and contacts ----------------------
  const nx = 230, nw = 190, cap = plane(1, 1, nx, nw), X0 = -11.5, X1 = 10.8, W0 = -11.5, W1 = 7.2, lines = BRANCHES.map(b => Array.from({ length: 60 }, (_, i) => { const p = b.curve.at(i / 59), a = Math.atan2(p[2], p[1] + R); return [p[0], Math.hypot(p[1] + R, p[2]) - R, a * R, lerp(b.r[0], b.r[1], i / 59)]; }));
  const NUC = [[-1.1, -2.7, 1.5, 0.8, 0.5], [5.7, -3.9, 1.35, 0.75, -0.3]];
  const HT = new Float32Array((nx + 1) * (nw + 1)).fill(-9), CV = new Float32Array(HT.length).fill(-9), dx = (X1 - X0) / nx, dw = (W1 - W0) / nw;
  for (const L of lines) for (const q of L) { if (q[1] > 2.9) continue; const i0 = Math.round((q[0] - X0) / dx), j0 = Math.round((q[2] - W0) / dw), ri = Math.ceil(1.6 / dx), rj = Math.ceil(1.6 / dw); for (let j = Math.max(0, j0 - rj); j <= Math.min(nw, j0 + rj); j++) for (let i = Math.max(0, i0 - ri); i <= Math.min(nx, i0 + ri); i++) { const a = X0 + i * dx - q[0], b = W0 + j * dw - q[2], d2 = a * a + b * b; if (d2 > 2.56) continue; const d = Math.sqrt(d2), k = j * (nx + 1) + i; HT[k] = Math.max(HT[k], q[1] + 0.12 + Math.sqrt(Math.max(0, (q[3] + 0.14) ** 2 - d2 * 0.55)) - d * 0.35); CV[k] = Math.max(CV[k], 0.62 - d * 0.55); } }
  for (let i = 0; i < HT.length; i++) {
    const x = X0 + (i % (nx + 1)) * dx, w = W0 + Math.floor(i / (nx + 1)) * dw; let h = HT[i], cover = CV[i], nuc = 0, web = -1, y = 0, dome = 0;   // dome: 1 over a contact, 0 along the twigs
    CONTACTS.forEach((c, k) => { const e = rim(k, x, w); if (e < 1.22) h = Math.max(h, (c.top + 0.88) * Math.sqrt(1 - Math.pow(e / 1.22, 3.2)) - 0.5); cover = Math.max(cover, 1.5 - e); dome = Math.max(dome, 1 - smooth(1.12, 1.42, e)); });
    if (cover > -0.4) {
      for (const [cx, cw, a, b, t] of NUC) { const ex = x - cx, ew = w - cw, p = (ex * Math.cos(t) + ew * Math.sin(t)) / a, q = (ew * Math.cos(t) - ex * Math.sin(t)) / b, r = p * p + q * q; if (r < 1) nuc = Math.max(nuc, 1 - r); }
      web = cover - 0.12 + 0.33 * noise3(x * 0.75, w * 0.75, 8) + 0.16 * noise3(x * 1.9, w * 1.9, 3); y = Math.max(h, gutter(x, w) + 0.05) + 0.42 * Math.sqrt(nuc) * smooth(0, 0.4, web);
    }
    cap.pos.set([x, y, w], i * 3); cap.col.set([web, nuc, y - gutter(x, w), dome], i * 4);
  }
  // relax the height field a few times so the veil spans the hollows like stretched silk
  { const H = new Float32Array((nx + 1) * (nw + 1)); for (let k = 0; k < H.length; k++) H[k] = cap.pos[k * 3 + 1]; for (let it = 0; it < 7; it++) { const o = H.slice(); for (let j = 1; j < nw; j++) for (let i = 1; i < nx; i++) { const k = j * (nx + 1) + i, m = (o[k - 1] + o[k + 1] + o[k - nx - 1] + o[k + nx + 1]) / 4; H[k] = Math.max(o[k], m) * 0.35 + m * 0.65; } } for (let k = 0; k < H.length; k++) { const x = cap.pos[k * 3], w = cap.pos[k * 3 + 2]; cap.pos.set(bend(x, H[k] + 0.03, w), k * 3); } }
  { const keep = []; for (let k = 0; k < cap.idx.length; k += 3) if (Math.max(cap.col[cap.idx[k] * 4], cap.col[cap.idx[k + 1] * 4], cap.col[cap.idx[k + 2] * 4]) > 0) keep.push(cap.idx[k], cap.idx[k + 1], cap.idx[k + 2]); cap.idx = new Uint32Array(keep); computeNormals(cap, false); }
  const veil = E.material({ name: 'schwannCap', blend: 'alpha', side: 'front', color: C.schwann, sss: 0.7, sssColor: '#ff7a3a', trans: 0.6, rough: 0.42, spec: 0.5, rim: 0.35, rimPow: 2.4, rimColor: '#ffd8b8', uniforms: { uCut: 0, uIll: 0, uSag: 0, uT: 0 },
    vert: `void deform(inout vec3 p,inout vec3 n,VIn v){float b=vnoise(p*vec3(.7)+vec3(0,uT*.12,0))-.5;p+=n*b*.09;p.y-=uSag*(.12+.45*smoothstep(.0,1.3,p.y+dot(p.xz,p.xz)/${(2 * R).toFixed(1)}))*smoothstep(0.,.5,v.col.r)*mix(1.,.30,v.col.a);}`,
    surf: `${GLSL}void surface(inout Surface s,FIn f){float web=f.col.r,nuc=f.col.g,nv=sat(dot(f.N,f.V)),n=fbm(f.P*1.9),n2=vnoise(f.P*8.);float hang=mix(1.,smoothstep(.0,1.,f.col.a),smoothstep(.15,.9,uSag)*.94)*(1.-.92*smoothstep(.15,.7,uSag)*smoothstep(1.35,1.75,unroll(f.P).y));   /* the domes stay standing; along twigs that are gone, and up at the fork, the veil fades */
      float e=smoothstep(.0,.30,web)*smoothstep(.09,.30,f.col.b),lip=ramp(.34,.12,web)*.6;
      vec3 c=mix(s.albedo,vec3(1.,.72,.55),n*.6);float a=.07+.10*smoothstep(.45,.75,n)+.60*pow(1.-nv,2.6)+.22*lip;float m=smoothstep(.02,.3,nuc);float ch=vnoise(f.P*4.)*.6+n2*.4;c=mix(c,mix(${v3('nucleus')},vec3(.8,.55,1.),ch),m*.75);a=max(a,m*.62);
      c=mix(c,vec3(dot(c,vec3(.35,.45,.2)))*vec3(.95,.9,1.1),uIll*.45);s.albedo=c;s.N=bump(s.N,f.P,n*.8,.05);s.alpha=a*e*hang*cutKeep(f.P,uCut)*mix(1.,smoothstep(.0,1.5,CUTZ-f.P.z),smoothstep(.1,.35,uCut));   /* near the cut the veil thins out, so it never hangs in front of the view as a ribbon */
      float ce=cutEdge(f.P,.028,uCut);s.alpha=max(s.alpha,ce*.45*step(f.P.z,CUTZ)*e);s.emis+=${v3('schwann')}*ce*.12;}` });
  const capMesh = E.mesh(cap, veil, { order: 5 }); capMesh.center = [0, 1, -2]; nodes.push(capMesh);

  return {
    nodes, parts, shape, tip, cap: capMesh,
    update(t, p) {
      const pulse = p.pulse;
      for (const { b, mesh, ghost, hero } of parts) {
        const q = shape(b, p.retract); mesh.set({ uBr: q.uBr, uTip: q.uTip, uB0: q.uB0, uB1: q.uB1, uT: t, uCut: p.cut, uGlass: hero ? smooth(0, 0.10, p.cut) : 0, uIll: p.pale, uPulse: pulse }); mesh.visible = q.k > 0.006 && (hero || p.range > 1.45);
        if (ghost) { const g = shape(b, 0), on = p.ghost * smooth(0.02, 0.35, q.q); ghost.visible = on > 0.004 && p.range > 1.45; ghost.set({ uBr: g.uBr, uTip: g.uTip, uB0: g.uB0, uB1: g.uB1, uT: t, uGhost: on }); }
      }
      for (const m of nodes) if (m.mat === myelin || m.mat === bare) m.set({ uPulse: pulse, uIll: p.pale, uT: t, uCut: p.cut });
      for (const m of [bareMesh, capMesh, ...sleeveMeshes]) m.visible = p.range > 1.45;
      capMesh.set({ uCut: p.cut, uIll: p.ill, uSag: p.retract, uT: t });
    },
  };
}
