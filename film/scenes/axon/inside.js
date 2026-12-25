// Inside: microtubules made of tubulin beads, neurofilaments with side arms, smooth ER, and a crowd of small proteins.
import { C } from '../../palette.js';
import { ico, instances, merge, tube, displace } from '../../../engine/geo.js';
import { rng, rgb, mixHex, mad, noise3, quat, TAU } from '../../../engine/math.js';
import { NM, U, GLSL, BEND, grid, range, detail } from './space.js';

// ---- tunables --------------------------------------------------------------------------------
export const R_TUB = 12.6 * NM;                      // outer radius of a microtubule
const TUBULES = 40, FILAMENTS = 46, PROTEINS = 2200, BIG = 420;      // BIG: how many of the proteins get a round, fine shape
const HERO = 0.24, MID = 0.27;                       // half length of the window with real bead relief around uAt + uLook
const NF_PITCH = 0.12, NF_CORE = 18, NF_ARMS = 9;    // in pitches: length of a rope, and of the stretch that shows its side arms
//                              // the side-arm pattern repeats after this length

/** Microtubule list [y0, z0, phase, seed], laid out once. 0 carries the hero kinesin, 1 the hero dynein. */
export const TUBES = (() => {
  const r = rng(12), out = [[-0.060, -0.012, 0.6, 0.31], [0.115, -0.115, 2.2, 0.72], [-0.165, 0.105, 4.0, 0.11], [-0.135, -0.105, 1.1, 0.5], [0.200, 0.02, 5.2, 0.9], [-0.02, -0.165, 3.0, 0.63]];
  for (let k = 0; out.length < TUBULES && k < 9000; k++) {
    const a = r() * TAU, d = Math.sqrt(r()) * 0.292, y = d * Math.cos(a), z = d * Math.sin(a);
    if (z > 0.0 && y > -0.13 && y < 0.17) continue;                                      // the camera rides here
    if (Math.hypot(y + 0.005, z - 0.01) < 0.085 || Math.hypot(y - 0.06, z + 0.06) < 0.06) continue;      // room for the hero cargoes
    if (out.some(o => Math.hypot(o[0] - y, o[1] - z) < 0.05)) continue; out.push([y, z, r() * TAU, r()]);
  }
  return out;
})();

/** Tracks that begin further along (x > param `late`), so the lens has room beside the hero and the tunnel is still full on every side later. */
const LATES = (() => { const r = rng(5), out = []; for (let k = 0; out.length < 16 && k < 4000; k++) { const a = r() * TAU, d = Math.sqrt(r()) * 0.3, y = d * Math.cos(a), z = d * Math.sin(a); if (z < 0.03 || y < -0.16 || y > 0.2 || Math.hypot(y - 0.03, z - 0.08) < 0.105 || [...out, ...TUBES].some(o => Math.hypot(o[0] - y, o[1] - z) < 0.045)) continue; out.push([y, z, r() * TAU, r()]); } return out; })();

// The bead lattice: 13 protofilaments, each shifted by 3/13 monomer, so three helices run round the tube and leave one seam.
const LATTICE = `
/* X in monomers (4 nm), v around 0..1. Returns height 0..1, slope and cell id */
float beads(float X,float v,out vec2 g,out vec2 id){float q=fract(v)*13.,pf=floor(q),fy=q-pf-.5,sx=X-pf*(3./13.),i=floor(sx),fx=sx-i-.5;id=vec2(i,pf);
  vec2 k=vec2(1./.57,1./.55),d=vec2(fx,fy)*k;float h=sqrt(max(1.-dot(d,d),.03));g=-d*k/max(h,.22);return h;}
`;

