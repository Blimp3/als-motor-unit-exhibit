// Neuron scene: shader pieces shared by many materials.

/** Slow drift of the tree, identical to sway() in layout.js. */
export const SWAY = `
vec3 sway(vec3 p,float t){float d=length(p),a=.15*smoothstep(1.3,7.5,d),b=.012*sin(t*1.05+p.x*1.3)*exp(-max(0.,d-1.4)*1.2)/max(d,1e-3);
  return p+a*vec3(sin(p.y*.55+t*.52+p.z*.3)+.5*sin(p.z*.9-t*.71),sin(p.x*.5+t*.44+1.3)+.5*sin(p.z*.8+t*.63),sin(p.y*.6-t*.39+2.1)+.5*sin(p.x*.7+t*.57))+p*b;}
`;

/** Gold sparks that run inwards. Each spark picks one path of forks from a tip to the cell body, so it never splits or jumps.
 *  s = distance from the body, id = (tree, path code, path depth, kind), rate 0..1 = how many run. Sharp head, long soft tail;
 *  soft 0..1 = rounder head and shorter tail, for thick branches. */
export const SPARK = `
float spark(float s,vec4 id,float t,float rate,float soft){
  float g=0.; if(rate<=0.)return 0.;
  for(int q=0;q<4;q++){float fq=float(q),L=3.3+.7*fq,v=2.5+.45*fq,x=(s+v*t)/L+hash11(id.x*7.31+fq*3.17)*9.,c=floor(x),d=(x-c-.42)*L,h=hash11(c*1.373+id.x*17.1+fq*5.31);
    float on=smoothstep(h,h+.12,rate*1.13); if(on<=0.)continue;
    float bits=floor(hash11(c*2.917+id.x*11.3+fq*1.7)*64.),m=exp2(id.z); if(abs(mod(bits,m)-id.y)>.5)continue;
    g+=on*(d<0.?exp(-d*d*mix(90.,26.,soft)):(.58*exp(-d*d*mix(6.,11.,soft))+.42*exp(-d*mix(1.7,2.6,soft))))*(1.-smoothstep(mix(1.2,.7,soft),mix(2.1,1.5,soft),d));}
  return g;}
`;

/** One colour for the electrical message at every strength: ember, amber, gold, then nearly white. m = 0 .. about 2.
 *  Brightness starts gently, so the edge of the light is always soft. */
export const GOLD = `
vec3 goldLight(float m){vec3 c=mix(vec3(.62,.10,.004),vec3(1.,.40,.018),smoothstep(0.,.42,m));c=mix(c,vec3(1.,.62,.075),smoothstep(.3,1.,m));c=mix(c,vec3(1.,.86,.46),smoothstep(.95,2.1,m));return c*(.42*smoothstep(0.,.50,m)+.78*m*m);}
`;

/** The window in the membrane: 1 = open. L = rest position. The opening grows from its middle as uOpen rises, so only a narrow lip is ever half there.
 *  It widens when the camera is inside (uIn), so its edge leaves the picture. */
export const WINDOW = (dir, c) => `
float windowAt(vec3 L){vec3 q=normalize(L*vec3(1.,1.,1.));float n=vnoise(L*1.9+4.)*.42+vnoise(L*5.3)*.12+vnoise(L*13.)*.04-.29,w=(dot(q,vec3(${dir.map(v => v.toFixed(4)).join(',')}))+n+uIn*.30-${c[0].toFixed(3)})/${(c[1] - c[0]).toFixed(3)},at=mix(2.75+uIn,.50,uOpen);return step(.001,uOpen)*smoothstep(at-.24,at+.24,w)*step(.2-uIn*.1,dot(L,vec3(${dir.map(v => v.toFixed(4)).join(',')})));}
`;

/** See-through solids. The pattern puts its error into the finest grain (no blotches), and each layer gets its own rhythm (k = 1, 2, 3, 5 or 7), so
 *  two layers behind each other do not cancel. The rhythms are chosen so that any two of them fill the unit square evenly; small multiples would not. */
export const VEIL = `
void veil(float a,float k){if(a>=.995)return;float r=k<1.5?1.:k<2.5?12.:k<3.5?19.:k<5.5?40.:27.;vec2 p=floor(gl_FragCoord.xy)+k*vec2(41.,17.);float h=fract(dot(p,vec2(.7548776662,.5698402910))+.13*hash12(p));if(a<=fract(h+uStoch*r))discard;}
`;

/** Value noise on a tilted lattice: its cells never line up with the axon or the picture. */
export const TILT = `
float tnoise(vec3 p){return vnoise(mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64)*p);}
float snoise2(vec3 p){return .5*(tnoise(p)+vnoise(p*1.09+3.7));}   /* two lattices at once: no square shapes left */
`;

