// The muscle fibres: striated skins, the cut faces with their myofibril mosaic, the pale tissue between them, and the tendon they end in.
// All of it is a few unit-sized meshes drawn once per fibre; the shape comes from table.js and the state of each fibre from two vec4 per frame.
import { C } from '../../palette.js';
import { Builder, instances } from '../../../engine/geo.js';
import { rgb, lerp, noise3, TAU } from '../../../engine/math.js';
import { bakeDetail, STRAND_X, STRAND_K, DOTS, DOT_K } from './detail.js';
import { N, BUNDLE, X_CUT, X_TENDON, X_END, PERIOD, SHAPE, FIBRES, around } from './table.js';

export const v3 = (k, g = 1) => `vec3(${rgb(C[k] || k, g).map(v => v.toFixed(4)).join(',')})`;

// ---- tunables ------------------------------------------------------------------------------------
const RUBY = '#7f0a44', MID = '#c91c34', CORAL = '#f0603f';     // the three fibre types, from table.tone 0 to 1
const BED = 0.835;                                              // depth of the pale tissue between the outer fibres, as a share of the bundle
/** Neighbouring bundles of the same muscle, big and soft. turn: about the long axis. dim: how much light they keep. */
const NEIGHBOURS = [
  { pos: [2.5, -7.9, -2.0], turn: 0.9, scale: 1.08, dim: 0.55 }, { pos: [9.0, 5.4, -11.5], turn: 4.0, scale: 1.3, dim: 0.8 },
  { pos: [5.0, -8.8, 7.0], turn: 5.2, scale: 1.0, dim: 0.16 }, { pos: [13.0, -1.0, -15.5], turn: 2.3, scale: 1.4, dim: 0.75 },
];

const owned = FIBRES.filter(f => f.unit === 'A'), REACH = owned.reduce((s, f) => s + f.jx - X_CUT, 0) / owned.length;          // mean way from a junction to the cut