export function buildInside(E) {
  const nodes = [], r = rng(77);
  // ---- microtubules ----------------------------------------------------------------------------
  const tubMat = E.material({
    name: 'tubule', color: C.tubule, side: 'double', instanceColor: true, sss: 0.7, sssColor: '#4a7dff', trans: 0.4, rough: 0.28, spec: 0.8, rim: 0.45, rimPow: 2.4, rimColor: '#d5f4ff', uniforms: { ...U, uX0: 0, uLod: 0, uWin: 1 },
    vert: BEND + LATTICE + `
const float RT=${(9.9 * NM).toFixed(6)},HB=${(2.7 * NM).toFixed(6)};
void deform(inout vec3 p,inout vec3 n,VIn v){float x=uX0+p.x;vec2 g,id;float h=.62,w=abs(v.icol.a);if(uLod>.5)h=mix(.62,beads(p.x/(4.*NM),v.uv.y,g,id),ramp(w-.004,w-.05,abs(p.x)));    /* relief melts into the plain tube at both ends */
  float r=RT+HB*h;if(uLod<.5&&uWin>.5&&abs(x-uAt-uLook)<v.icol.a-.012)r*=.7;                                  /* the plain tube hides inside the beaded one */
  vec2 c=tubulePath(v.dat,x),d=(tubulePath(v.dat,x+.002)-c)/.002;p=vec3(x,p.yz*r+c);n=normalize(vec3(-dot(n.yz,d),n.yz));}`,
    surf: GLSL + LATTICE + `
uniform vec4 uDummyT;
void surface(inout Surface s,FIn f){
  float wx=f.L.x+uX0,strand=floor(fract(f.uv.y)*13.),rag=hash11(strand*7.3+f.dat.w*50.)*22.*NM,tip=uLate+rag-wx-.5*f.dat.w;bool cut=f.icol.a<0.&&tip>0.;     /* late tracks begin blunt and open, each strand at its own length */
  vec2 g,id;float X=(uLod>.5?f.L.x:wx)/(4.*NM),h=beads(X,f.uv.y,g,id),fw=max(fwidth(X),fwidth(f.uv.y)*13.),k=ramp(.85,.2,fw);
  float a=f.uv.y*6.2832,beta=mod(id.x,2.);vec3 ax=vec3(1,0,0),ea=normalize(cross(ax,f.N));if(dot(ea,vec3(0,-sin(a),cos(a)))<0.)ea=-ea;
  float grain=vnoise(vec3(X*1.9,f.uv.y*13.*2.3,f.dat.w*9.)),g2=vnoise(vec3(X*4.3,f.uv.y*13.*5.1,2.));
  vec3 beadN=bump(normalize(f.N*1.05-(ax*g.x*.62+ea*g.y*.50)*k),f.P,grain+.3*g2,.8*NM*k);if(gl_FrontFacing)s.N=beadN;
  vec3 A=vec3(${rgb('#6fc6ff')}),B=vec3(${rgb('#a6b4ff')});
  s.albedo=mix(mix(A,B,beta),mix(A,B,.5),1.-k)*f.icol.rgb*mix(1.,.72+.55*grain,k);
  /* where the beads get too small to draw: grooves between the strands, then a slow helical band */
  float kp=ramp(1.,.3,fwidth(f.uv.y)*13.)*(1.-k),kb=ramp(.9,.25,fwidth(X)/26.)*(1.-.75*k),gr=.5+.5*cos(6.2832*13.*f.uv.y),bd=.5+.5*sin(6.2832*(X/26.+f.uv.y)+3.*vnoise(vec3(X*.02,f.dat.w*31.,1.)));
  s.albedo*=mix(1.,.45+.75*gr,kp)*mix(vec3(1.),mix(vec3(.50,.46,.86),vec3(1.12,1.10,1.05),bd),kb);if(gl_FrontFacing)s.N=normalize(s.N+ea*sin(6.2832*13.*f.uv.y)*.45*kp);
  if(f.icol.a<0.)s.albedo*=vec3(.50,.55,.86);                                                  /* the late tracks pass close to the lens: keep them quiet */
  s.ao=mix(.72,smoothstep(.0,.75,h),k);s.albedo*=mix(vec3(.30,.26,.62),vec3(1.),s.ao);
  s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.3,.5,.2)))*vec3(.50,.52,.98),uIll*.7);float dz=(1.-smoothstep(-.17,-.03,f.dat.y))*smoothstep(.5,.9,uS.z);s.albedo*=mix(vec3(1.),vec3(.40,.24,.52),dz);s.rim*=1.-.6*dz;                /* the deep falls into shade, so the near ones read */
  s.emis=s.albedo*vec3(.02,.04,.09);if(f.icol.a<0.)s.emis+=vec3(.25,.55,.60)*exp(min(tip,0.)/(14.*NM))*.5;      /* a growing end glows a little: this is where new tubulin joins */if(!gl_FrontFacing){s.albedo*=vec3(.2,.2,.5);s.emis*=.3;}
  float gap=fract(f.dat.w*3.7+(wx+f.dat.w*5.)/5.3)+rag*.4;if(cut||uLod<.5&&gap>.965){s.alpha=0.;s.emis=vec3(0);}                /* tubules are long pieces, not endless rails */
}`.replace('uniform vec4 uDummyT;\n', '') });
  const win = i => (i < 2 ? HERO : i < 9 ? MID : 0);
  const tints = ['#c8e8ff', '#7fa8ff', '#6fe6ff', '#9fb4ff', '#6ff0e0'], inst = (list) => instances(list.map(i => ({ dat: TUBES[i], col: [...rgb(i < 2 ? '#ffffff' : tints[i % 5]), win(i)] })));
  const all = TUBES.map((_, i) => i), n8 = w => Math.round(w / (8 * NM)) * 8 * NM;
  const far = E.mesh(grid(range(-2.4, 2.4, 120), 16), tubMat, { name: 'tubules-far', shadow: false, instances: instances([...all.map(i => ({ dat: TUBES[i], col: [...rgb(i < 2 ? '#ffffff' : tints[i % 5]), win(i)] })), ...LATES.map((d, i) => ({ dat: d, col: [...rgb(tints[i % 5]), -1] }))]) });
  const mid = E.mesh(grid(range(-n8(MID), n8(MID), Math.round(2 * MID / (1.6 * NM))), 39), tubMat, { name: 'tubules-mid', shadow: false, instances: inst(all.filter(i => win(i) === MID)) });
  const near = E.mesh(grid(range(-n8(HERO), n8(HERO), Math.round(2 * HERO / (8 / 7 * NM))), 52), tubMat, { name: 'tubules-hero', shadow: false, instances: inst([0, 1]) });
  nodes.push(far, mid, near);

  // ---- neurofilaments: ropes with bristling side arms --------------------------------------------
  const pieces = [], half = NF_ARMS / 2 * NF_PITCH; for (let q = 0; q < NF_ARMS; q++) {
    const rr = rng(5); for (let i = 0; i < 12; i++) {
      const x = (q - NF_ARMS / 2) * NF_PITCH + (i + 0.6 * rr()) * NF_PITCH / 12, a = i * 2.4 + rr() * 0.7, len = rr.range(20, 38) * NM, d = [0, Math.cos(a), Math.sin(a)], e = [0, -d[2], d[1]], lean = rr.range(-0.45, 0.45), curl = rr.range(-0.5, 0.5);
      const pts = [0, 0.18, 0.42, 0.7, 1].map(k => { const o = 4 * NM + len * k * (1 - 0.12 * k), b = curl * len * k * k, w = lean * len * k * (0.4 + 0.6 * k) + 0.07 * len * Math.sin(k * 9 + i); return [x + w, d[1] * o + e[1] * b, d[2] * o + e[2] * b]; });
      const g = tube(pts, u => (1.35 - 0.85 * u) * NM, { seg: 6, sides: 4, capRings: 1, caps: false }); for (let j = 0; j < g.uv.length; j += 2) g.uv[j] = 2 + g.uv[j]; pieces.push(g);       // rooted in the rope, thin and soft at the tip
    }
  }
  const N = NF_CORE, core = grid(range(-N / 2 * NF_PITCH, N / 2 * NF_PITCH, 150), 7); for (let i = 0; i < core.pos.length; i += 3) { core.pos[i + 1] *= 5 * NM; core.pos[i + 2] *= 5 * NM; }
  const nf = []; for (let i = 0; i < FILAMENTS; i++) { let y, z, k = 0; do { const a = r() * TAU, d = Math.sqrt(r()) * 0.3; y = d * Math.cos(a); z = d * Math.sin(a); } while (k++ < 60 && ((z > 0.0 && y > -0.125 && y < 0.32) || Math.hypot(y + 0.005, z - 0.01) < 0.075 || TUBES.some(o => Math.hypot(o[0] - y, o[1] - z) < 0.026))); nf.push({ dat: [y, z, r() * TAU, r()], col: mixHex(r.pick(['#a24dff', '#c65cf0', '#8a4df0', '#e06ae0', '#ff7ac8', '#7a4fe0']), '#ffffff', 0.04) }); }
  const nfMat = E.material({
    name: 'neurofilament', color: '#ffffff', instanceColor: true, sss: 0.8, sssColor: '#8a4dff', trans: 0.7, rough: 0.4, rim: 0.4, rimPow: 1.8, rimColor: '#e6dcff', uniforms: { ...U, uX0: 0, uArm0: 0, uFine: 1 },
    vert: BEND + `vec2 nf(vec4 m,float x){float k=wallR(x)/R_AX,J=jamAt(x)*uS.x,wd=.30*sin(m.z*3.)*sin(m.z*3.);   /* in a swelling the filaments swirl round the jam like combed hair */
  float d0=length(m.xy)/R_AX,tw=J*(1.25*sin(x*6.5+.6)+.55*sin(d0*5.+x*4.)+.30*sin(m.z*2.));vec2 q=m.xy*k*(1.-.12*J)+.012*vec2(sin(x*7.+m.z),cos(x*6.1+m.z*2.));q*=1.+wd*J*(.13/max(length(q),.08));
  return rot2(tw)*q+.005*vec2(sin(x*19.+m.w*20.+uTime*.7),cos(x*17.+m.w*31.+uTime*.6))+J*.013*vec2(sin(x*13.+d0*7.+m.z*.5+uTime*.3),cos(x*11.+d0*6.+m.w*2.));}
void deform(inout vec3 p,inout vec3 n,VIn v){float x=uX0+p.x;p.yz*=smoothstep(.0,.22,${(N / 2 * NF_PITCH).toFixed(3)}-.02-.5*v.dat.w-abs(p.x));   /* they thin out one by one, no cut ends */
  if(v.uv.x>1.5){float w=(v.uv.x-2.);p.yz*=mix(.3,1.,uFine)*smoothstep(.0,.10,${half.toFixed(3)}-abs(p.x));x=uArm0+p.x;p.yz+=w*w*4.*NM*vec2(sin(uTime*2.1+p.x*900.+v.dat.w*9.),cos(uTime*1.8+p.x*700.));}
  vec2 c=nf(v.dat,x),d=(nf(v.dat,x+.003)-c)/.003;p=vec3(x,p.yz+c);n=normalize(vec3(n.x-dot(n.yz,d),n.yz));}`,
    surf: `void surface(inout Surface s,FIn f){float arm=step(1.5,f.uv.x),tw=.5+.5*sin(f.L.x/${(11 * NM).toFixed(6)}*6.2832+f.uv.y*12.566);
  vec3 ropeN=bump(s.N,f.P,tw,${(1.1 * NM).toFixed(6)});if(arm<.5)s.N=ropeN;s.albedo*=mix(.62+.45*tw,mix(.8,1.35,sat(f.uv.x-2.)),arm);s.emis=s.albedo*mix(.02,.06,arm);s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.4,.4,.2)))*vec3(.85,.55,1.15),uIll*.6);float dz=(1.-smoothstep(-.17,-.03,f.dat.y))*smoothstep(.5,.9,uS.z);s.albedo*=mix(vec3(1.),vec3(.40,.24,.52),dz);s.rim*=1.-.6*dz;}` });
  const nfm = E.mesh(core, nfMat, { name: 'neurofilaments', shadow: false, instances: instances(nf) }), arms = E.mesh(merge(pieces), nfMat, { name: 'side-arms', shadow: false, instances: instances(nf) }); nodes.push(nfm, arms);

  // ---- small proteins that sit on the tracks (tau, MAPs): they give the plain far tubes a coat ------
  const docked = []; [...TUBES, ...LATES].forEach((T, i) => { const late = i >= TUBES.length ? 1 : 0; for (let k = 0; k < (i < 2 ? 0 : 30); k++) docked.push({ pos: [late, 0, 0], scale: NM * r.range(2.4, 4.4), rot: quat.axis(r.dir(), r() * TAU), dat: [r(), T[0], T[1], r()], col: [...mixHex(r.pick(['#ff8fd0', '#8ff0ff', '#c8a8ff', '#7fffd8', '#ffc0a8']), '#3a5fd0', 0.25), T[2]] }); });
  const shape = d => displace(ico(1, d), (p, n) => mad(p, n, 0.42 * noise3(p[0] * 1.7 + 3, p[1] * 1.7, p[2] * 1.7) + 0.16 * noise3(p[0] * 4, p[1] * 4 + 7, p[2] * 4))), lump = shape(1);
  const dockMat = E.material({
    name: 'docked', color: '#ffffff', instanceColor: true, sss: 0.8, sssColor: '#7a7dff', trans: 0.5, rough: 0.35, rim: 0.5, rimPow: 2, rimColor: '#e8f0ff', uniforms: { ...U },
    vert: GLSL + `void deform(inout vec3 p,inout vec3 n,VIn v){p.y*=1.5;}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){p.x-=v.ipos.x;float h=v.dat.w,x=v.dat.x*1.7;x=mod(x-uAt+.6,1.7)-.6+uAt;float a=h*97.3;vec2 c=tubulePath(vec4(v.dat.yz,v.icol.a,0.),x);if(v.ipos.x>.5&&x<uLate+.06)p*=0.;
  p+=vec3(x,c+vec2(cos(a),sin(a))*${(13.6 * NM).toFixed(5)});p.yz+=bendAt(p.x);}`,
    surf: `void surface(inout Surface s,FIn f){float n=vnoise(f.L*3.2);s.N=bump(s.N,f.P,n,${(1.2 * NM).toFixed(6)});s.albedo*=.6+.6*n;s.emis=s.albedo*.08;s.albedo=mix(s.albedo,s.albedo*vec3(.62,.58,.85),uIll*.6);}` });
  nodes.push(E.mesh(lump, dockMat, { name: 'docked', shadow: false, instances: instances(docked) }));

  // ---- small proteins: everything between the tracks is full --------------------------------------
  const cols = ['#3fd3d8', '#5f7dff', '#b77bff', '#ff86c8', '#48c9a4', '#7fb4ff', '#ff9a86'], crowd = [];
  while (crowd.length < PROTEINS) { const a = r() * TAU, d = Math.sqrt(r()) * 0.315, y = d * Math.cos(a), z = d * Math.sin(a); if (TUBES.some(o => Math.hypot(o[0] - y, o[1] - z) < 0.013)) continue; if (z > 0.012 && y > -0.105 && y < 0.09 || z > -0.008 && y > -0.105 && y < -0.02) continue; crowd.push({ scale: NM * (2.2 + 3.6 * Math.pow(r(), 2.2)), rot: quat.axis(r.dir(), r() * TAU), dat: [r(), y, z, r()], col: mixHex(r.pick(cols), '#3a2fb0', 0.18 * r()) }); }
  const crowdMat = E.material({
    name: 'proteins', color: '#ffffff', instanceColor: true, sss: 0.8, sssColor: '#7a7dff', trans: 0.5, rough: 0.35, rim: 0.5, rimPow: 2, rimColor: '#c8e8ff', uniforms: { ...U },
    vert: GLSL + `void deform(inout vec3 p,inout vec3 n,VIn v){mat2 A=rot2(uTime*(.5+v.dat.w)+v.dat.w*40.);p.xy=A*p.xy;n.xy=A*n.xy;}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){float h=v.dat.w,x=v.dat.x*1.7+.012*sin(uTime*.9+h*70.)+.02*uTime*(h-.5);x=mod(x-uAt+.6,1.7)-.6+uAt;float k=wallR(x)/R_AX;p+=vec3(x,v.dat.yz*k+.008*vec2(sin(uTime*.8+h*91.),cos(uTime*1.1+h*57.)));p.yz+=bendAt(p.x);}`,
    surf: `void surface(inout Surface s,FIn f){float n=vnoise(f.L*3.2);s.N=bump(s.N,f.P,n,${(1.2 * NM).toFixed(6)});s.albedo*=.6+.6*n;s.emis=s.albedo*.06;s.albedo=mix(s.albedo,s.albedo*vec3(.62,.58,.85),uIll*.6);}` });
  crowd.sort((a, b) => b.scale - a.scale); nodes.push(E.mesh(shape(2), crowdMat, { name: 'proteins-big', shadow: false, instances: instances(crowd.slice(0, BIG)) }), E.mesh(lump, crowdMat, { name: 'proteins', shadow: false, instances: instances(crowd.slice(BIG)) }));

  // ---- the light at the far end of the tunnel: warm and white in health, an ember in the ill world --------
  const farMat = E.material({
    name: 'far-light', blend: 'add', color: '#000000', rough: 1, spec: 0, rim: 0, uniforms: { ...U },
    vert: BEND + `void deform(inout vec3 p,inout vec3 n,VIn v){p.x+=uAt+1.35;}`,
    surf: GLSL + `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),k=smoothstep(.6,1.,uS.z),an=atan(f.L.y,f.L.z),ray=.45+.9*vnoise(vec3(cos(an)*3.2,sin(an)*3.2,uTime*.12+3.));s.spec=0.;
  s.emis=2.8*k*mix(vec3(1.,.34,.62)*pow(nv,3.)*.34*ray+vec3(1.,.62,.46)*pow(nv,14.)*.8*mix(1.,ray,.5)+vec3(1.,.93,.80)*pow(nv,70.)*2.4,vec3(.90,.10,.26)*pow(nv,4.)*.26*ray+vec3(1.,.27,.05)*pow(nv,30.)*(.85+.20*sin(uTime*1.7)*sin(uTime*.9)),smoothstep(0.,.7,uIll));}` });
  nodes.push(E.mesh(ico(0.30, 4), farMat, { name: 'far-light', shadow: false }));

  return {
    nodes,
    update(t, p) {
      const fine = detail(p), near_ = fine > 0.002, s = (x, q) => Math.round(x / q) * q, w = p.at + (p.look || 0);
      far.set({ uX0: s(p.at, 0.2), uLod: 0, uWin: near_ ? 1 : 0 }); for (const m of [mid, near]) { m.set({ uX0: s(w, 8 * NM), uLod: 1 }); m.visible &&= near_; }
      nfm.set({ uX0: s(p.at, NF_PITCH) + 3 * NF_PITCH }); arms.set({ uFine: fine, uX0: 0, uArm0: s(w, NF_PITCH) + 0.24 }); arms.visible &&= near_;
    },
  };
}
