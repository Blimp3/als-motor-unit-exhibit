// Soma engine: GLSL library. Noise, the lit "tissue" shader every material uses, and the post chain.

export const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
#define PI 3.14159265359
#define sat(x) clamp(x,0.0,1.0)
`;

export const NOISE = `
float hash11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float hash12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float hash13(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
vec3 hash33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
/* k = i+1, written so that no compiler can fold it into the hash: a corner must get the same number from all cells that share it, or the noise shows a hard edge */
float vnoise(vec3 p){vec3 i=floor(p),f=fract(p),k=floor(i+1.5);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(hash13(i),hash13(vec3(k.x,i.yz)),f.x),mix(hash13(vec3(i.x,k.y,i.z)),hash13(vec3(k.xy,i.z)),f.x),f.y),
             mix(mix(hash13(vec3(i.xy,k.z)),hash13(vec3(k.x,i.y,k.z)),f.x),mix(hash13(vec3(i.x,k.yz)),hash13(k),f.x),f.y),f.z);}
/* fbm: 0..1, centred on .5 */
float fbm(vec3 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vnoise(p);p=p*2.03+vec3(17.1,3.7,9.2);a*=.5;}return s/.9375;}
/* worley: x = distance to nearest cell centre, y = second nearest, z = cell id */
vec3 worley(vec3 p){vec3 i=floor(p),f=fract(p);float a=9.,b=9.,id=0.;for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec3 g=vec3(x,y,z),h=hash33(floor(i+g+.5)),r=g+h-f;float d=dot(r,r);if(d<a){b=a;a=d;id=h.x;}else if(d<b)b=d;}return vec3(sqrt(a),sqrt(b),id);}
mat2 rot2(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
/* smoothstep that may also run downwards: ramp(1.,.2,x) is 1 below .2 and 0 above 1. GLSL leaves smoothstep without a result when its first limit is not the smaller one */
float ramp(float a,float b,float x){float t=clamp((x-a)/(b-a),0.,1.);return t*t*(3.-2.*t);}
`;

const COMMON_UNI = `
uniform mat4 uModel,uView,uProj,uShadowM; uniform mat3 uNrm; uniform float uTime; uniform vec3 uEye; uniform float uPass;
`;

export const VERT = (defs, vert) => HEAD + defs + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUV; layout(location=3) in vec4 aCol;
layout(location=4) in vec4 aSkI; layout(location=5) in vec4 aSkW;
layout(location=6) in vec4 iPos; layout(location=7) in vec4 iRot; layout(location=8) in vec4 iCol; layout(location=9) in vec4 iDat; layout(location=10) in vec3 iScl;
${COMMON_UNI}
#ifdef SKIN
uniform mat4 uBones[MAX_BONES];
#endif
out vec3 vP,vN,vL; out vec2 vUV; out vec4 vCol,vICol,vDat; out float vZ;
${NOISE}
vec3 qrot(vec4 q,vec3 v){vec3 t=2.*cross(q.xyz,v);return v+q.w*t+cross(q.xyz,t);}
struct VIn{vec3 pos;vec3 nrm;vec2 uv;vec4 col;vec4 icol;vec4 dat;vec3 ipos;};
#define HAS_VERT ${vert ? 1 : 0}
${vert || ''}
void main(){
  vec3 p=aPos,n=aNrm; VIn v=VIn(aPos,aNrm,aUV,aCol,iCol,iDat,iPos.xyz); vCol=aCol; vICol=iCol; vDat=iDat; vUV=aUV; vL=aPos;
#ifdef DEFORM
  deform(p,n,v);
#endif
#ifdef SKIN
  mat4 B=uBones[int(aSkI.x)]*aSkW.x+uBones[int(aSkI.y)]*aSkW.y+uBones[int(aSkI.z)]*aSkW.z+uBones[int(aSkI.w)]*aSkW.w;
  p=(B*vec4(p,1.)).xyz; n=mat3(B)*n;
#endif
  p=qrot(iRot,p*iScl)*iPos.w+iPos.xyz; n=qrot(iRot,n/iScl);
  vec4 w=uModel*vec4(p,1.); vec3 wn=normalize(uNrm*n);
#ifdef DEFORM_WORLD
  deformWorld(w.xyz,wn,v);
#endif
  vP=w.xyz; vN=wn; vec4 e=uView*w; vZ=-e.z; gl_Position=uProj*e;
}`;

// Environment: background, fog and light. Shared by the backdrop pass and every material, so objects fade into the scenery.
export const ENV = `
uniform vec3 uBgTop,uBgMid,uBgBot,uBgGlow,uBgGlowDir; uniform vec4 uBgP; /* glow size, glow strength, cloud strength, cloud scale */
uniform vec4 uFog; /* density, start, max, tint-to-background */ uniform vec3 uFogCol;
vec3 bgBase(vec3 d){float h=d.y*.5+.5;vec3 c=mix(uBgBot,uBgMid,smoothstep(.0,.52,h));c=mix(c,uBgTop,smoothstep(.45,1.,h));
  float g=max(dot(d,normalize(uBgGlowDir)),0.);return c+uBgGlow*uBgP.y*pow(g,uBgP.x);}
`;

export const FRAG = (defs, surf, uniforms) => HEAD + defs + `
in vec3 vP,vN,vL; in vec2 vUV; in vec4 vCol,vICol,vDat; in float vZ;
layout(location=0) out vec4 oCol; layout(location=1) out vec4 oNd;
${COMMON_UNI}
uniform vec3 uColor,uSssCol,uRimCol,uEmis; uniform vec4 uMat; /* rough, spec, sss, metal */ uniform vec4 uMat2; /* rim, rimPow, alpha, translucency */ uniform float uFade,uStoch,uAoAmt; uniform vec3 uOwn; /* this thing's own dissolve threshold, pixel shift, side */ uniform vec2 uRes;
uniform vec3 uKeyDir,uKeyCol,uRimADir,uRimACol,uRimBDir,uRimBCol,uSky,uGround; uniform vec4 uAmb; /* strength, softbox, shadow strength, shadow bias */
uniform vec4 uPtP[8]; uniform vec3 uPtC[8]; uniform int uPtN; uniform sampler2DShadow uShadow; uniform float uShTexel;
${NOISE}${ENV}
struct FIn{vec3 P;vec3 N;vec3 V;vec3 L;vec2 uv;vec4 col;vec4 icol;vec4 dat;float z;};
struct Surface{vec3 albedo;float rough;float spec;float metal;vec3 N;float sss;vec3 sssCol;float trans;vec3 emis;float rim;float rimPow;vec3 rimCol;float alpha;float ao;};
${uniforms}
/* Perturb a normal by a height field value h at this pixel. k = strength in world units. Never call it, dFdx or fwidth inside an if: it needs the neighbouring pixels, and they may not be there. */
vec3 bump(vec3 N,vec3 P,float h,float k){vec3 dx=dFdx(P),dy=dFdy(P);float hx=dFdx(h),hy=dFdy(h);vec3 r1=cross(dy,N),r2=cross(N,dx);float det=dot(dx,r1);vec3 g=sign(det)*(hx*r1+hy*r2),n=abs(det)*N-k*g;float q=dot(n,n);return q>0.?n*inversesqrt(q):N;}
bool gone=false;   /* what a surface throws away is thrown away after it: until then its neighbours still need it for dFdx */
${(surf || '').replace(/\bdiscard\b/g, 'gone=true')}
float shadow(vec3 P,vec3 N){
  if(uAmb.z<=0.)return 1.; vec4 q=uShadowM*vec4(P+N*uAmb.w,1.);vec3 s=q.xyz*.5+.5;if(any(greaterThan(abs(s-.5),vec3(.5))))return 1.;
  float r=0.;for(int i=0;i<4;i++){vec2 o=vec2(i&1,i>>1)-.5;r+=texture(uShadow,vec3(s.xy+o*uShTexel*1.5,s.z-.0008));}return mix(1.,r*.25,uAmb.z);}
float D(float nh,float a){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(PI*d*d+1e-7);}
vec3 light(Surface s,vec3 N,vec3 V,vec3 L,vec3 C,float sh){
  float nl=dot(N,L),nv=max(dot(N,V),1e-3);vec3 H=normalize(L+V);float nh=max(dot(N,H),0.),vh=sat(dot(V,H));
  float w=s.sss*.55;float wrap=sat((nl+w)/((1.+w)*(1.+w)));vec3 dif=mix(vec3(max(nl,0.)),mix(s.sssCol,vec3(1.),smoothstep(-.1,.75,nl))*wrap,step(1e-3,s.sss));
  vec3 back=s.sssCol*s.trans*pow(sat(dot(V,-normalize(L+N*.35))),3.)*1.6;
  float a=max(s.rough*s.rough,.002),k=(s.rough+1.)*(s.rough+1.)*.125;vec3 F0=mix(vec3(.08*s.spec),s.albedo,s.metal),F=F0+(1.-F0)*pow(1.-vh,5.);
  float l=max(nl,0.);vec3 sp=F*D(nh,a)*.25/((l*(1.-k)+k)*(nv*(1.-k)+k));
  float shD=mix(sh,1.,s.sss*.18);
  return C*((s.albedo*(1.-s.metal)*(dif*shD+back*mix(1.,sh,.35)))+sp*l*sh);}
vec3 envSpec(vec3 r,float rough){vec3 c=mix(uGround,uSky,smoothstep(-.6-rough,.6+rough,r.y))*uAmb.x;
  float e=.06+rough*.5;float b1=ramp(e,-e,abs(r.x*.8+r.z*.25-.35)-.16)*smoothstep(-.1-e,.35+e,r.y),b2=ramp(e,-e,abs(r.x+.75)-.08)*ramp(e,-e,abs(r.y-.1)-.6);
  return c+(uKeyCol*.8*b1+uRimACol*.6*b2)*uAmb.y/(1.+rough*5.);}
void main(){
  FIn f;f.P=vP;f.V=normalize(uEye-vP);f.N=normalize(vN);if(!gl_FrontFacing)f.N=-f.N;f.L=vL;f.uv=vUV;f.col=vCol;f.icol=vICol;f.dat=vDat;f.z=vZ;
  Surface s;s.albedo=uColor;
#ifdef VCOL
  s.albedo*=vCol.rgb;
#endif
#ifdef ICOL
  s.albedo*=vICol.rgb;
#endif
  s.rough=uMat.x;s.spec=uMat.y;s.sss=uMat.z;s.metal=uMat.w;s.N=f.N;s.sssCol=uSssCol;s.trans=uMat2.w;s.emis=uEmis;s.rim=uMat2.x;s.rimPow=uMat2.y;s.rimCol=uRimCol;s.alpha=uMat2.z;s.ao=1.;
#ifdef SURF
  surface(s,f);if(gone)discard;
#endif
  float A=s.alpha*uFade;
#ifndef BLEND
  /* opaque materials dissolve with a per-sample threshold: the frame average is a true cross-fade. Each thing has a rhythm of its own (Scene.turn), so two half gone things show both */
  if(A<.999){float th=fract(hash12(gl_FragCoord.xy+uOwn.y)+uOwn.x);if(A<=(uOwn.z<0.?1.-th:th))discard;}
#endif
  if(uPass>.5){oCol=vec4(0);return;}
  vec3 N=s.N,V=f.V;float nv=sat(dot(N,V));float sh=shadow(f.P,f.N);
  vec3 c=light(s,N,V,uKeyDir,uKeyCol,sh)+light(s,N,V,uRimADir,uRimACol,1.)+light(s,N,V,uRimBDir,uRimBCol,1.);
  for(int i=0;i<uPtN;i++){vec3 d=uPtP[i].xyz-f.P;float r=uPtP[i].w,q=dot(d,d),at=sat(1.-q*q/(r*r*r*r));c+=light(s,N,V,normalize(d),uPtC[i]*at*at/(1.+8.*q/(r*r)),1.);}
  vec3 amb=mix(uGround,uSky,N.y*.5+.5)*uAmb.x;c+=amb*s.albedo*(1.-s.metal)*s.ao*mix(vec3(1.),.6+.8*s.sssCol,s.sss*.5);
  vec3 F0=mix(vec3(.08*s.spec),s.albedo,s.metal);c+=envSpec(reflect(-V,N),s.rough)*(F0+(max(vec3(1.-s.rough),F0)-F0)*pow(1.-nv,5.))*s.ao;
  float fr=pow(1.-nv,s.rimPow)*s.rim;c+=s.rimCol*fr;c+=s.emis;
  float fd=max(vZ-uFog.y,0.)*uFog.x,fa=(1.-exp(-fd*fd-fd*.35))*uFog.z;vec3 fc=mix(uFogCol,bgBase(-V),uFog.w);
#ifdef ADDITIVE
  oCol=vec4(c*A*(1.-fa),0.);
#elif defined(BLEND)
  c=mix(c,fc,fa);oCol=vec4(c*A,A);
#else
  c=mix(c,fc,fa);oCol=vec4(c,uAoAmt*(1.-fa)*(1.-sat(dot(s.emis,vec3(.33)))));oNd=vec4(normalize(mat3(uView)*N),vZ);
#endif
}`;

export const QUAD_VS = HEAD + `out vec2 uv;void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);uv=p*.5+.5;gl_Position=vec4(p,.9999999,1.);}`;

export const BG_FS = (hook) => HEAD + `in vec2 uv;layout(location=0) out vec4 oCol;layout(location=1) out vec4 oNd;uniform mat4 uInvVP;uniform vec3 uEye;uniform float uTime;uniform vec2 uRes;
${NOISE}${ENV}
${hook || ''}
void main(){vec4 a=uInvVP*vec4(uv*2.-1.,1.,1.);vec3 d=normalize(a.xyz/a.w-uEye);vec3 c=bgBase(d);
  if(uBgP.z>0.){float n=fbm(d*uBgP.w+vec3(0,uTime*.015,0)),m=fbm(d*uBgP.w*2.3+n*1.7+7.);c*=1.+uBgP.z*(n-.5)*2.4;c+=uBgGlow*uBgP.z*pow(sat(m*1.5-.45),2.)*.35;}
#ifdef HOOK
  c=background(c,d,uv);
#endif
  oCol=vec4(c,0.);oNd=vec4(0,0,1,1e5);}`;

export const AO_FS = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D uNd;uniform mat4 uProj;uniform float uRad,uSeed;uniform vec2 uRes;${NOISE}
void main(){vec4 g=texture(uNd,uv);if(g.w>9e4){o=vec4(1);return;}vec2 t=vec2(1./uProj[0][0],1./uProj[1][1]);vec2 q=(uv*2.-1.+vec2(uProj[2][0],uProj[2][1]))*t;vec3 P=vec3(q*g.w,-g.w);
  float h=hash12(gl_FragCoord.xy),ph=6.2831*fract(h+uSeed*.618034),occ=0.;const int K=10;
  for(int i=0;i<K;i++){float r=(float(i)+fract(h*7.+uSeed*.7549))/float(K),a=ph+float(i)*2.39996,z=1.-r;vec3 d=vec3(cos(a)*sqrt(1.-z*z),sin(a)*sqrt(1.-z*z),z);vec3 up=abs(g.y)<.9?vec3(0,1,0):vec3(1,0,0),tx=normalize(cross(up,g.xyz)),ty=cross(g.xyz,tx);
    vec3 S=P+(tx*d.x+ty*d.y+g.xyz*d.z)*uRad*mix(.12,1.,r*r);vec4 c=uProj*vec4(S,1.);vec2 w=c.xy/c.w*.5+.5;float z2=texture(uNd,w).w,dz=-S.z-z2;occ+=step(uRad*.02,dz)*ramp(uRad*2.2,uRad*.4,dz);}
  o=vec4(1.-occ/float(K));}`;

export const COMBINE_FS = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D uCol,uNd,uAo;uniform sampler2DShadow uShadow;uniform mat4 uInvVP,uShadowM;uniform vec3 uEye,uKeyCol,uKeyDir,uAoTint;uniform vec4 uShaft;/* strength, range, noise scale, aniso */uniform float uSeed,uTime;uniform vec2 uRes;${NOISE}
void main(){vec4 c=texture(uCol,uv);float ao=mix(1.,texture(uAo,uv).r,c.a);vec3 col=c.rgb*mix(uAoTint,vec3(1.),ao)*mix(1.,.35+.65*ao,.6);
  if(uShaft.x>0.){vec4 a=uInvVP*vec4(uv*2.-1.,1.,1.);vec3 d=normalize(a.xyz/a.w-uEye);float z=min(texture(uNd,uv).w,uShaft.y);const int K=8;float j=fract(hash12(gl_FragCoord.xy)+uSeed*.618034),s=0.;
    for(int i=0;i<K;i++){float t=(float(i)+j)/float(K)*z;vec3 P=uEye+d*t;vec3 q=(uShadowM*vec4(P,1.)).xyz*.5+.5;float v=any(greaterThan(abs(q-.5),vec3(.5)))?1.:texture(uShadow,vec3(q.xy,q.z-.001));float n=vnoise(P*uShaft.z+vec3(0,uTime*.12,0));s+=v*(.35+1.3*n*n);}
    float mu=dot(d,uKeyDir),g=uShaft.w,ph=(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5)*.25;col+=uKeyCol*s/float(K)*ph*uShaft.x*(z/uShaft.y);}
  o=vec4(col,1.);}`;

// Gap-filling lens blur: each sub-frame already has its own lens position, so this only blurs by the spacing between them.
export const DOF_FS = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D uCol,uNd;uniform vec2 uRes;uniform vec4 uLens;/* coc scale px, focus, fill, max px */uniform float uSeed;${NOISE}
float coc(float z){return min(abs(1.-uLens.y/z)*uLens.x,uLens.w)*uLens.z;}
void main(){vec4 c0=texture(uCol,uv);float z0=texture(uNd,uv).w,r0=coc(z0);vec3 s=c0.rgb;float w=1.;float R=uLens.w*uLens.z;if(R<.75){o=c0;return;}
  float a0=6.2831*fract(hash12(gl_FragCoord.xy)+uSeed*.618034);const int K=14;
  for(int i=0;i<K;i++){float r=sqrt((float(i)+.5)/float(K))*R,a=a0+float(i)*2.39996;vec2 q=uv+vec2(cos(a),sin(a))*r/uRes;float z=texture(uNd,q).w,k=coc(z);if(z>z0)k=min(k,r0*2.);float m=smoothstep(r-1.,r+1.,k);s+=mix(s/w,texture(uCol,q).rgb,m);w+=1.;}
  o=vec4(s/w,1.);}`;

export const ACC_FS = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D uCol;uniform vec4 uMask;/* type, progress, softness, invert */uniform vec4 uMaskC;/* cx,cy,aspect,noise */uniform float uW,uClamp;${NOISE}
void main(){vec3 c=max(texture(uCol,uv).rgb,0.);if(any(isnan(c)))c=vec3(0);float m=max(c.r,max(c.g,c.b));c*=min(1.,uClamp/max(m,1e-4));float w=1.;
  if(uMask.x>.5&&uMask.x<1.5)w=uMask.y;
  else if(uMask.x>1.5){vec2 q=(uv-uMaskC.xy)*vec2(uMaskC.z,1.);float a=atan(q.y,q.x),r=length(q);r+=uMaskC.w*(vnoise(vec3(q*5.,uMask.y*3.))-.5);float R=uMask.y*(2.2+2.*uMask.z+.5*uMaskC.w)-uMask.z-.5*uMaskC.w;w=1.-smoothstep(R-uMask.z,R+uMask.z,r);}
  if(uMask.w>.5)w=1.-w;o=vec4(c*w*uW,w*uW);}`;

export const DOWN_FS = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D uCol;uniform vec2 uPx;uniform float uFirst,uScale,uThresh;
vec3 S(vec2 d){vec3 c=texture(uCol,uv+d*uPx).rgb*uScale;if(uFirst>.5){float m=max(c.r,max(c.g,c.b));c*=smoothstep(uThresh*.4,uThresh*1.8,m);c/=1.+m*.06;}return c;}
void main(){vec3 a=S(vec2(-2,2)),b=S(vec2(0,2)),c=S(vec2(2,2)),d=S(vec2(-2,0)),e=S(vec2(0)),f=S(vec2(2,0)),g=S(vec2(-2,-2)),h=S(vec2(0,-2)),i=S(vec2(2,-2)),j=S(vec2(-1,1)),k=S(vec2(1,1)),l=S(vec2(-1,-1)),m=S(vec2(1,-1));o=vec4(e*.125+(a+c+g+i)*.03125+(b+d+f+h)*.0625+(j+k+l+m)*.125,1);}`;
export const UP_FS = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D uCol;uniform vec2 uPx;uniform float uGain;
void main(){vec3 s=vec3(0);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)s+=texture(uCol,uv+vec2(x,y)*uPx).rgb*float((2-abs(x))*(2-abs(y)));o=vec4(s/16.*uGain,1);}`;

export const FINAL_FS = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D uAcc,uBloom,uOver;uniform float uInv,uBloomAmt,uGrain,uVig,uChroma,uSeed,uHasOver,uExposure,uSatu,uContrast,uFlash;uniform vec3 uTint,uLift;uniform vec2 uRes;${NOISE}
vec3 tone(vec3 c){/* neutral shoulder: keeps saturated colour, compresses only the peaks */float x=min(c.r,min(c.g,c.b)),off=x<.08?x-6.25*x*x:.04;c-=off;float p=max(c.r,max(c.g,c.b));const float s=.74;if(p<s)return c;float d=1.-s,np=1.-d*d/(p+d-s);c*=np/p;float g=1.-1./(.12*(p-np)+1.);return mix(c,vec3(np),g);}
vec3 enc(vec3 c){return mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));}
vec3 A(vec2 q){return texture(uAcc,q).rgb*uInv;}
void main(){vec2 d=uv-.5;float r2=dot(d,d);vec3 c;if(uChroma>0.){vec2 k=d*r2*uChroma;c=vec3(A(uv-k).r,A(uv).g,A(uv+k).b);}else c=A(uv);
  c+=texture(uBloom,uv).rgb*uBloomAmt;c*=uExposure*uTint;c*=1.-uVig*smoothstep(.12,.85,r2*1.9);
  float l=dot(c,vec3(.2126,.7152,.0722));c=max(mix(vec3(l),c,uSatu),0.);c=pow(c/.18,vec3(uContrast))*.18;c+=uLift;c=tone(c);c=mix(c,vec3(1),uFlash);
  vec3 e=enc(sat(c));if(uHasOver>.5){vec4 t=texture(uOver,vec2(uv.x,1.-uv.y));e=e*(1.-t.a)+t.rgb;}
  float g=hash12(gl_FragCoord.xy+fract(uSeed*.7548)*911.)+hash12(gl_FragCoord.yx+fract(uSeed*.5698)*577.)-1.;e+=g*(uGrain*(1.-.6*l)+.5/255.);o=vec4(e,1);}`;