/** Vertex side: place a point of fibre i. x = material position, a = angle, k = share of the radius (1 = skin). */
export const PLACE = SHAPE + `
out vec4 vFib;   /* radius, local shortening, material x, distance from the junction */
float girth(float i,float x,vec4 A,vec4 B,float c,float th,out vec2 sq){sq=squeeze(x,A.z,B.y,c,uPull);float lump=1.+.045*(vnoise(vec3(x*.55,i*3.1,1.))-.5)+.42*th*(vnoise(vec3(x*.62,i*5.7,2.))-.5);return lump*narrow(x,B.y)/sqrt(max(.5,1.-sq.y));}
void fibre(inout vec3 p,inout vec3 n,float X,float a,float k,float lift){
  float i=iDat.x,c=iDat.y,th=iDat.z;vec4 A=tab(i,${64}),B=tab(i,${65});if(uFar>0.)B.y+=90.;float x=X+(B.w-(${X_CUT.toFixed(2)}))*(1.-smoothstep(${X_CUT.toFixed(2)},${(X_CUT + 2).toFixed(2)},X));
  float t0=th*(1.-smoothstep(B.y-1.2,B.y+.6,x));vec4 O=outline(i,a);vec2 sq,s2;float g=girth(i,x,A,B,c,t0,sq),g2=girth(i,x+.12,A,B,c,t0,s2),r=mix(O.x,O.z,t0),dr=mix(O.y,O.w,t0)/max(r,.02);r*=g;
  vec3 q=axis(i,A.xy,x);q.x+=sq.x;q.yz+=uPull*(1.-sat(c*4.))*.05*vec2(sin(x*2.6+i),cos(x*2.3+i*2.))*smoothstep(3.,4.5,x)*(1.-smoothstep(B.y-1.,B.y+.3,x));   /* fibres that do not pull go a little slack */
  float t=a+.030*x;vec3 er=vec3(0,cos(t),sin(t)),ea=vec3(0,-sin(t),cos(t));p=q+er*(r*k+lift);n=normalize(er-ea*dr-vec3(1,0,0)*mix(O.x,O.z,t0)*(g2-g)/.12);
  vFib=vec4(r,sq.y,x,A.z<-50.?99.:x>A.z?x-A.z:(A.z-x)*${REACH.toFixed(2)}/(A.z-(${X_CUT.toFixed(2)})));}      /* measured so that the light reaches every cut end at the same moment */
`;
// Fragment side: gold light travelling along a fibre from its junction, the fibre type, and the owner's colour at its edge.
export const GLOW = () => `
in vec4 vFib;
uniform sampler2D uStr,uDot;   /* baked detail, see detail.js */
const vec3 GOLD=${v3('signal')},HOT=${v3('signalHot')},TEAL=${v3('nerve')},VIO=${v3('neighbour')},DEEP=${v3('muscleDeep')},RED=${v3('muscle')},PALE=${v3('muscleBand')};
const vec3 RUBY=${v3(RUBY)},MIDC=${v3(MID)},CORAL=${v3(CORAL)},EMBER=vec3(1.,.13,.020),AMBER=vec3(1.,.31,.022);
/* f = how far the light has come, m = distance from the junction: a soft bright front, then a long afterglow */
float wave(float f,float m){float k=f-m;return f<=0.?0.:k<0.?exp(-k*k*4.):.50*exp(-k*k*.8)+.50*exp(-k*.13);}
/* light inside red glass: white-gold at the front, gold behind it, glowing embers as it fades */
vec3 gold(float w){vec3 c=mix(EMBER*.75,AMBER*1.1,smoothstep(.05,.45,w));c=mix(c,GOLD*vec3(1.12,1.06,1.),smoothstep(.44,.84,w));return c+HOT*.55*smoothstep(.72,1.,w);}
vec2 owner(vec4 ic,float m){return vec2(ic.z,smoothstep(0.,.9,ic.w*13.-m*.9));}
/* a unit is pointed out: its colour runs from each junction along the fibre to the cut end. x = how much this place is marked, y = how far everything else steps back */
vec2 shown(vec2 ow,float m){vec2 s=uShow.xy*uShow.z*ow*smoothstep(0.,1.8,uShow.xy*17.-m);float h=max(s.x,s.y);return vec2(h,max(uShow.x,uShow.y)*uShow.z*(1.-h));}
vec3 type(float t){return t<.5?mix(RUBY,MIDC,t*2.):mix(MIDC,CORAL,t*2.-1.);}
vec3 dull(vec3 c,float k){float l=dot(c,vec3(.32,.52,.16));return mix(c,mix(vec3(l),c,.32)*vec3(1.02,.84,1.14)+vec3(.014,.007,.030),k);}
float wrapA(float a){return atan(sin(a),cos(a));}
`;
const SKIN = () => SHAPE + GLOW() + `
/* flat oval nuclei pressed under the membrane: xy = place inside the oval, z = 0 outside, 1 in the middle */
vec3 nuclei(float x,float a,float i,float R){vec3 b=vec3(9.,9.,0.);for(int k=0;k<2;k++){float kk=float(k),u=x/1.75+kk*.5+hash11(i*3.1+kk*7.3),c=floor(u),h1=hash12(vec2(c+3.,i+kk*61.)),h2=hash12(vec2(c+19.,i*2.+kk*5.));vec2 q=vec2((u-c-.5-(h1-.5)*.5)*1.75/(.17+.07*h1),wrapA(a-h2*6.2832)*R/(.056+.012*h2));q.y+=.18*q.x*(h1-.5);float d=1.-dot(q,q);if(d>b.z)b=vec3(q,d);}return b;}
void surface(inout Surface s,FIn f){
  if(uPass>.5)return;
  float i=floor(f.dat.x+.5),thin=f.dat.z,sil=f.dat.w,x=vFib.z,m=vFib.w,a=f.uv.y*6.2831853;vec4 A=tab(i,64),B=tab(i,65),T=tab(i,66);if(uFar>0.)B.y+=90.;float seed=B.z,R=B.x*(1.-.45*thin);
  float nv=sat(dot(f.N,f.V)),wx=fwidth(x);vec3 Tx=normalize(vec3(1,0,0)-f.N*f.N.x),Ta=cross(Tx,f.N);
  vec2 uv=vec2(x/${STRAND_X.toFixed(1)}+seed*7.3,f.uv.y+seed*3.1);vec4 d=texture(uStr,uv),e2=texture(uStr,uv*vec2(4.,2.)+.37);
  float mus=x<B.y-1.?1.:1.-smoothstep(-.10,.16,x-B.y+1.5*(d.r-.55)+.5*(e2.r-.5));          /* ragged fingers where muscle meets tendon */
  /* ---- bands. Dark ones keep their length, so the light ones close up when the fibre shortens. Cords of myofibrils run a little out of step. */
  float ph=x/${PERIOD}+(d.b-.5)*.80,fr=fract(ph)-.5,q=abs(fr)*2.,fw=wx/${PERIOD},Aw=min(.93,.56/(1.-1.5*vFib.y)),vis=1.-smoothstep(.30,.85,fw),e=.20+fw*.8;
  float lt=mix(.42,smoothstep(Aw-e,Aw+e,q),vis),z=ramp(.13+fw,.0,1.-q)*vis,hz=ramp(.24,.0,q)*vis*(1.-sat(vFib.y*4.)),slope=sign(fr)*(smoothstep(Aw-e,Aw+e,q+.1)-smoothstep(Aw-e,Aw+e,q-.1))*vis;
  vec2 ow=owner(f.icol,m)*(uFar>0.?.25:1.);float own=max(ow.x,ow.y),vio=ow.y/(ow.x+ow.y+1e-4);vec3 oc=mix(TEAL,VIO,vio);vec2 mk=shown(ow,m)*(1.-sil);
  vec3 ty=type(mix(T.x,.10,vio*own))*mix(vec3(.74,.62,1.02),vec3(1.22,1.16,.98),d.a);
  vec3 dark=ty*mix(vec3(.40,.14,.30),vec3(.60,.34,.44),e2.a),light=mix(ty*1.10,PALE,.20);
  vec3 c=mix(dark,light,lt);c=mix(c,dark*.62,z*.50);c=mix(c,ty*.9,hz*.35);
  float cord=smoothstep(.16,.62,d.r);c*=(.56+.46*cord)*(.84+.30*e2.r);
  /* ---- depth between fibres: the flanks that face a neighbour sink into warm shadow */
  float open=smoothstep(-.20,.90,cos(a-T.y))*smoothstep(.55,.80,T.z);c*=mix(vec3(.16,.05,.16),vec3(1.),mix(1.,open,mus));
  vec3 N=normalize(f.N-Tx*slope*.17-Ta*((d.g-.5)*${(STRAND_K * 0.0075 / 6.2832).toFixed(4)}+(e2.g-.5)*${(STRAND_K * 0.0026 / 6.2832).toFixed(4)})/max(R,.1));
  /* ---- nuclei */
  vec3 nu=uFar>0.?vec3(0.):nuclei(x,a,i,R);nu.z*=mus;if(nu.z>0.){float k=smoothstep(.0,.30,nu.z);vec3 nc=mix(${v3('nucleus')}*.38,vec3(.42,.30,1.),smoothstep(.35,.75,e2.a)*.75+.2*e2.r);nc=mix(nc,${v3('nucleolus')}*.9,smoothstep(.85,.97,1.-dot(nu.xy-vec2(.3,.1),nu.xy-vec2(.3,.1))*3.)*.7);c=mix(c,mix(nc,c,.18+.10*lt),k*.92);N=normalize(mix(N,f.N,k)+(Tx*nu.x+Ta*nu.y)*.34*k*ramp(1.,.2,nu.z));}
  /* ---- the junction site: a rosy oval plate with blue receptors, there with or without its nerve */
  float site=0.;if(m<.7&&A.z>-50.&&uFar<=0.){vec2 q2=vec2((x-A.z)/.40,wrapA(a-A.w)*R/.25);float dd=dot(q2,q2);if(dd<1.15){float wo=worley(vec3(q2*vec2(9.,5.6),i)).x,rc=ramp(.46,.28,wo)*ramp(.95,.6,dd);site=ramp(1.15,.60,dd);vec3 pc=mix(vec3(.92,.20,.28),vec3(1.,.46,.42),.35*lt+.65*e2.r);pc=mix(pc,mix(${v3('receptor')},${v3('receptorOpen')},sat(f.icol.y*2.)),rc*(1.-.35*sil));c=mix(c,pc,site*.92);N=normalize(mix(N,f.N,site*.7)+(Tx*q2.x+Ta*q2.y)*.35*ramp(1.1,.8,dd)*smoothstep(.4,.8,dd));s.emis+=(${v3('receptorOpen')}*f.icol.y*.6+${v3('receptor')}*.10*(1.-sil))*site*rc;}}
  c=dull(c,sat(sil*.74+uIll*(uFar>0.?.70:.16)));if(uFar>0.)c*=uFar;
  /* ---- the owner's colour lives in the thin glassy coat of the fibre, and faintly in its light bands */
  float gz=1.-nv,g2=gz*gz,ed=(g2*g2*gz*1.25+.10*g2)*own*(1.-.85*sil)*mus*(1.-site),cl=sat(ed*2.6);ed*=1.-.80*mk.y;c*=1.-.34*mk.y;c=mix(c,oc*oc*.22,cl);c=mix(c,oc*dot(c,vec3(.6,.5,.3)),.12*own*vio*(1.-sil)*mus);
  /* ---- tendon: silky pearl cords with a fine crimp */
  if(mus<1.){float cr=sin(x*17.+5.*d.b+3.*d.r)*(1.-smoothstep(.02,.06,wx));vec3 tc=mix(vec3(.80,.44,.42),${v3('tendon')},.10+1.05*cord*e2.r+.25*d.a)*(.84+.14*cr);tc=mix(tc,vec3(.74,.60,1.),.34*(1.-d.a));tc=mix(tc,tc*vec3(.74,.74,1.05),uIll*.7);c=mix(tc,c,mus);N=normalize(N-Tx*cr*.06*(1.-mus));}
  s.albedo=c;s.N=N;s.ao=mix(.35,1.,open);
  s.rough=mix(.30,.27+.16*(1.-e2.r)+.06*(1.-lt)+.20*sil,mus);s.spec=mix(.7,1.35-.8*sil,mus);s.sss=mix(.6,.48,mus);s.sssCol=mix(vec3(1.,.55,.42),mix(vec3(1.,.06,.10),vec3(.50,.18,.42),sil),mus);s.trans=mix(.35,.55*(1.-.7*sil),mus);
  s.rim=mix(.30,.30*(1.-.45*sil)*(1.-own),mus);s.rimPow=2.8;s.rimCol=mix(vec3(1.,.36,.34),vec3(.62,.50,.95),sil)*(.4+.6*open);
  s.emis+=ty*ty*g2*.55*open*mus*(1.-sil)*(1.-.5*uIll)*(1.-cl);s.sssCol=mix(s.sssCol,oc,cl);                                /* light that has wandered through the fibre leaves it at the edge, more saturated */
  s.emis+=oc*ed*mix(.45,1.,open)*(.62+.55*lt)*1.05*mix(1.,.85,uIll);if(uFar>0.){s.spec*=uFar;s.rim*=uFar;s.emis*=uFar*(1.-.85*uIll);}
  /* ---- a unit that is pointed out: its own red a little richer, and a wide edge of the owner's colour. It gives way to the gold */
  float gw=0.;if(mk.x>.001){s.albedo*=1.+.25*mk.x*mus;if(f.icol.y>.001)gw=sat(1.6*f.icol.y*wave(f.icol.x,m));s.emis+=oc*mk.x*mus*(1.-site)*open*(1.-.80*gw)*(mix(.40,.95,vio)*g2+1.25*g2*gz)*(.55+.60*lt);}
  /* ---- gold: it runs in the light bands and glows from inside, so the red of the fibre stays visible around it */
  if(f.icol.y>.001){float w=wave(f.icol.x+(d.r-.55)*2.2+(e2.r-.5)*.5,m)*f.icol.y*mus,g=mix(.62,.16+1.30*lt,vis)*(.45+.75*cord)*(.35+.85*nv);s.albedo=mix(s.albedo,ty*vec3(.50,.30,.12),sat(w*1.8)*.9);s.emis+=smoothstep(0.,.06,f.icol.y)*gold(w)*(.25+.75*w)*g*1.50;s.rimCol=mix(s.rimCol,AMBER,sat(w*1.5));}
}`;

