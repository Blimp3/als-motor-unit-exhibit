// Outside: the teal axon in its pearl sleeves, the bare nodes with their channels, and the endoneurium around it
// (neighbouring axons, collagen, a capillary with red cells, drifting motes).
import { C } from '../../palette.js';
import { sphere, ico, lathe, merge, transform, instances, tube } from '../../../engine/geo.js';
import { rng, rgb, mix3, mixHex, mat4, quat, TAU, lerp, noise3, mul } from '../../../engine/math.js';
import { L, GAP, R_AX, R_NODE, R_OUT, U, GLSL, BEND, grid, range } from './space.js';

// ---- tunables --------------------------------------------------------------------------------
const K0 = -3, K1 = 4;                    // nodes that exist on our own axon (node 0 is the hero)
const NEIGHBOURS = 64, FIBRES = 150, RED_CELLS = 46, MOTES = 520, CHANNELS = 230;
const HALF = (L - GAP) / 2;               // half length of a sleeve
const HI = 1.3 * L;                       // sleeves this near to the action get the fine grid
const VIEW = 24;                          // length of the repeating window of neighbours around uAt
const TINTS = ['#4f7dff', '#35cfe6', '#8f6bff', '#4fb0ff', '#c65fe0', '#35c4f0', '#7468ff', '#ff86a8'];           // sleeve tints of the neighbours
const NEAR_TINTS = ['#8f7bff', '#3fb8f0', '#e07fc8', '#46d2ee', '#7f8fff', '#3f8cff', '#b06cf0', '#38c0e8'];                                // and of the five closest: cool, so ours stays the warm one
const CORES = ['#a26bff', '#ff6fa8', '#4f8dff', '#ff8a5c', '#7f7bff', '#e86bd8'];                       // their axon colours at the nodes