/** 1 while a pattern of this frequency is larger than a few pixels, 0 when it would only flicker. Multiply fine relief with it. */
export const DETAIL = `
float seen(vec3 L,float freq){return 1.-smoothstep(.10,.42,freq*length(fwidth(L)));}
/* distance in world units to the line where noise v crosses one half; px = size of a pixel. Lines keep one width, wherever the noise is flat or steep */
float vein(float v,float px){return abs(v-.5)*px/max(fwidth(v),px*.45);}
`;

/** Fine processes never get thinner than about a pixel: they are widened and made see-through by the same amount, so they stay soft instead of flickering.
 *  Vertex stage. Returns how much of the pixel is covered; give it to veil(). r = radius in world units. */
export const FINE = `
uniform vec2 uRes;
float fine(inout vec3 p,vec3 n,float r){if(uPass>.5)return 1.;float w=1.1*distance(p,uEye)/(uProj[1][1]*uRes.y);p+=n*max(0.,w-r);return min(1.,r/w);}
`;

/** Neighbours step back while one thing is being followed (uCalm 0..1): less light, less shine, and their own hue sinks towards the deep blue of the cell. Darker and
 *  deeper, never grey. Call it last in surface(); k = how much this material takes part. With uCalm = 0 nothing changes. The material needs the uniform uCalm. */
export const CALM = `
void calm(inout Surface s,float k){float c=sat(uCalm*k);if(c<=0.)return;float l=dot(s.albedo,vec3(.3,.5,.2));vec3 deep=mix(s.albedo*(.18+.42*s.albedo),vec3(.030,.052,.27)*(.35+1.3*l),.42);
  s.albedo=mix(s.albedo,deep,c);s.sssCol=mix(s.sssCol,s.sssCol*vec3(.35,.4,.75),c);s.emis*=1.-.82*c;s.rim*=1.-.66*c;s.rimCol=mix(s.rimCol,s.rimCol*vec3(.5,.6,1.),c);s.spec*=1.-.8*c;s.rough=mix(s.rough,max(s.rough,.68),c);s.trans*=1.-.5*c;}
`;

/** The air around the cell: what the backdrop and everything that fades into it have in common. A rose glow behind the cell, a cool blue depth on the right that
 *  takes over as the camera travels down the axon, an ember low down, violet above, all in slow wide folds: haze, not clouds. The world of illness keeps its own air.
 *  c = the engine's gradient, d = direction of view. */
export const AIR = `
vec3 air(vec3 c,vec3 d){
  float g=max(dot(d,normalize(uBgGlowDir)),0.),ill=sat((uBgGlow.b-uBgGlow.r+.54)*1.12),k=smoothstep(1.,11.,uEye.x);vec3 e=d+vec3(uTime*.004,0.,0.);
  float w0=vnoise(e*vec3(2.1,3.6,2.1)+vec3(2.,5.,1.)),w1=vnoise(e*vec3(4.6,8.,4.6)+w0*1.6+9.),w=.66*w0+.34*w1,cool=smoothstep(-.05,.95,d.x*1.5+(w-.5)*1.1+k*.75)*(1.-ill),low=ramp(.02,-.34,d.y+(w1-.5)*.22),up=smoothstep(.02,.40,d.y+(w-.5)*.3);
  vec3 blue=mix(vec3(.010,.014,.100),vec3(.014,.085,.215),smoothstep(.25,.85,w))+vec3(.010,.125,.150)*smoothstep(.52,.95,w+.25*(w1-.5))+vec3(.085,.010,.150)*ramp(.55,.12,w1);
  c=mix(c,blue*(1.-.45*up),cool*.88);c+=vec3(.42,.105,.020)*low*(.25+.6*w1)*(1.-.8*cool)*(1.-ill)*.45+vec3(.13,.04,.36)*up*(.2+.6*w0)*(1.-ill)*.4;
  return c;}
`;
/** Put this first in a surface() hook: the material then fades into air() instead of the engine's plain gradient. */
export const FADE = AIR + `
vec3 airBehind(vec3 d){float g=max(dot(d,normalize(uBgGlowDir)),0.);vec3 c=mix(mix(uBgTop,uBgMid,.3)*vec3(.49,.49,.73),bgBase(d),sat(.22+.75*pow(g,5.)));return air(c+uBgGlow*vec3(1.,.66,.80)*(.17*pow(g,10.)+.03*pow(g,3.)),d);}
#define bgBase airBehind
`;