// ---- cut faces: the mosaic. Every dot is a bundle of filaments seen end-on. -------------------------
const FACE_VERT = PLACE + `
out vec2 vQ;
void deform(inout vec3 p,inout vec3 n,VIn v){float k=v.pos.x,a=v.uv.y*6.2831853;vec3 er;fibre(p,n,${X_CUT.toFixed(2)},a,k,0.);er=n;float k2=k*k,k4=k2*k2,k8=k4*k4;p.x-=(.055+.24*iDat.y)*(1.-mix(k8,k4,.5))+.045*(vnoise(vec3(k*cos(a)*2.4,k*sin(a)*2.4,iDat.x))-.5)*(1.-k4);n=normalize(vec3(-1.,0,0)+er*(.10*k+1.4*k8));vQ=k*vec2(cos(a),sin(a));}`;
const FACE = () => SHAPE + GLOW() + `
in vec2 vQ;
void surface(inout Surface s,FIn f){
  if(uPass>.5)return;
  float i=floor(f.dat.x+.5),thin=f.dat.z,sil=f.dat.w,m=vFib.w,k=f.L.x,a=f.uv.y*6.2831853,R=vFib.x;vec4 T=tab(i,66);float seed=tab(i,65).z;
  mat2 M=rot2(seed*6.2832);vec2 uv=M*(vQ*R)/${DOTS}+vec2(seed*5.7,seed*9.1);vec4 d=texture(uDot,uv),e=texture(uStr,uv*.55+.3);
  vec2 ow=owner(f.icol,m);float own=max(ow.x,ow.y),vio=ow.y/(ow.x+ow.y+1e-4);vec3 oc=mix(TEAL,VIO,vio),ty=type(mix(T.x,.10,vio*own))*mix(vec3(.72,.60,1.04),vec3(1.24,1.18,.96),e.a);vec2 mk=shown(ow,m)*(1.-sil);
  vec3 c=mix(ty*vec3(.30,.10,.22),mix(ty*1.06,PALE,.10+.34*d.g),smoothstep(.05,.85,d.r))*(.66+.62*d.g);c=mix(c,c*vec3(.60,.34,.52),smoothstep(.35,.92,k)*.60);          /* deeper red towards the edge */
  /* nuclei cut across at the very edge */
  float nu=0.;for(int q=0;q<3;q++){float t=hash12(vec2(i,float(q)*3.+1.))*6.2832;vec2 v=vec2(wrapA(a-t)*k*R/.088,(k-.885)*R/.030);nu=max(nu,1.-dot(v,v));}nu=smoothstep(.0,.35,nu)*(1.-step(.99,thin));
  c=mix(c,mix(${v3('nucleus')}*.55,vec3(.50,.36,1.),e.r),nu*.9);
  c=dull(c,sat(sil*.74+uIll*(uFar>0.?.70:.16)));if(uFar>0.)c*=uFar;
  /* the coat of the fibre: a clear lip that carries the colour of its owner and lets some of it bleed into the flesh */
  float lip=smoothstep(.900-.030*own*(1.-sil)-.145*mk.x,.945-.110*mk.x,k),line=smoothstep(.935-.09*mk.x,.985-.06*mk.x,k),halo=smoothstep(.40-.25*mk.x,.95,k),live=own*(1.-.85*sil)*(1.-.75*mk.y);c*=1.-.36*mk.y;vec3 mc=mix(vec3(1.,.46,.38),vec3(.50,.42,.66),sat(sil+.4*uIll));
  c=mix(c,mix(mc*.72,oc*.30,live)*(uFar>0.?uFar:1.),lip*.92);
  vec2 g=(d.ba-.5)*M;vec3 er=vec3(0,cos(a),sin(a)),ea=vec3(0,-sin(a),cos(a));vec2 gr=vec2(dot(g,vec2(cos(a),sin(a))),dot(g,vec2(-sin(a),cos(a))));float kb=(1.-lip)*(1.-nu)*${(DOT_K / DOTS * 0.0065).toFixed(3)};
  s.albedo=c;s.N=normalize(f.N-(er*gr.x+ea*gr.y)*kb);s.rough=.24+.22*(1.-d.r)+.2*sil;s.spec=1.25-.7*sil;s.sss=.6;s.sssCol=mix(vec3(1.,.08,.12),vec3(.50,.20,.44),sil);s.trans=.3;s.rim=.10;
  s.emis+=oc*live*(lip*(.44+.80*line)+halo*halo*halo*.30)*(1.+.55*mk.x)+ty*ty*(1.-sil)*(1.-lip)*(.10+.22*(1.-k*k))*(1.-.4*uIll);if(uFar>0.){s.spec*=uFar;s.emis*=uFar*(1.-.85*uIll);}
  if(f.icol.y>.001){float w=wave(f.icol.x+(e.r-.5)*.8,m)*f.icol.y,q=1.35*smoothstep(.22,.95,d.r)*(.40+.85*d.g)*(1.10-.70*k*k)*(1.-.85*lip*live);s.albedo=mix(s.albedo,ty*vec3(.34,.10,.05),sat(w*2.)*.94*(1.-lip*live)*(1.-nu*.6));s.spec*=1.-.6*sat(w);s.emis=mix(s.emis,oc*live*(lip*(.40+.80*line)+halo*halo*halo*.14),sat(w*2.));s.emis+=smoothstep(0.,.06,f.icol.y)*gold(w)*(.34+.66*w)*q*1.75+EMBER*.20*sat(w*2.)*(1.-lip*live);}
}`;

