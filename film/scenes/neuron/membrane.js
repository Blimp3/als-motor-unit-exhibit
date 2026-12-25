// Neuron scene: the membrane. One seamless skin over body, thick dendrites, hillock and first stretch of axon; thin dendrites continue as smooth tubes with the
// same vertex data. The material is deep teal glass: dark blue-green where you look straight in, bright aqua at the edges, fine fibrils along every branch.
import { C } from '../../palette.js';
import { rgb, noise3 } from '../../../engine/math.js';
import { skin, tubes, limbs, byThickness, join } from './mesher.js';
import { bodyBlobs, growDendrites, axonChain, axonRest, DIM, WIN, THIN, axonAt } from './layout.js';
import { SWAY, SPARK, WINDOW, VEIL, DETAIL, GOLD, TILT, FADE } from './glsl.js';

const v3 = (hex, g = 1) => `vec3(${rgb(hex, g).map(v => v.toFixed(4)).join(',')})`;
export const CELL = 0.04;   // mesh cell size of the thick parts: smaller = finer skin, more triangles

export function buildMembrane() {
  const dendrites = growDendrites(), axon = axonChain(), { thick, thin } = byThickness(dendrites, THIN);
  const relief = (x, y, z, r) => 0.045 * Math.min(1, r * 2.5) * noise3(x * 2.3, y * 2.3, z * 2.3);
  const rest = axonRest(), far = tubes([rest], 20); for (let i = 0; i < far.uv.length; i += 2) { far.uv[i] += rest.from; far.uv[i + 1] = rest.r; } for (let i = 0; i < far.pos.length / 3; i++) { const a = (i % 21) / 20 * 6.2832; far.col.set([Math.cos(a), Math.sin(a), 1, 0.5], i * 4); }
  const body = skin({ chains: [...thick, axon], blobs: bodyBlobs, h: CELL, relief, web: 1.5, kMax: 0.7 }), twigs = limbs(thin, 8, 2);
  return { geo: join(join(body, twigs), far), body, dendrites, thin, axon };
}

/** Uniforms every part of the living cell listens to. */
export const LIFE = { uSyn: 0, uCharge: 0, uFire: -99, uFlash: 0, uOpen: 0, uIn: 0, uSick: 0, uOut: 0, uClump: 0 };