// ---- shared GLSL -----------------------------------------------------------------------------
const HOLE = `
/* a window in the wall (param open): d < 1 is inside the hole. */
float hole(float x,float a,float n,float o){if(o<=.001)return 9.;float da=abs(atan(sin(a-1.35),cos(a-1.35)));
  return length(vec2((x-uAt)/(.02+.55*o),da/(.05+1.7*o)))+.28*(n-.5);}
/* walls melt right in front of the lens, so the camera can pass through them */
float lens(float z){return uS.z<=0.?1.:smoothstep(.02,.02+.20*sat(uS.z*4.)*(1.-.75*smoothstep(.7,1.,uS.z)),z);}
vec3 film(float nv,float t){float k=6.2832*(nv*1.15+t),a=.5+.5*cos(k),b=.5+.5*cos(k*1.7+2.);return mix(mix(vec3(1.,.78,.64),vec3(.76,.62,1.14),a),vec3(.60,.98,1.10),b*b*.6);}   /* thin-film sheen: peach, lavender, a breath of aqua. Never green */
`;
// Radius of a sleeve at x (−HALF..HALF), angle a. The wraps end one after another, so the end of a sleeve is a spiral of rounded terraces.
const NUC = [0.42, 1.9, 1.0];                // nucleus of a baked neighbour sleeve: x, angle, size
const TZ = 0.70, NLAM = 9;                   // length of the terraced end, and how many wraps show there
const PF0 = 5.5, PF1 = 8.7;                  // between these wraps the grid lets go of the spiral
const SLEEVE = `
const float HL=${HALF.toFixed(4)},TZ=${TZ.toFixed(3)},NLAM=${NLAM.toFixed(1)};
vec3 nuc(float sd){return sd<0.?vec3(${NUC.map(v => v.toFixed(2))}):vec3((hash11(sd*7.1)-.5)*1.5,hash11(sd*3.7)*6.2832,.9+.3*hash11(sd*9.3));} /* x, angle, size */
float ragged(float a,float sg){return .16*sin(a*2.+sg*1.3)+.09*sin(a*5.+sg*2.);}
float warp(float t){return pow(t,.66)+.022*sin(t*17.);}                                  /* crowded at the node, wider further out, never regular */
float wrapPhase(float x,float a){float sg=x>0.?1.:-1.;return NLAM*warp(sat((HL-abs(x))/TZ))+sg*a/6.2832+ragged(a,sg);}
float sleeveR(float x,float a,vec3 c,float even){
  float t=sat((HL-abs(x))/TZ),sg=x>0.?1.:-1.,ph=wrapPhase(x,a),f=fract(ph);
  float st=floor(ph)+smoothstep(0.,.30,f)+mix(.30,.15,smoothstep(.0,.35,t))*sin(3.14159*sat(f/.7))-sg*a/6.2832-ragged(a,sg);     /* each wrap ends in a round loop; the last ones sit right on the axon */
  float T=mix(sat(st/NLAM),warp(t),max(smoothstep(.62,1.,t),even));
  float r=mix(R_NODE+.011,R_OUT,sin(sat(T)*1.5708));
  vec2 q=vec2((x-c.x)/(.27*c.z),atan(sin(a-c.y),cos(a-c.y))/.5);r+=.075*c.z*exp(-pow(dot(q,q),1.6)*.9);
  return r;}
float swells(float x,float a,float sd,float t){return (.05*(vnoise(vec3(x*.9+sd*17.,cos(a)*1.1,sin(a)*1.1))-.5)+.016*(vnoise(vec3(x*3.4+sd,cos(a)*2.6,sin(a)*2.6))-.5))*t;}
`;
const SLEEVE_VERT = HOLE + SLEEVE + `
out float vX;                                   /* x along the sleeve after the grid has been laid along the spiral */
float unwarp(float w){float t=pow(max(w,0.),1.5152);for(int i=0;i<3;i++)t-=(warp(max(t,0.))-max(w,0.))/(.66*pow(max(t,1e-3),-.34)+.374*cos(t*17.));return sat(t);}
/* radius of the whole wrap: it rides on the wall, is pushed out and stretched thin by a swelling, and stays where it is when the axon shrinks */
float outer(float x,float a,float sd,vec3 c,float x0,float back){float X=x0+x-back,h0=wall0(x0+x);return max(wallR(X)+.003,h0)+(sleeveR(x,a,c,sat(jamAt(X)*uS.x*2.6)*.85)-h0+swells(x,a,sd,sat((HL-abs(x))/TZ)))*(1.-.30*jamAt(X)*uS.x);}
void sleeve(inout vec3 p,inout vec3 n,vec2 uv,vec4 col,float inner,float sd,float x0){
  float x=p.x,a=uv.y*6.2832,e=.002,sg=x>0.?1.:-1.;vec3 c=nuc(sd);
  if(col.g>.5)x=sg*(HL-TZ*unwarp((col.r-(sg*a/6.2832+ragged(a,sg))*(1.-smoothstep(${PF0.toFixed(1)},${PF1.toFixed(1)},col.r)))/NLAM));   /* rings follow the wraps, so every edge is clean */
  float back=sg*.27*uS.x*jamAt(x0+sg*LN*.5)*smoothstep(HL-1.1,HL,abs(x));vX=x;vec3 er=vec3(0,cos(a),sin(a)),ea=vec3(0,-sin(a),cos(a));                 /* a swelling node pushes the sleeve ends apart */
  if(inner>.5){float r=max(wallR(x0+x-back),wall0(x0+x))+mix(.005,.018,smoothstep(0.,.3,HL-abs(x)));p=vec3(x-back,r*er.yz);n=-er;return;}
  float r=outer(x,a,sd,c,x0,back),rx=(outer(x+e,a,sd,c,x0,back)-outer(x-e,a,sd,c,x0,back))/(2.*e),ra=(sleeveR(x,a+.02,c,0.)-sleeveR(x,a-.02,c,0.))/.04;
  p=vec3(x-back,r*er.yz);n=normalize(er-vec3(1,0,0)*clamp(rx,-3.,3.)-ea*ra/r);}
`;
const { sin, cos, abs, min, pow, exp, hypot, floor, PI } = Math, st3 = t => t * t * (3 - 2 * t), cl = v => Math.max(0, min(1, v));
const warp = t => pow(t, 0.66) + 0.022 * sin(t * 17), ragged = (a, s) => 0.16 * sin(a * 2 + s * 1.3) + 0.09 * sin(a * 5 + s * 2);
const unwarp = w => { let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; warp(m) < w ? lo = m : hi = m; } return lo; };
/** Grid of a sleeve. rise = where inside one wrap the rings sit (0..1), mid = rings of the plain middle. col.r = wrap number of a ring, col.g = 1 in the terraced ends. */
function sleeveGrid(rise, sides, mid) {
  const ph = []; for (let w = -2; w < PF1; w++) for (const f of rise) if (w + f > -1.3 && w + f < PF1) ph.push(w + f); ph.push(PF1); const x1 = HALF - TZ * unwarp(PF1 / NLAM), end = ph.map(p => HALF - TZ * unwarp(p / NLAM));
  const xs = [...end.map(x => -x), ...range(-x1, x1, mid).slice(1, -1), ...end.slice().reverse()], tag = [...ph, ...Array(mid - 1).fill(null), ...ph.slice().reverse()], g = grid(xs, sides), w = sides + 1;
  tag.forEach((p, i) => { for (let j = 0; j < w; j++) { g.col[(i * w + j) * 4] = p ?? 0; g.col[(i * w + j) * 4 + 1] = p === null ? 0 : 1; if (i === 0) g.pos[j * 3] = -HALF; } }); return g;
}
/** The same sleeve worked out once on the CPU, for the crowd of neighbours. steps = 1 with terraces, 0 smooth (too far away to see them). */
function bakeSleeve(g, steps = 1) {
  const h = 0.002;
  const R = (x, a) => { const t = cl((HALF - abs(x)) / TZ), sg = x > 0 ? 1 : -1, tw = warp(t), ph = NLAM * tw + sg * a / TAU + ragged(a, sg), f = ph - floor(ph), sv = floor(ph) + st3(cl(f / 0.3)) + 0.2 * sin(PI * cl(f / 0.7)) - sg * a / TAU - ragged(a, sg), k = steps * (1 - st3(cl((t - 0.62) / 0.38))), T = lerp(tw, cl(sv / NLAM), k), da = Math.atan2(sin(a - NUC[1]), cos(a - NUC[1])) / 0.5, q = (x - NUC[0]) / 0.27; return lerp(R_NODE + 0.011, R_OUT, sin(cl(T) * PI / 2)) + 0.075 * exp(-pow(q * q + da * da, 1.6) * 0.9) + (0.05 * noise3(x * 0.9 + 3, cos(a) * 1.1, sin(a) * 1.1) + 0.02 * noise3(x * 3.1, cos(a) * 2.4, sin(a) * 2.4)) * t; };
  for (let i = 0; i < g.pos.length / 3; i++) { let x = g.pos[i * 3]; const a = g.uv[i * 2 + 1] * TAU, sg = x > 0 ? 1 : -1, p = g.col[i * 4]; if (steps && g.col[i * 4 + 1] > 0.5) x = sg * (HALF - TZ * unwarp((p - (sg * a / TAU + ragged(a, sg)) * (1 - st3(cl((p - PF0) / (PF1 - PF0))))) / NLAM));
    const r = R(x, a), rx = Math.max(-3, min(3, (R(x + h, a) - R(x - h, a)) / (2 * h))), ra = (R(x, a + 0.03) - R(x, a - 0.03)) / 0.06 / r, c = cos(a), s = sin(a), n = [-rx, c + s * ra, s - c * ra], l = hypot(...n); g.pos.set([x, r * c, r * s], i * 3); g.nrm.set(n.map(v => v / l), i * 3); }
  return g;
}
// Pearl shading shared by our own sleeves and the neighbours. x along the sleeve, a angle, sd seed, tint, glow = gold light under the wrap.
// RICH = 1 adds what only a close look can show: the net of Schwann cytoplasm, the slanted clefts and the grain of the nucleus.
const PEARL = () => `
const vec3 GOLD=vec3(${rgb(C.signal).map(v => v.toFixed(4))}),HOT=vec3(${rgb(C.signalHot).map(v => v.toFixed(4))}),PEACH=vec3(${rgb(C.schwann).map(v => v.toFixed(4))}),SHEEN=vec3(${rgb(C.myelinSheen).map(v => v.toFixed(4))}),CORAL=vec3(${rgb('#ff5f6e').map(v => v.toFixed(4))});
void pearl(inout Surface s,FIn f,float x,float a,vec3 c,float sd,vec3 tint,float glow){
  float t=sat((HL-abs(x))/TZ),end=1.-smoothstep(.62,1.,t),ca=cos(a),sa=sin(a);vec3 q=vec3(x,ca*.5,sa*.5);
  float n1=.7*vnoise(mat3(1.0,-1.1,.7,1.5,1.9,-1.2,-.6,1.4,2.2)*q+sd*9.)+.3*vnoise(q*vec3(4.1,6.3,6.3)+sd*5.),n2=vnoise(mat3(1.1,1.7,-.9,-1.3,2.3,1.9,.8,-1.7,2.6)*q+sd*3.+n1*1.6),net=0.,cleft=0.,fine=.5;
#if RICH
  {vec3 w=worley(vec3(x*1.7,ca*1.5,sa*1.5)+.55*vec3(n1,n2,n1)+sd*7.);net=(1.-smoothstep(.02,.15,w.y-w.x))*(1.-end)*(.35+.65*n2);
   for(int i=0;i<4;i++){float xi=-1.32+.86*float(i)+.24*hash11(sd+float(i)*3.1),d=x-xi-.075*sin(a+float(i)*2.4);cleft=max(cleft,(1.-smoothstep(.004,.022,abs(abs(d)-.030)))*(.45+.55*vnoise(vec3(ca*3.,sa*3.,float(i)*5.))));}
   fine=.6*vnoise(mat3(17.,9.,-13.,-21.,24.,11.,8.,27.,25.)*q)+.4*vnoise(mat3(41.,-23.,30.,-37.,52.,19.,26.,33.,-49.)*q);}
#else
  net=(1.-smoothstep(.006,.045,abs(n2-.46)))*(1.-end)*.55;fine=vnoise(q*31.+sd);                      /* cheap: veins along the level lines of the noise */
#endif
  vec2 d=vec2((x-c.x)/(.27*c.z),atan(sin(a-c.y),cos(a-c.y))/.5);d*=vec2(.80,1.45);float nq=dot(d,d),nu=1.-smoothstep(.40,1.10,nq),pad=1.-smoothstep(.5,3.8,nq+1.6*(n2-.5)),nr=smoothstep(.30,.75,nq)*nu;cleft*=1.-pad;   /* the nucleus, and the pad of cell around it */
  float loops=0.;
#if RICH
  loops=(1.-smoothstep(.05,.20,t))*(.5+.5*sin(sqrt(t+.0006)*330.+a*1.));                     /* paranodal loops: fine coils where the wraps touch the axon */
#endif
  float ph=wrapPhase(x,a),fr=fract(ph),fw=fwidth(ph);fw=fw>.5?0.:fw;float vis=end*(1.-smoothstep(.25,.6,fw)),lip=(1.-smoothstep(.10,.34+fw,fr))*smoothstep(-.02,.06,fr),under_=smoothstep(.62,1.,fr)*(1.-lip);
  s.N=bump(f.N,f.P,.7*n1+.08*net-.12*cleft+.10*fine*mix(.45,1.,nu)+.25*pad+.07*loops,.045);
  float nv=sat(dot(s.N,f.V));vec3 fi=film(nv,n1*.55+.35*n2+sd);
  vec3 lav=tint*vec3(.70,.66,1.10),blush=tint*vec3(1.,.76,.80),deep=tint*vec3(.62,.36,.62);
  s.albedo=mix(tint,lav,.85*smoothstep(.34,.70,n1))*mix(1.,.79,float(RICH));s.albedo=mix(s.albedo,blush,.65*smoothstep(.45,.78,n2));
  s.albedo=mix(s.albedo,mix(PEACH,tint,.35),.26*net+.55*pad);
  s.albedo=mix(s.albedo,tint*vec3(.60,.92,.98),.55*cleft);
  s.albedo=mix(s.albedo,mix(mix(tint*1.5,PEACH*.75,.38),mix(PEACH,CORAL,.10+.45*nr+.5*(fine-.5)),float(RICH)),nu*mix(.65,.80,float(RICH)));
#if RICH
  s.albedo=mix(s.albedo,vec3(.85,.22,.40),nu*.5*(1.-smoothstep(.06,.26,length(d-vec2(.2,.12)))));
#endif
  s.albedo=mix(s.albedo,mix(mix(tint,deep,.85*under_),mix(tint*vec3(1.05,.86,.80),vec3(1.),.15),lip*.7),vis);
  s.albedo=mix(s.albedo,mix(tint*vec3(.50,.40,.80),tint*vec3(1.05,.80,.86),loops),.55*(1.-smoothstep(.05,.20,t))*float(RICH));
  s.albedo*=mix(vec3(1.),fi*1.10,.62);
  vec3 H=normalize(uKeyDir+f.V);float nh=sat(dot(s.N,H));s.emis+=fi*tint*uKeyCol*(pow(nh,10.)*mix(.10,.05,float(RICH))+pow(nh,mix(38.,80.,float(RICH)))*mix(.34,.26,float(RICH)))*(1.-.6*nu);                /* lustre: a wide, coloured highlight, as on a real pearl */
  s.rimCol=mix(SHEEN,fi*vec3(1.,.8,1.15),.6)*mix(tint,vec3(1.),float(RICH));s.rim=mix(.62,.45,float(RICH))*(1.-.5*nu);s.rimPow=mix(2.4,3.,float(RICH));
  s.rough=mix(.30,.24,float(RICH))+.14*n2;s.spec=mix(.75,.75,float(RICH));s.sss=.85;s.sssCol=mix(vec3(1.,.52,.66),vec3(.50,.42,1.),.25+.6*n1);s.trans=.45;s.ao=1.-.35*under_*vis;
  if(glow>.001){float core=.08+.92*pow(nv,2.2);s.emis+=mix(vec3(1.,.36,.08),mix(GOLD,HOT,sat(glow*.35)*.6),core)*glow*core*(.5+.9*n1)*(1.+.5*cleft-.3*net)*mix(1.,.30+.9*lip+.35*fr,vis);s.albedo=mix(s.albedo,GOLD*vec3(.42,.34,.2),sat(glow*.9));}
}
`;