// ---- the pale tissue around and between the fibres: a rim around each profile in the cut, and a bed between the outer ones ---------------
const TISSUE = SHAPE + `
uniform sampler2D uStr;
in vec3 vT;   /* on the cut: angle around its fibre, distance from the middle of the fibre, width of the rim here */
void surface(inout Surface s,FIn f){
  if(uPass>.5)return;
  bool cut=f.col.x>.5;float i=f.dat.x,w=0.;if(cut)w=sat(vT.z*5.);
  vec4 d=texture(uStr,cut?vec2(vT.x*.16+i*.37,vT.y*.62+i*.21+.02*sin(vT.x*3.+i)):vec2(f.P.x*.12,f.uv.y*3.)),e=texture(uStr,cut?f.P.yz*vec2(.35,.42)+.1*d.a:vec2(f.P.x*.21+.4,f.uv.y*5.+.2*d.b));   /* first the place, then the look: a texture() inside an if cannot choose its smaller copy */
  float fib=smoothstep(.45,.80,d.r*.65+e.r*.45),pit=ramp(.50,.20,d.r),deep=cut?smoothstep(.10,.42,vT.z):.35;
  vec3 c=mix(vec3(.78,.24,.24),vec3(1.,.62,.52),.25+.55*e.a);c=mix(c,vec3(1.,.86,.76),fib*.62);c*=1.-.45*pit;
  c=mix(c,dot(c,vec3(.34,.40,.26))*vec3(1.08,.84,1.12)+vec3(.02,.0,.03),sat(uIll*.80));
  /* where fibres have shrunk away the gap is a hollow: dark plum below, pale collagen threads swirling through it */
  vec3 hollow=mix(vec3(.150,.055,.150),vec3(.090,.045,.165),uIll);float th=smoothstep(.50,.86,d.r*.55+e.r*.50+.10*(d.g-.5));
  c=mix(c,mix(hollow*(.7+.8*e.a),c*vec3(.86,.70,.90),th*.66),deep*(cut?.92:.5));
  vec3 er=vec3(0,cos(vT.x),sin(vT.x)),ea=cross(vec3(1,0,0),f.N);
  s.albedo=c*(cut?mix(.70,.80,w):.74);s.N=normalize(f.N-(cut?er:ea)*(d.g-.5)*(cut?1.1*w:.9));s.rough=.34;s.spec=.8;s.sss=.8;s.sssCol=mix(vec3(1.,.30,.28),vec3(.80,.50,.76),uIll);s.trans=.35;s.rim=.14;s.rimCol=mix(vec3(1.,.66,.60),vec3(.8,.7,1.),uIll);s.emis+=c*(cut?.08:.05);s.ao=1.-.35*deep*(1.-th);
}`;