export function membraneMaterial(E) {
  const hill = axonAt(1.75);
  return E.material({
    name: 'membrane', side: 'double', color: C.nerve, sss: 0.45, sssColor: '#0b74c4', trans: 0.75, rough: 0.38, spec: 0.6, rim: 0.42, rimPow: 3.2, rimColor: '#a4fff0', uniforms: { ...LIFE, uMt: new Array(60).fill(0) },   // uMt: ten mitochondria as pairs of points, filled in by the scene
    vert: SWAY + SPARK + TILT + `
void deform(inout vec3 p,inout vec3 n,VIn v){
  float s=v.uv.x,r=v.uv.y,body=aSkW.x,kind=aSkI.w,branch=(1.-body)*step(kind,1.5);
  p-=n*r*uSick*branch*(.22+.42*vnoise(v.pos*2.1));                                 // illness: branches thin, unevenly
  p+=n*uSick*.045*min(1.,r*4.)*(snoise2(p*4.2)-.5)*1.5;                             // and the skin puckers
  float g=0.,soft=smoothstep(.05,.24,r),run=smoothstep(.55,1.45,s);   // sparks sink into the body before the skin changes hands from one stem to the next
   vec2 g2=vec2(0.); if(kind>.5&&kind<1.5&&uSyn>0.){g=spark(s,aSkI,uTime,uSyn,soft)*run;if(r>.05)g2=vec2(spark(s+.34,aSkI,uTime,uSyn,soft),spark(s-.42,aSkI,uTime,uSyn,soft))*run;} vICol=vec4(g2,0.,0.);   // sparks running in; on thick branches also a little ahead and behind
  float d=s-uFire,f=kind>1.5?(d>0.?exp(-d*d*40.):exp(d*2.))*smoothstep(.8,1.8,v.pos.x):0.;                  // the pulse running out: the skin swells a little under it
  float q=distance(p*vec3(.75,1.,1.),vec3(${(hill[0] * .75).toFixed(3)},${hill[1].toFixed(3)},${hill[2].toFixed(3)})); float fl=uFlash*exp(-q*q*1.5);
  p+=n*(g*.010+min(f+fl,1.)*.014); vDat=vec4(g,fl,body,kind); p=sway(p,uTime);
  if(uPass>.5&&v.pos.x>7.3)p=vec3(0.);   // under the sleeves the axon throws no shadow: it would shine through as a dark step
}`,
    surf: `const vec3 NUC=vec3(${DIM.nucleus.c}),NLS=vec3(${DIM.nucleolus.c}),CLP=vec3(${DIM.clump});\n` + FADE + WINDOW(WIN, DIM.windowCos) + VEIL + DETAIL + GOLD + TILT + `
void surface(inout Surface s,FIn f){
  float g=f.dat.x*(1.-.5*uSick),body=f.dat.z,kind=f.dat.w,r=f.uv.y,nv=sat(dot(f.N,f.V)); bool inner=!gl_FrontFacing; vec3 L=f.L;
  float cut=windowAt(L), shell=smoothstep(.05,.75,body), lit=max(uCharge,uFlash);
  // the skin is solid, and gone in the window
  float a=(1.-.985*cut)*smoothstep(.12,.7,f.z);
  if(inner)a=1.; veil(a,inner?1.:3.);
  // relief: broad folds, fibrils that follow the branch, a fine grain
  float big=fbm(L*2.3+7.),fine=snoise2(L*27.),along=f.col.z*(kind<1.5?smoothstep(.50,1.15,f.uv.x):1.); vec3 q=vec3(f.col.xy*mix(1.6,4.4,smoothstep(.03,.4,r)),f.uv.x*.75+f.col.w*47.);
  float fib=along>.01?mix(.5,.62*vnoise(q*vec3(1.6,1.6,1.))+.38*vnoise(q*vec3(3.7,3.7,2.)+9.),along):.5, sh=seen(L,27.), fsh=seen(f.col.xyx*.7,7.), s30=seen(L,30.), s26=seen(L,26.);
  float pr=(snoise2(L*vec3(2.3,3.6,3.6)+vec3(big,fine*.25,-big)*.8)-.5)*2.,pucker=uSick>.01?1./(1.+pr*pr*42.):0.;   // illness: soft wrinkles
  float soft=vnoise(L*2.4+7.)*.72+vnoise(L*5.3+2.)*.28; s.N=bump(s.N,f.P,soft*.80+big*.10+(fib-.5)*.34*(1.-.6*uSick)*fsh*smoothstep(.02,.3,r)+fine*.022*sh-uSick*pucker*.17,.05+.02*uSick);
  vec3 deep=${v3('#06418f')},mid=${v3('#12bdb8')},tip=${v3(C.nerveTip)};
  float k=smoothstep(.28,.72,big*.75+fib*.25),edge=pow(1.-nv,1.7),twig=smoothstep(1.5,7.,f.uv.x)*step(.5,kind)*step(kind,1.5);
  vec3 c=mix(deep,mid,.10+.70*k*(1.-.45*pow(nv,3.))); c=mix(c,tip*.92,sat(edge*.74+twig*.34+.26*smoothstep(.55,.8,fib)*along)); c*=.70+.46*fib;   // glass: deep where you look straight in, bright along the edges
  s.sssCol=mix(${v3('#0a5cc8')},${v3('#10c4c0')},.30+.45*k);
  vec3 ash=mix(${v3(C.sickDeep)},${v3(C.sick)},k); float ill=smoothstep(0.,.9,uSick)*.95; c=mix(c,ash*vec3(1.02,.88,1.12)*(.95+.7*fib+.9*edge)*(1.-.30*pucker),ill); s.sssCol=mix(s.sssCol,${v3('#6a58b8')},uSick); s.rimCol=mix(s.rimCol,${v3('#a99ad8')},uSick); s.trans*=1.-.6*uSick; s.rough=mix(s.rough+.10*(fib-.5),.74,uSick); s.rim*=1.-.3*uSick;
  s.albedo=c;
  if(inner){s.albedo=mix(deep,mid,.16+.4*big)*.62;s.albedo=mix(s.albedo,ash*.62,uSick*.6);s.emis+=mix(${v3('#0a5f8a')},${v3('#3a4a9c')},uSick)*(.10+.34*smoothstep(.3,.75,big))*max(uIn,uOpen*.7);s.rim=0.;s.spec*=.4;s.trans=0.;s.sss=.5;}
  // jelly: nucleus, nucleolus and organelles shine through the closed skin. The line of sight is followed into the cell and hits plain spheres, so it is
  // smooth, has real depth and matches what the window shows when it opens
  if(!inner&&shell>.01&&cut<.99){
    vec3 rd=normalize(mix(-f.V,-s.N,.22)),q=f.P,o=q-NUC;float jl=(1.-cut)*smoothstep(.2,.9,shell)*smoothstep(.12,.75,nv)*(1.-.45*uCharge),bb=dot(o,rd),R2=.60*(1.+.05*(big-.5)),h=bb*bb-dot(o,o)+R2*R2;
    if(h>0.){float t=-bb-sqrt(h);vec3 hp=q+rd*t,hn=(hp-NUC)/R2;float th=exp(-max(t,0.)*1.05),lam=sat(.35+.75*dot(hn,uKeyDir)),fr=pow(1.-sat(dot(hn,-rd)),2.2),w=worley(hn*5.2).x,tx=vnoise(hn*4.+3.);
      vec3 nc=mix(mix(${v3('#2412a8')},${v3('#7d63ff')},lam*(.55+.7*tx)),mix(${v3('#2f2596')},${v3('#7a70d8')},lam),uOut);nc*=1.-.45*(1.-smoothstep(.06,.17,w));nc+=${v3('#a994ff')}*fr*.5*(1.-.6*uOut);float na=jl*th*smoothstep(0.,.30,h);
      s.albedo=mix(s.albedo,nc,na*.80);s.emis+=nc*na*.16;
      vec3 ol=q-NLS;float bl=dot(ol,rd),rl=.165*(1.+.35*(vnoise(hp*9.)-.5)),hl=bl*bl-dot(ol,ol)+rl*rl;if(hl>0.){vec3 lp=q+rd*(-bl-sqrt(hl)),ln=(lp-NLS)/rl;float ll=sat(.35+.75*dot(ln,uKeyDir));vec3 lc=mix(${v3('#a80f78')},${v3('#ff7ad6')},ll);float la=na*smoothstep(0.,.022,hl);s.albedo=mix(s.albedo,lc,la*.8);s.emis+=lc*la*.20;}}
    else{vec3 mt=vec3(9.,0.,0.);for(int i=0;i<10;i++){vec3 A=vec3(uMt[i*6],uMt[i*6+1],uMt[i*6+2])-q,B=vec3(uMt[i*6+3],uMt[i*6+4],uMt[i*6+5])-q;float za=dot(A,rd);if(za<0.)continue;A-=rd*za;B-=rd*dot(B,rd);vec3 e=B-A;float u=sat(-dot(A,e)/max(dot(e,e),1e-5)),dd=length(A+e*u);if(dd<mt.x)mt=vec3(dd,u*length(e),za);}   // mitochondria: warm capsules with folds, softer the deeper they lie
      float ma=(1.-smoothstep(.02,.135+.07*mt.z,mt.x))*jl*exp(-mt.z*1.1),fo=.5+.5*sin(mt.y*70.+big*9.);vec3 mc=mix(mix(${v3('#d8431a')},${v3('#ff9440')},fo),${v3('#a8788c')},uSick);s.albedo=mix(s.albedo,mc,ma*.72);s.emis+=mc*ma*.08;}
    float cg=(1.-smoothstep(.06,.40,length(cross(CLP-q,rd))+.16*(big-.5)))*jl*uClump;s.albedo=mix(s.albedo,${v3('#f0764e')},cg*.62);s.emis+=${v3('#ff7a4a')}*cg*.05;}
  // soft lip around the opening
  float lip=cut*(1.-cut)*4.*(inner?.25:1.); s.emis+=mix(tip,ash,uSick*.7)*lip*.34;
  // ---- the message, all of it one gold light under the skin -------------------------------------------------------
  // charge: streams of light run from the dendrites through the body towards the axon and join; a warm heart glows behind them
  float core=pow(nv,1.6),fill=smoothstep(.62-.20*L.x-uCharge*1.1,1.05-.20*L.x-uCharge*1.1,big*.8)*(shell+.5*(1.-shell)*(1.-smoothstep(-.3,1.7,f.uv.x)));
  float ch=0.,trig=0.; if(uCharge>.003){
    // every stream keeps its place around the long axis, so all of them run along the body and meet at the hillock; beads of light travel in them
    vec2 yz=vec2(L.y+.12+.13*L.x,L.z);float rr=max(length(yz),.05),an=atan(yz.y,yz.x)*.15915,wr=.115*(vnoise(L*1.5+vec3(-uTime*.12,2.,0.))-.5)+.026*(vnoise(L*5.+vec3(-uTime*.5,0.,4.))-.5),
      f1=(an+wr)*13.,f2=(an-wr*.8)*31.+.3,k1=floor(f1),k2=floor(f2),d1=abs(fract(f1)-.5)*rr*.48,d2=abs(fract(f2)-.5)*rr*.20,h1=hash11(mod(k1,13.)*7.3+1.),h2=hash11(mod(k2,31.)*3.7+2.);
    float r1=smoothstep(.25,.8,vnoise(vec3(L.x*2.2-uTime*(2.2+h1),k1*9.,1.))),r2=smoothstep(.35,.85,vnoise(vec3(L.x*3.1-uTime*(2.8+h2),k2*7.,5.)));
    float st=(1.30*exp(-d1*d1*5200.)+.13*exp(-d1*14.))*(.25+1.2*r1)*step(.12,h1)+1.05*exp(-d2*d2*15000.)*(.10+1.2*r2)*step(.35,h2);ch=fill*uCharge*st*(.45+.75*core)*1.2;if(inner)ch=fill*uCharge*.18;
    trig=pow(uCharge,3.)*exp(-pow(abs((L.x-1.72)*1.7),2.))*max(step(1.5,kind)*smoothstep(.9,1.8,L.x),smoothstep(.12,.7,body));ch+=trig*(.12+1.0*pow(nv,2.5))*(.7+.6*fib);}
  // the pulse: a bullet of light with a clean round front and a tail of glowing fibrils
  float fire=f.dat.y*.75,tail=0.; if(kind>1.5){float d=f.uv.x-uFire+.20*(1.-nv);tail=ramp(-.15,-.9,d);fire+=(d>0.?.80*exp(-d*d*34.)+.20*exp(-d*3.):.56*exp(-d*d*4.)+.32*exp(d*1.2)+.16*exp(d*.5)*mix(1.,.2+1.5*fib,tail))*smoothstep(.8,1.9,L.x);}
  // sparks: a twig fills with light; on a thick branch a warm glow comes from inside and a few fine streams run along the skin, each a small comet of its own
  float hot=.06+.94*pow(nv,2.4),px=length(fwidth(L)),sp=0.; vec2 g2=f.icol.xy*(1.-.5*uSick);
  if(kind>.5&&kind<1.5&&!inner&&g+g2.x+g2.y>.004){
    float th=smoothstep(.045,.12,r),sd=f.col.w*43.,la=(atan(f.col.y,f.col.x)*.15915+.5+.16*(vnoise(vec3(f.uv.x*1.3+sd,sd,1.))-.5))*7.,id=mod(floor(la),7.)+floor(sd)*7.,h=hash11(id*1.37+2.),e=(fract(la)-.5)*.8976*r,
      gl=h<.36?g:h<.68?g2.x:g2.y,w=max(.007+.017*sqrt(gl),px*.9),bead=.45+.95*smoothstep(.35,.8,vnoise(vec3(f.uv.x*5.5+uTime*9.,id*7.,2.)));
    float lane=along*(2.6*exp(-e*e/(w*w))*bead+.20*exp(-abs(e)*30.))*gl*(.30+.70*nv),rn=1.-abs(2.*tnoise(L*4.2+vec3(uTime*.5,0.,0.))-1.),core2=g*((.34*pow(nv,3.)+.05)*(.4+1.2*big)*(.45+.55*along)+(1.-along)*1.5*pow(rn,9.));   // at a fork the streams tangle
    sp=mix(g*(1.9+1.5*smoothstep(6.,11.,f.z))*hot,lane+core2,th);}
  // fine fibrils of light in the tail of the pulse; its front stays clean and round
  float br=1.; if(kind>1.5&&!inner&&fire>.01){vec3 c1=vec3(f.col.xy*2.1,f.uv.x*.8-uTime*.6);float b1=1.-abs(2.*vnoise(c1)-1.),b2=1.-abs(2.*vnoise(c1*vec3(2.2,2.2,1.9)+7.)-1.);br=mix(1.,pow(b1,5.)*1.5+pow(b2,6.)*.8+.30,.55*tail*along*smoothstep(1.7,2.6,L.x));}
  float m=ch+sp+fire*(.16+2.6*pow(nv,2.8))*br;
  if(fire>.05&&!inner&&kind>1.5){float w=worley(vec3(f.col.xy*3.6,f.uv.x*9.)).x; m+=fire*.35*(1.-smoothstep(.06,.22,w))*s30*(.4+.6*nv)*tail;}
  m=2.35*(1.-exp(-m/2.1));   // a shoulder: the flash glows, it never burns out
  float cov=smoothstep(.04,.75,m); s.albedo*=1.-.9*cov; s.sssCol=mix(s.sssCol,${v3('#ff9a1c')},cov*.7); s.emis+=goldLight(m); s.rimCol=mix(s.rimCol,${v3('#ffd98a')},sat(m+fire*.6+trig)*.8);
  // start of the axon: a denser belt of channels, seen as fine rings of pale dots
  if(kind>1.5&&!inner){float x=L.x,belt=smoothstep(2.3,3.0,x)*(1.-smoothstep(5.9,6.8,x)); vec2 cell=vec2(atan(f.col.y,f.col.x)*3.1831+.5*mod(floor(f.uv.x*13.),2.),f.uv.x*13.),ci=floor(cell); vec2 e=fract(cell)-.5+.46*(vec2(hash12(ci+vec2(3.,7.)),hash12(ci+vec2(19.,5.)))-.5); float dz=hash12(ci*1.7+2.),dots=(1.-smoothstep(.04+.10*dz,.16+.18*dz,length(e*vec2(.8,1.))))*(.35+.65*dz)*s26;
    s.albedo=mix(s.albedo,tip,belt*(.10+.65*dots)*(1.-uSick*.95)*(1.-cov)); s.emis+=tip*belt*dots*.16*(1.-uSick)*(1.-cov);}
}`,
  });
}