export function buildOutside(E) {
  const nodes = [], r = rng(41);
  // ---- our own axon ----------------------------------------------------------------------------
  // Drawn as solid tissue, and once more as clear glass (sorted, so it stays free of grain) for the moments when we look through it.
  const xs = [...range(-15, -4.4, 80), ...range(-4.4, -0.9, 56).slice(1), ...range(-0.9, 0.9, 110).slice(1), ...range(0.9, 5, 66).slice(1), ...range(5, 21, 84).slice(1)], axGeo = grid(xs, 64);
  const AX_VERT = BEND + `void deform(inout vec3 p,inout vec3 n,VIn v){float x=p.x,r=wallR(x),d=(wallR(x+.004)-wallR(x-.004))/.008;p.yz*=r;n=normalize(vec3(-d,n.yz));}`;
  const AX_HEAD = GLSL + HOLE + `
const vec3 GOLD=vec3(${rgb(C.signal)}),HOT=vec3(${rgb(C.signalHot)}),SICK=vec3(${rgb('#7d6fc0')}),DEEP=vec3(${rgb(C.nerveDeep)}),TIP=vec3(${rgb(C.nerveTip)}),LILAC=vec3(${rgb('#b9a2ff')});
float clear_(float x){return max(uS.w,uMelt*exp(-pow(abs((x-uAt)/.62),2.)));}          /* how much the wall has turned to glass here */
`;
  const axolemma = E.material({
    name: 'axolemma', color: C.nerve, side: 'double', sss: 0.8, sssColor: '#0b8fe0', trans: 0.5, rough: 0.3, spec: 0.8, rim: 0.6, rimPow: 2.2, rimColor: C.nerveTip, uniforms: { ...U }, vert: AX_VERT,
    surf: AX_HEAD + `
void surface(inout Surface s,FIn f){
  float x=f.L.x,a=f.uv.y*6.2832,k=floor(x/LN+.5),dn=abs(x-k*LN),r=wallR(x);vec3 q=vec3(x,f.L.yz*r);bool in_=!gl_FrontFacing;
  float n=fbm(q*vec3(5.,9.,9.)),node=exp(-pow(dn/.19,4.)),nv=sat(dot(f.N,f.V)),fl=flare(k)*uGain;
  float ho=hole(x,a,n,uOpen);if(ho<1.)s.alpha=0.;vec3 w=worley(q*(in_?46.:52.));
  vec3 teal=mix(uColor,TIP,.22*node+.20*n);teal=mix(teal,DEEP,.55*(1.-n)*(1.-.5*node));teal=mix(teal,SICK*mix(.75,1.2,n),uS.y*.9);
  s.albedo=teal;s.sssCol=mix(uSssCol,vec3(.30,.16,.62),uS.y*.9);s.rimCol=mix(uRimCol,vec3(.62,.50,1.),uS.y*.9);
  /* the inner face: ribs of the membrane skeleton every 190 nm, a woven net between them, and light that comes through from outside */
    float rib=x/.114,rf=abs(fract(rib)-.5)*2.,ri=smoothstep(.66,1.,rf+.22*(vnoise(vec3(a*34.,floor(rib+.5)*7.,1.))-.5)),net=1.-smoothstep(.03,.22,w.y-w.x),stud=1.-smoothstep(.12,.34,w.x),peb=1.-w.x,seam=1.-smoothstep(.02,.18,w.y-w.x);
    vec3 inN=bump(f.N,f.P,ri+.35*net+.7*stud*step(.6,w.z)+n*.8,.005),outN=bump(f.N,f.P,.7*n+.26*peb-.10*seam,.020);
  if(in_){
    float lamp=pow(vnoise(vec3(x*2.1+3.,cos(a)*1.3,sin(a)*1.3)),2.);
    s.N=inN;
    s.albedo=mix(teal*mix(.16,.50,n),LILAC*.75,.55*ri+.18*net);s.albedo=mix(s.albedo,mix(vec3(.15,.55,1.),vec3(1.,.40,.72),w.z),stud*step(.6,w.z)*.8);
    s.emis=mix(vec3(.00,.10,.20),vec3(.02,.42,.46),lamp)*mix(1.,.30,uS.y)*(.35+.65*n)*(1.-.6*ri)*uWall*mix(vec3(1.),vec3(.95,.30,.62),uIll)+LILAC*ri*.02;s.albedo=mix(s.albedo,s.albedo*vec3(.80,.50,.95),uIll*.8);s.rim=.15*(1.-uS.w);s.rough=.42+.3*uS.w;s.spec=.8*(1.-.95*uS.w);s.trans=0.;
    s.emis+=mix(vec3(1.,.42,.10),GOLD,.5+.5*n)*fl*1.6*exp(-dn*dn*9.)*(.4+.6*(1.-ri));
  }else{
    s.N=outN;s.rim=.45+.35*node;s.albedo*=mix(.62,1.12,peb*.6+.4*n);
    s.albedo=mix(s.albedo,vec3(.42,.13,.02),sat(fl*14.)*node);s.emis=teal*(.03+.10*node)*(1.-.7*uS.y)*(1.-sat(fl*14.)*node);
    s.emis+=mix(mix(vec3(1.,.30,.05),GOLD,nv*sat(fl*1.6)),HOT,.9*sat(fl)*pow(nv,4.))*fl*node*(.5+6.*pow(nv,2.))*(.5+1.1*peb*n);
    s.alpha*=1.-smoothstep(.0,.35,clear_(x));
  }
  if(uPass<.5)s.alpha*=lens(f.z);
  s.emis+=mix(TIP,vec3(1.),.3)*exp(-max(ho-1.,0.)*16.)*1.6*step(1.,ho)*step(ho,8.);
  if(uPass>.5)s.alpha*=1.-smoothstep(.2,.7,max(uS.z,uS.w));
}` });
  nodes.push(E.mesh(axGeo, axolemma, { name: 'axolemma' }));
  const axGlass = E.material({
    name: 'axolemma-glass', blend: 'alpha', side: 'front', color: C.nerve, sss: 0.8, sssColor: '#0b8fe0', trans: 0.3, rough: 0.5, spec: 0.16, rim: 0.5, rimPow: 2.4, rimColor: C.nerveTip, uniforms: { ...U }, vert: AX_VERT,
    surf: AX_HEAD + `
void surface(inout Surface s,FIn f){
  float x=f.L.x,a=f.uv.y*6.2832,g=smoothstep(.0,.35,clear_(x)),r=wallR(x),k=floor(x/LN+.5),fl=flare(k)*uGain*exp(-pow(abs((x-k*LN)/.3),2.));if(g<.01||hole(x,a,.5,uOpen)<1.)discard;
  vec3 q=vec3(x,f.L.yz*r);float n=fbm(q*vec3(4.,7.,7.)),n2=vnoise(q*vec3(16.,22.,22.));s.N=bump(f.N,f.P,n+.22*n2,.035);float nv=sat(dot(s.N,f.V)),fr=pow(1.-nv,2.2);
  vec3 c=mix(mix(DEEP,uColor,n),SICK*mix(.8,1.35,n),uS.y*.9);s.albedo=c;s.rimCol=mix(uRimCol,vec3(.74,.62,1.),uS.y*.8);
  vec3 H=normalize(uKeyDir+f.V);float hi=pow(sat(dot(s.N,H)),60.);
  s.emis=c*.10*fr+mix(c,vec3(1.,.95,.9),.5)*hi*.10+mix(GOLD,HOT,fl)*fl*(.4+.8*n);
  s.alpha=g*lens(f.z)*sat(mix(.10,.88,fr)+.14*smoothstep(.45,.75,n)*mix(.5,1.,uS.w)+.08*hi+.45*sat(fl));
}` });
  nodes.push(E.mesh(axGeo, axGlass, { name: 'axolemma-glass', order: 3 }));

  // sleeves: outer pearl and inner lining in one mesh, dense rings where the terraces are
  const UNDER = `float under(float p,float X){if(p<-50.)return 0.;float gx=leapX(p),fr=fract(p);return exp(-pow(abs((X-gx)/.50),2.))*sin(3.14159*fr)*1.7+exp(-max(gx-X,0.)*1.1)*step(X,gx)*step(gx-X,LN)*.20*sin(3.14159*fr);}  /* the glow that races under the wrap, with a short tail */
`;
  const SLEEVE_IN = `float x=vX,a=f.uv.y*6.2832,X=x+f.dat.y,k=floor(X/LN+.5),dn=abs(X-k*LN);
  float g=(under(uPulse,X)+under(uPulse2,X)+flare(k)*exp(-max(dn-.15,0.)*4.5)*2.2)*uGain*(1.-.72*uMelt);`;
  const sleeveMat = E.material({
    name: 'myelin', color: mixHex(C.myelin, '#fbf4ff', 0.5), uniforms: { ...U },
    vert: BEND + SLEEVE_VERT + `void deform(inout vec3 p,inout vec3 n,VIn v){sleeve(p,n,v.uv,v.col,1.-v.col.a,v.dat.x,v.ipos.x);}`,
    surf: 'in float vX;\n' + GLSL + HOLE + SLEEVE + UNDER + '#define RICH 1\n' + PEARL() + `
void surface(inout Surface s,FIn f){
  ${SLEEVE_IN}
  Surface o_=s;pearl(o_,f,x,a,nuc(f.dat.x),f.dat.x,uColor,g);
  if(f.col.a<.5){s.albedo=uColor*vec3(.80,.56,.92);s.sss=.6;s.emis=GOLD*g*.6+vec3(.10,.045,.17);}
  else s=o_;
  float ho=hole(X,a,mix(.5,vnoise(vec3(X*7.,cos(a)*4.,sin(a)*4.)),.35),uOpen*sat(1.-1.25*uS.w));     /* clear sleeves need no window */if(ho<1.)s.alpha=0.;
  s.emis+=vec3(1.,.75,.6)*exp(-max(ho-1.,0.)*16.)*.9*step(1.,ho)*step(ho,8.);
  s.alpha*=1.-smoothstep(.0,.45,uS.w);if(uPass<.5)s.alpha*=lens(f.z);
  s.albedo=mix(s.albedo,s.albedo*vec3(.80,.80,1.02),uIll*.5);
  if(uPass>.5)s.alpha*=1.-smoothstep(.2,.7,uS.z);
}` });
  // two grids of the same shape: a fine one for the sleeves around the action, a light one for the rest
  const lined = g => { const n = grid(range(-HALF, HALF, 40), 32, 1); for (let i = 0; i < n.col.length; i += 4) n.col[i] = n.col[i + 1] = n.col[i + 3] = 0; return merge([g, n]); };                    // col.a: 1 outer, 0 lining
  const outerG = g => { for (let i = 3; i < g.col.length; i += 4) g.col[i] = 1; return g; };
  const list = []; for (let k = K0; k < K1; k++) list.push({ pos: [(k + 0.5) * L, 0, 0], dat: [k === 0 ? 3.31 : k === -1 ? 1.62 : k * 1.37 + 9, (k + 0.5) * L, 0, 0] });
  const fine = E.mesh(lined(outerG(sleeveGrid([0, 0.06, 0.13, 0.21, 0.30, 0.42, 0.56, 0.70, 0.86], 96, 44))), sleeveMat, { name: 'myelin', instances: instances(list) }), plain = E.mesh(lined(outerG(sleeveGrid([0, 0.15, 0.30, 0.62], 44, 16))), sleeveMat, { name: 'myelin-far', shadow: false, instances: instances(list) });
  nodes.push(fine, plain);
  // the same sleeves as clear pearl glass: back walls first, then the axon, then front walls
  const glassDef = {
    name: 'myelin-glass', blend: 'alpha', color: mixHex(C.myelin, '#efe4ff', 0.5), sss: 0.7, sssColor: '#c79bff', rough: 0.16, spec: 1, rim: 0.4, rimPow: 2.2, rimColor: '#ffe6f4', uniforms: { ...U },
    vert: BEND + SLEEVE_VERT + `void deform(inout vec3 p,inout vec3 n,VIn v){sleeve(p,n,v.uv,v.col,0.,v.dat.x,v.ipos.x);}`,
    surf: 'in float vX;\n' + GLSL + HOLE + SLEEVE + UNDER + '#define RICH 0\n' + PEARL() + `
void surface(inout Surface s,FIn f){
  float gs=smoothstep(.0,.45,uS.w);if(gs<.01)discard;${SLEEVE_IN}
  float t=sat((HL-abs(x))/TZ),ph=wrapPhase(x,a),fr=fract(ph),vis=1.-smoothstep(.62,1.,t);vec3 c=nuc(f.dat.x);vec2 d=vec2((x-c.x)/(.27*c.z),atan(sin(a-c.y),cos(a-c.y))/.5);float nq=dot(d,d),nu=1.-smoothstep(.55,.95,nq),pad=1.-smoothstep(.6,3.,nq);
  float n1=vnoise(vec3(x*1.3,cos(a),sin(a))*1.3+f.dat.x*5.),n2=vnoise(vec3(x*4.,cos(a)*3.,sin(a)*3.)+f.dat.x);s.N=bump(f.N,f.P,n1+.25*n2,.05);float nv=sat(dot(s.N,f.V)),e=pow(1.-nv,2.);vec3 fi=film(nv,n1*.6+f.dat.x);
  float lip=(1.-smoothstep(.06,.30,fr))*vis;vec3 H=normalize(uKeyDir+f.V);float nh=sat(dot(s.N,H)),hi=pow(nh,34.);
  s.albedo=mix(uColor*fi,PEACH,.7*pad);s.albedo=mix(s.albedo,CORAL,nu*.6);s.albedo*=mix(vec3(1.),vec3(.80,.80,1.05),uIll*.5);s.rimCol=mix(SHEEN,fi,.6);
  s.emis=fi*(hi*.38+e*.09)+GOLD*g;
  s.alpha=(gl_FrontFacing?1.:.55)*gs*lens(f.z)*sat(.05+.62*e+.22*lip+.05*n2+.45*hi+.30*pad+.35*nu+.5*sat(g));
}` };
  const glassMat = E.material({ ...glassDef, side: 'front' }), glassBack = E.material({ ...glassDef, side: 'back' });
  const clear = outerG(sleeveGrid([0, 0.15, 0.30, 0.62], 64, 24));                                   // glass forgives a coarser grid
  nodes.push(E.mesh(clear, glassBack, { name: 'myelin-glass-back', order: 1, instances: instances(list) }), E.mesh(clear, glassMat, { name: 'myelin-glass', order: 5, instances: instances(list) }));

  // voltage-gated channels: four-lobed studs crowding the bare node. They flash gold as the pulse lands.
  const lobe = q => transform(sphere(1, 6, 4), mat4.trs([0.5 * Math.cos(q), 0.15, 0.5 * Math.sin(q)], quat.id(), [0.52, 0.8, 0.52])), chan = merge([0, 1, 2, 3].map(i => lobe(i * TAU / 4)));
  // microvilli: soft fingers that the Schwann cell lays over the gap from both sides. Same material; dat.w = 1.
  const villus = tube([[0, 0, 0], [0.03, 0.3, 0.05], [-0.02, 0.62, 0.10], [0.05, 1, 0.04]], u => 0.042 * (1 - 0.45 * u), { seg: 9, sides: 5, capRings: 1 });
  const studDef = {
    name: 'channel', color: '#ffffff', instanceColor: true, sss: 0.6, sssColor: '#58d8ff', rough: 0.25, spec: 0.9, rim: 0.7, rimColor: '#d8fff6', uniforms: { ...U },
    vert: GLSL + `void deform(inout vec3 p,inout vec3 n,VIn v){if(v.dat.w>.5){float h=v.uv.x;p.x+=.10*h*h*sin(uTime*1.3+v.dat.z*40.);}}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){vec2 e=normalize(v.ipos.yz),d=bendD(p.x);p.yz+=e*(wallR(v.ipos.x)-R_NODE)+bendAt(p.x);if(v.dat.w>.5)p.x+=sign(v.ipos.x-v.dat.x)*.27*uS.x*jamAt(v.dat.x);n=normalize(vec3(n.x-dot(n.yz,d),n.yz));}`,
    surf: GLSL + HOLE + `void surface(inout Surface s,FIn f){float k=floor(f.dat.x/LN+.5),fl=flare(k)*uGain,vi=step(.5,f.dat.w),pore=(1.-smoothstep(.0,.45,length(f.L.xz)))*smoothstep(.2,.7,f.L.y)*(1.-vi);
  s.albedo*=1.-.7*pore;s.albedo=mix(s.albedo,vec3(${rgb(C.sick)}),uS.y*.6*(1.-vi));s.albedo=mix(s.albedo,vec3(.9,.4,.1),sat(fl*3.)*(1.-.4*vi));s.emis=vec3(${rgb(C.signal)})*fl*mix(1.6+6.*pore,1.1,vi)+s.albedo*.10;s.trans=.6*vi;
  if(hole(f.dat.x,f.dat.y,.5,uOpen)<1.)s.alpha=0.;s.alpha*=(1.-sat(uS.w*2.)*mix(.55,1.,vi))*(1.-sat(uMelt*1.3)*step(uS.z,.99));if(uPass<.5)s.alpha*=lens(f.z);if(uPass>.5)s.alpha*=1.-smoothstep(.2,.7,uS.z);}` };
  const studMat = E.material(studDef), studs = [], villi = [];
  for (const k of [-2, -1, 0, 1]) {
    for (let i = 0; i < CHANNELS; i++) { const a = i * 2.399963 + k, x = k * L + (((i * 0.7548777) % 1) - 0.5) * (GAP - 0.03), sz = r.range(0.0085, 0.0125), d = [0, Math.cos(a), Math.sin(a)]; studs.push({ pos: [x, d[1] * R_NODE, d[2] * R_NODE], scale: sz, rot: quat.mul(quat.between([0, 1, 0], d), quat.axis([0, 1, 0], r() * TAU)), col: mixHex(r.pick(['#8fe8ff', '#5fb8ff', '#b8a0ff', '#6ff0e0', '#ff9fd8']), '#ffffff', 0.12), dat: [x, a, 0, 0] }); }
    for (const sg of [-1, 1]) for (let i = 0; i < 96; i++) { const a = (i + r() * 0.5) / 96 * TAU, d = [0, Math.cos(a), Math.sin(a)], x = k * L + sg * GAP * 0.47; villi.push({ pos: [x, d[1] * (R_NODE + 0.016 + 0.016 * r()), d[2] * (R_NODE + 0.016 + 0.016 * r())], scale: r.range(0.085, 0.150), rot: quat.mul(quat.axis([1, 0, 0], Math.atan2(d[2], d[1])), quat.mul(quat.axis([0, 0, 1], sg * r.range(1.38, 1.56)), quat.axis([0, 1, 0], r.range(-0.5, 0.5)))), col: mixHex(r.pick(['#ffd9c8', '#ffc3b0', '#f3d0ff']), '#ffffff', 0.2), dat: [k * L, a, r(), 1] }); }
  }
  nodes.push(E.mesh(chan, studMat, { name: 'channels', shadow: false, instances: instances(studs) }), E.mesh(villus, studMat, { name: 'microvilli', shadow: false, instances: instances(villi) }));

  // ---- neighbours: a forest of other axons ----------------------------------------------------
  // Each neighbour is a row of sleeves whose length scales with its thickness. Rows repeat inside a window that follows uAt.
  const taken = [], axons = [];
  const place = [[-1.75, 0.75, 1.0], [1.55, -2.5, 1.2], [-1.35, -1.6, 0.9], [0.62, -1.75, 0.6], [-0.35, -1.45, 0.5], [-3.0, -1.7, 1.05], [-2.9, -4.0, 1.3], [-4.7, -2.6, 1.25],
    [-2.75, 1.25, 0.85], [-4.0, 2.9, 1.15], [-4.9, 0.5, 1.2], [-3.5, 4.7, 0.95], [-5.6, 3.8, 1.3]];   // [y, z, size] hand-placed near ones
  for (const p of place) { axons.push(p); taken.push(p); }
  for (let tries = 0; axons.length < NEIGHBOURS && tries < 6000; tries++) {
    const z = -1.2 - Math.pow(r(), 1.1) * 13, y = r.range(-1, 1) * (2.2 + 0.55 * -z), q = Math.pow(r(), 1.6) * 1.15 + 0.38;
    if (Math.hypot(y, z) < 0.95 + q * 0.7 || (Math.abs(y - 1.9) < 0.75 && Math.abs(z + 3.4) < 0.75 + q * .6)) continue;
    if (taken.some(o => Math.hypot(o[0] - y, o[1] - z) < (o[2] + q) * R_OUT * 1.12)) continue; axons.push([y, z, q]); taken.push([y, z, q]);
  }
  // the camera's own side: only far above and far below, so the flight path stays clear
  for (let tries = 0, n = 0; n < 20 && tries < 3000; tries++) { const z = 1 + r() * 12, y = r.range(-9, 8), q = r.range(0.6, 1.5); if (Math.hypot(y, z - 1.5) < 5 || taken.some(o => Math.hypot(o[0] - y, o[1] - z) < (o[2] + q) * R_OUT * 1.15)) continue; n++; axons.push([y, z, q]); taken.push([y, z, q]); }
  const sl = [], nd = []; axons.forEach(([y, z, q], i) => {
    const len = L * q, n = Math.ceil(VIEW / len), per = n * len, sh = r() * len, tint = mul(mixHex(i < place.length ? NEAR_TINTS[i % NEAR_TINTS.length] : r.pick(TINTS), '#ffe6f0', 0.12), 0.62), core = rgb(r.pick(CORES)), sd = 20 + i * 1.7;
    for (let k = 0; k < n; k++) { sl.push({ near: z > -2.2 && z < 1.6 && abs(y) < 3, rot: quat.axis([1, 0, 0], r() * TAU), pos: [k * len + sh, y, z], scale: q, col: [...tint, per], dat: [sd + k * 0.31, i, len, r()] }); nd.push({ pos: [(k + 0.5) * len + sh, y, z], scale: q, col: [...core, per], dat: [sd, i, len, r()] }); }
  });
  const NEAR = GLSL + `
/* one slow current moves the whole forest, so neighbours follow each other and never cross */
vec2 kelp(vec2 o,float x){return vec2(.50*sin(x*.31+o.y*.30+o.x*.22+uTime*.10)+.09*sin(x*.86+o.y*.8+1.9+uTime*.21),.55*sin(x*.25+o.x*.31+2.1)+.08*sin(x*.73+o.x*.9+uTime*.17));}
float wrapX(float x,float per){return mod(x-uAt+6.,per)-6.+uAt-x;}      /* shift that brings a repeat into the window around uAt */
float chatter(float i,float X,float len){float h=hash11(i*3.3+1.),dir=h>.45?1.:-1.,sp=13.,P=70.+60.*h,q=mod(uTime*sp*dir+h*P*7.-X,P);q=min(q,P-q);return uChat*step(.35,fract(h*7.))*exp(-q*q*2.2);} /* faint traffic in the other fibres */
`, NB = `
void nb(inout vec3 p,inout vec3 n,VIn v){vec2 a=kelp(v.ipos.yz,p.x),b=kelp(v.ipos.yz,p.x+.05);vec2 d=(b-a)/.05;p.yz+=a;n=normalize(vec3(n.x-dot(n.yz,d),n.yz));}
`;
  const NU = { ...U, uChat: 0.3 };
  const nbSleeve = E.material({
    name: 'neighbour-myelin', color: '#ffffff', uniforms: NU,
    vert: NEAR + NB + `void deform(inout vec3 p,inout vec3 n,VIn v){p.x+=wrapX(v.ipos.x,v.icol.a)/(v.dat.z/LN);}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){nb(p,n,v);}`,
    surf: NEAR + HOLE + SLEEVE + '#define RICH 0\n' + PEARL() + `
void surface(inout Surface s,FIn f){float a=f.uv.y*6.2832;pearl(s,f,f.L.x,a,nuc(-1.),f.dat.x,f.icol.rgb,chatter(f.dat.y,f.P.x,f.dat.z));s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.35,.5,.15)))*vec3(.52,.68,1.05),uIll*.55);s.emis*=1.-.5*uIll;}` });
  const crowdS = sl.filter(s => s.near), nbNear = E.mesh(bakeSleeve(sleeveGrid([0, 0.16, 0.34, 0.66], 46, 14)), nbSleeve, { name: 'neighbours-near', shadow: false, instances: instances(crowdS) });
  const nbMid = E.mesh(bakeSleeve(sleeveGrid([0, 0.32], 24, 8)), nbSleeve, { name: 'neighbours-mid', shadow: false, instances: instances(crowdS) }); nodes.push(nbNear, nbMid);       // the same sleeves again, coarser, for where the window is far from the lens
  nodes.push(E.mesh(bakeSleeve(grid([...range(-HALF, -HALF + 0.75, 8), ...range(-HALF + 0.75, HALF - 0.75, 7).slice(1), ...range(HALF - 0.75, HALF, 8).slice(1)], 16), 0), nbSleeve, { name: 'neighbours-far', shadow: false, instances: instances(sl.filter(s => !s.near)) }));
  const nbNode = E.material({
    name: 'neighbour-node', color: '#ffffff', instanceColor: true, sss: 0.8, sssColor: '#7fd8ff', trans: 0.5, rough: 0.3, rim: 0.8, rimColor: '#ffffff', uniforms: NU,
    vert: NEAR + NB + `void deform(inout vec3 p,inout vec3 n,VIn v){p.yz*=R_NODE*1.02;p.x+=wrapX(v.ipos.x,v.icol.a)/(v.dat.z/LN);}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){nb(p,n,v);}`,
    surf: NEAR + `void surface(inout Surface s,FIn f){vec3 w=worley(vec3(f.L.x,f.L.yz*.3)*34.);float st=ramp(.40,.12,w.x)*step(.35,w.z);s.N=bump(f.N,f.P,st,.015);s.albedo=mix(s.albedo*.8,s.albedo*1.5+.12,st*.6);s.emis=s.albedo*.22+vec3(${rgb(C.signal)})*chatter(f.dat.y,f.P.x,f.dat.z)*3.;}` });
  nodes.push(E.mesh(grid(range(-0.3, 0.3, 6), 16), nbNode, { name: 'neighbour-nodes', shadow: false, instances: instances(nd) }));

  // ---- collagen: silk strands running with the axons, a few crossing ------------------------------
  const fib = []; for (let b = 0; b < 26; b++) { const y0 = r.range(-3.6, 3.6), z0 = b < 2 ? r.range(-0.9, 0.5) : r.range(-7, -0.8); if (Math.hypot(y0, z0) < 0.95) continue; const col = mixHex(r.pick(['#ffd6ec', '#c8f4ff', '#fff0d0', '#d9c8ff']), '#8f7bff', 0.22), n = Math.ceil(FIBRES / 26 * r.range(0.6, 1.5)); for (let i = 0; i < n; i++) fib.push({ pos: [0, y0, z0], col, dat: [r.gauss() * 0.10, r.gauss() * 0.10, r() * TAU, b + r()], scl: [1, 1, 1] }); }
  const fibMat = E.material({
    name: 'collagen', color: '#ffffff', instanceColor: true, sss: 0.7, sssColor: '#ff9ed0', trans: 0.8, rough: 0.4, rim: 0.6, rimPow: 1.6, uniforms: { ...U },
    vert: GLSL + `vec2 path(vec4 d,float x){float b=floor(d.w);return vec2(.40*sin(x*.27+b*2.1)+.05*sin(x*.9+b*5.),.36*cos(x*.24+b*1.3)+.04*sin(x*.8+b*3.))+d.xy*(1.+.4*sin(x*.5+d.z))+.010*vec2(sin(x*3.1+d.z+uTime*.3),cos(x*2.7+d.z*2.));}
vec2 clear(vec2 p,vec2 o,float x){vec2 e=normalize(o),q=p+o-bendAt(x);float s=1.02-dot(q,e);return p+e*.5*(s+sqrt(s*s+.8));}   /* every bundle keeps to its own side of our axon */
void deform(inout vec3 p,inout vec3 n,VIn v){p.x+=floor(uAt);p.yz*=(.0065+.0055*fract(v.dat.w*7.))*(1.-uS.w*step(.22,fract(floor(v.dat.w)*.618)))*smoothstep(-6.9,-5.,p.x-uAt)*ramp(15.9,9.-3.*fract(v.dat.z*3.),p.x-uAt);     /* thins out to nothing at both ends */vec2 a=clear(path(v.dat,p.x),v.ipos.yz,p.x),b=clear(path(v.dat,p.x+.03),v.ipos.yz,p.x+.03),d=(b-a)/.03;p.yz+=a;n=normalize(vec3(-dot(n.yz,d),n.yz));}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){}`,
    surf: `void surface(inout Surface s,FIn f){float X=f.P.x*230.+f.uv.y*6.28,b=.5+.5*sin(X)*ramp(1.6,.5,fwidth(X)),t=.5+.5*sin(f.P.x*31.-f.uv.y*12.57);s.albedo*=.50+.20*b+.22*t;s.emis=s.albedo*.08;}` });
  nodes.push(E.mesh(grid(range(-7, 17, 120), 5), fibMat, { name: 'collagen', shadow: false, instances: instances(fib) }));

  // ---- capillary with red cells ---------------------------------------------------------------
  const CAP = `vec2 cap(float x){return vec2(1.95+.55*sin(x*.27+.6)+.18*sin(x*.8),-3.5+.7*sin(x*.21+2.)+.15*cos(x*.9));}`;
  const capMat = E.material({
    name: 'capillary', color: C.capillary, sss: 0.9, sssColor: '#ff3d3d', trans: 0.7, rough: 0.35, rim: 0.9, rimPow: 1.8, rimColor: '#ffc8a0', uniforms: { ...U },
    vert: GLSL + CAP + `float rc(float x,float a){vec2 q=vec2(fract(x*.36+.2)-.5,sin(a*.5+x*.3))*vec2(5.,1.6);return .47+.03*sin(x*2.+a)+.11*exp(-dot(q,q)*2.5);}
void deform(inout vec3 p,inout vec3 n,VIn v){p.x+=floor(uAt);float a=v.uv.y*6.2832,r=rc(p.x,a),d=(rc(p.x+.02,a)-r)/.02;p.yz*=r;n=normalize(vec3(-d,n.yz));vec2 c=cap(p.x),e=(cap(p.x+.03)-c)/.03;p.yz+=c;n=normalize(vec3(n.x-dot(n.yz,e),n.yz));}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){}`,
    surf: `void surface(inout Surface s,FIn f){vec3 q=vec3(f.P.x*3.,f.L.yz*3.);float n=fbm(q*1.6),nv=sat(dot(f.N,f.V));vec3 w=worley(vec3(f.P.x*.8,f.L.yz*1.6));float seam=ramp(.09,.0,w.y-w.x);s.N=bump(f.N,f.P,n+seam*.4,.05);s.albedo=mix(uColor,vec3(1.,.45,.4),n*.6);s.albedo=mix(s.albedo,vec3(1.,.8,.65),seam*.6);s.alpha=(.22+.75*pow(1.-nv,1.7)+.35*seam)*smoothstep(-6.9,-5.5,f.P.x-uAt)*ramp(15.8,12.,f.P.x-uAt);s.emis=vec3(.5,.06,.04)*.35;}` });
  nodes.push(E.mesh(grid(range(-7, 17, 144), 40), capMat, { name: 'capillary', shadow: false }));
  const rbcProfile = Array.from({ length: 25 }, (_, i) => { const a = i / 24 * Math.PI, x = Math.sin(a), t = 0.16 + 0.62 * x * x - 0.42 * x * x * x * x; return [Math.max(0.001, x), -Math.cos(a) * t * 0.62]; });
  const rbcMat = E.material({
    name: 'red-cell', color: C.blood, sss: 0.9, sssColor: '#ff2a2a', trans: 0.5, rough: 0.35, rim: 0.8, rimPow: 2, rimColor: '#ff9a7a', uniforms: { ...U },
    vert: GLSL + CAP + `void deform(inout vec3 p,inout vec3 n,VIn v){float s=v.dat.x*6.28+uTime*(.6+.5*v.dat.y);mat2 A=rot2(s),B=rot2(v.dat.y*6.28+uTime*.4);p.xy=A*p.xy;n.xy=A*n.xy;p.xz=B*p.xz;n.xz=B*n.xz;}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){float x=v.dat.z*24.+uTime*(1.1+.25*v.dat.y);x=mod(x-uAt+7.,24.)-7.+uAt;p.x+=x;p.yz+=cap(x);}`,
    surf: `void surface(inout Surface s,FIn f){float n=vnoise(f.L*9.);s.N=bump(s.N,f.P,n,.01);s.emis=vec3(.35,.01,.02)*.5;}` });
  nodes.push(E.mesh(lathe(rbcProfile, 28), rbcMat, { name: 'red-cells', shadow: false, instances: instances(Array.from({ length: RED_CELLS }, (_, i) => { const a = r() * TAU, d = Math.sqrt(r()) * 0.22; return { pos: [0, d * Math.cos(a), d * Math.sin(a)], scale: r.range(0.19, 0.23), dat: [r(), r(), (i + r() * 0.6) / RED_CELLS, 0] }; })) }));

  // ---- halo: the air around a node lights up as the pulse lands. Only its far side is drawn, so it never cuts through a sleeve
  
  const haloMat = E.material({
    name: 'halo', blend: 'add', side: 'back', color: '#000000', rough: 1, spec: 0, rim: 0, uniforms: { ...U },
    vert: BEND + `void deform(inout vec3 p,inout vec3 n,VIn v){}`,
    surf: GLSL + `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),fl=flare(f.dat.x)*uGain;s.emis=mix(vec3(1.,.34,.05),mix(vec3(${rgb(C.signal)}),vec3(${rgb(C.signalHot)}),pow(nv,12.)),nv)*fl*(pow(nv,1.8)*.55+pow(nv,6.)*.9);s.spec=0.;}` });
  const hl = []; for (let k = K0; k <= K1; k++) hl.push({ pos: [k * L, 0, 0], scale: 0.98, dat: [k, 0, 0, 0] });
  nodes.push(E.mesh(ico(1, 3), haloMat, { name: 'halo', instances: instances(hl) }));

  // ---- motes ------------------------------------------------------------------------------------
  const moteMat = E.material({
    name: 'motes', blend: 'add', color: '#000000', rough: 1, spec: 0, rim: 0, uniforms: { ...U }, instanceColor: true,
    vert: GLSL + `void deform(inout vec3 p,inout vec3 n,VIn v){}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){vec3 o=v.dat.xyz,q=o*vec3(16.,7.,9.)+.25*vec3(sin(uTime*.3+o.y*40.)+uTime*.35,sin(uTime*.23+o.z*50.),cos(uTime*.27+o.x*60.));q.x=mod(q.x-uAt+4.,16.)-4.+uAt;q.y=mod(q.y,7.)-3.5;q.z=mod(q.z,9.)-7.;p+=q;}`,
    surf: `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V));s.emis=f.icol.rgb*pow(nv,2.)*.8*(.6+.4*sin(f.dat.w*40.+uTime*1.3))*smoothstep(1.6,3.4,f.z)*(1.-smoothstep(6.,9.,f.z));   /* none right at the lens */s.spec=0.;}` });
  nodes.push(E.mesh(ico(1, 1), moteMat, { name: 'motes', instances: instances(Array.from({ length: MOTES }, () => ({ pos: [0, 0, 0], scale: 0.006 + 0.012 * Math.pow(r(), 3), col: rgb(r.pick(['#fff4d8', '#bdfff0', '#ffd0ec', '#c8d8ff'])), dat: [r(), r(), r(), r()] }))) }));
  return {
    nodes,
    /** Which sleeves get the fine grid follows the action. Both grids have the same shape, and the change happens far from the lens. */
    update(p) { const near = list.filter(s => abs(s.pos[0] - p.at) < HI), rest = list.filter(s => !near.includes(s)); fine.stream(instances(near)); plain.stream(instances(rest));
      const off = s => { const per = s.col[3], q = s.pos[0] - p.at + 6; return q - Math.floor(q / per) * per - 6; }, hi = crowdS.filter(s => { const x = off(s); return x > -4.5 && x < 7; }); nbNear.stream(instances(hi)); nbMid.stream(instances(crowdS.filter(s => !hi.includes(s)))); },
  };
}