/** Tube grid: uv.y = angle 0..1, pos.x = material position. */
function grid(xs, sides, fn, flip = false) { const B = new Builder(); for (let i = 0; i < xs.length; i++) for (let j = 0; j <= sides; j++) B.v(fn(xs[i], j / sides), [0, 1, 0], i / (xs.length - 1), j / sides); for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < sides; j++) { const a = i * (sides + 1) + j; flip ? B.quad(a, a + sides + 1, a + sides + 2, a + 1) : B.quad(a, a + 1, a + sides + 2, a + sides + 1); } return B.done(); }
const spread = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));

export function buildFibres(E, uTab) {
  const U = { uPull: 0, uIll: 0, uT: 0, uFar: 0, uShow: [0, 0, 0] }, skin = E.material({ name: 'muscle', color: C.muscle, rough: 0.4, surf: SKIN(),
    /* the second ring stays under the pale bed: a full-sized fibre there would show through it in red slivers once the fibres above it have thinned */
    vert: PLACE + `void deform(inout vec3 p,inout vec3 n,VIn v){fibre(p,n,v.pos.x,v.uv.y*6.2831853,1.,0.);if(uFar<=0.&&tab(iDat.x,66).z<.74){vec2 q=p.yz-vec2(bow(p.x),0.);float lim=${(BUNDLE * (BED - 0.055)).toFixed(3)}*belly(p.x)+9.*smoothstep(5.5,7.5,p.x)+9.*(1.-smoothstep(${(X_CUT + 0.1).toFixed(2)},${(X_CUT + 0.8).toFixed(2)},p.x));p.yz-=q*max(0.,1.-lim/length(q));}}`, uniforms: U });
  const face = E.material({ name: 'cutFace', color: C.muscle, vert: FACE_VERT, surf: FACE(), uniforms: U });
  // one material for both kinds of pale tissue: col.x = 1 on the cut (instanced rim), 0 on the bed (one plain tube)
  const tissue = E.material({ name: 'endomysium', side: 'double', color: '#ffd0c8', surf: TISSUE, uniforms: U,
    vert: PLACE + `out vec3 vT;void deform(inout vec3 p,inout vec3 n,VIn v){float a=v.uv.y*6.2831853;vT=v.pos;if(v.col.x>.5){float i=iDat.x,k=v.pos.z;vec4 O=outline(i,a),W=tab(i,65);vec3 q=p;fibre(q,n,${X_CUT.toFixed(2)},a,1.,0.);
      float wide=smoothstep(0.,.5,iDat.z),r0=vFib.x-.012,T1=mix(1.22,1.10,wide);T1=mix(T1,1.015,smoothstep(.1,.6,cos(a-tab(i,66).y))*step(.74,tab(i,66).z));float r1=O.x*T1*narrow(${X_CUT.toFixed(2)},9.),w=mix(r0,r1,k);float t=a+.030*W.w;vec3 er=vec3(0,cos(t),sin(t));p=axis(i,tab(i,64).xy,W.w)+er*w;
      p.x=mix(W.w+.015,${X_CUT.toFixed(2)}+mix(.12,.03,wide),k)+wide*k*(1.-k)*4.*(.075+.070*(vnoise(vec3(p.yz*2.6,i))-.4));n=vec3(-1,0,0);vT=vec3(t,w,r1-r0);}}` });
  const listOf = L => L.map(f => ({ dat: [f.i, 0, 0, 0], col: [0, 0, 0, 0] })), nodes = [];
  // Solid meshes draw the fibres that face the camera first, so the hidden ones cost nothing.
  // The skins of the inner fibres lie under the bed and are never seen, so they are left out: only the first OUTER of the list get a skin.
  const facing = f => f.R * Math.cos(f.phi - 1.0), deep = f => (f.R < BUNDLE * 0.62 ? 1 : 0), FRONT = [...FIBRES].sort((a, b) => deep(a) - deep(b) || facing(b) - facing(a)), OUTER = FRONT.filter(f => !deep(f)).length, IF = () => instances(listOf(FRONT));
  const tail = n => spread(0, 1, n).slice(1).map(u => lerp(X_TENDON + 2.5, X_END, u * (0.25 + 0.75 * u)));          // the tendon: long steps far away. Skin and shadow core share them, or the core would cut through
  const xs = [...spread(X_CUT, -4, 20), ...spread(-4, 4, 46).slice(1), ...spread(4, X_TENDON + 2.5, 38).slice(1), ...tail(26)];
  const tubes = E.mesh(grid(xs, 44, (x, v) => [x, 0, 0]), skin, { instances: IF(), shadow: false });
  // a coarse copy just under the skin casts the shadows, so the fine one is drawn only once
  const core = E.material({ name: 'shadowCore', color: C.muscleDeep, vert: PLACE + `void deform(inout vec3 p,inout vec3 n,VIn v){fibre(p,n,v.pos.x,v.uv.y*6.2831853,.78,0.);}`, uniforms: U }), cores = E.mesh(grid([...spread(X_CUT + 0.05, X_TENDON + 2.5, 48), ...tail(26)], 20, x => [x, 0, 0]), core, { instances: IF() });
  const faces = E.mesh(grid([1, 0.985, 0.95, 0.9, 0.8, 0.65, 0.45, 0.22, 0.001], 56, k => [k, 0, 0], true), face, { instances: IF() });
  const mark = (g, x) => { for (let i = 0; i < g.col.length; i += 4) g.col[i] = x; return g; };
  const rims = E.mesh(mark(grid([0, 0.25, 0.5, 0.75, 1], 56, k => [X_CUT, 1, k]), 1), tissue, { instances: IF(), shadow: false });
  const bedG = grid(spread(X_CUT + 0.1, X_TENDON + 0.6, 110), 120, (x, v) => { const a = v * TAU, k = BED + 0.030 * noise3(x * 0.8, Math.cos(a) * 3, Math.sin(a) * 3) + 0.018 * noise3(x * 2.4, Math.cos(a) * 9, Math.sin(a) * 9); return around(x, a - 0.03 * x, k); }); for (let i = 0; i < bedG.pos.length; i += 3) { const p = bedG.pos, l = Math.hypot(p[i + 1] - 0.3, p[i + 2]) || 1; bedG.nrm.set([0, (p[i + 1] - 0.3) / l, p[i + 2] / l], i); }
  const bed = E.mesh(mark(bedG, 0), tissue, { shadow: false });
  nodes.push(tubes, cores, faces, rims, bed);
  // the same muscle again, big and soft: more bundles of the same belly
  const lowFace = grid([1, 0.95, 0.8, 0.45, 0.001], 16, k => [k, 0, 0], true), low = grid(spread(X_CUT, 30, 46), 14, x => [x, 0, 0]), still = L => instances(L.map(f => ({ dat: [f.i, 0, 0, 0], col: [0, 0, f.i % 9 === 4 ? 0.8 : 0, f.i % 9 === 7 ? 0.8 : 0] }))), far = [];
  for (const o of NEIGHBOURS) for (const [g, m] of [[low, skin], [lowFace, face]]) far.push(E.mesh(g, m, { pos: o.pos, scale: o.scale, rot: [Math.sin(o.turn / 2), 0, 0, Math.cos(o.turn / 2)], instances: still(m === skin ? FRONT.slice(0, OUTER) : FIBRES), shadow: false, uniforms: { uFar: o.dim } }));
  nodes.push(...far);
  const D = bakeDetail(E); for (const m of nodes) m.set({ uTab, uStr: D.strands, uDot: D.dots });
  const col = new Float32Array(N * 4), dat = new Float32Array(N * 4);
  return { nodes, tubes, faces, rims, bed, far, skin,
    /** S: one entry per fibre from state() in unit.js. */
    update(S, pull, ill, t, show = [0, 0, 0]) {
      FRONT.forEach((f, k) => { const s = S[f.i]; col.set([s.front, s.light, s.teal, s.violet], k * 4); dat.set([f.i, s.pull, s.thin, s.silent], k * 4); });
      for (const m of [tubes, cores, faces, rims]) { m.stream({ count: m === tubes || m === cores ? OUTER : N, col, dat }); m.set({ uPull: pull, uIll: ill, uT: t, uShow: show }); } bed.set({ uPull: pull, uIll: ill, uT: t }); for (const m of far) m.set({ uPull: 0, uIll: ill, uT: t });
    } };
}
