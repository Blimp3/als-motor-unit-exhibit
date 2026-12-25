// Fine surface detail of the muscle, drawn once into two small textures by our own shader when the scene is built.
// Why not noise in the material? A texture has mipmaps, so detail melts away with distance instead of shimmering, it stores the
// slope next to the height, so bumps need no screen derivatives (those show as 2x2 pixel blocks), and it costs one lookup.
import { HEAD, QUAD_VS } from '../../../engine/shaders.js';
import { texture } from '../../../engine/gl.js';

const SIZE = 1024;
export const STRAND_X = 8;        // length of fibre covered by one tile of the strand texture (it covers one full turn the other way)
export const DOTS = 2.1;          // size of one tile of the cut-face texture, in scene units
const CORDS = 26, DOTN = 60, FIELDN = 11;      // cords of myofibrils around a fibre; myofibrils and fields of myofibrils across a cut tile

const LIB = HEAD + `in vec2 uv;out vec4 o;
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 dir(vec2 c,float s){float t=h1(c+s)*6.28318;return vec2(cos(t),sin(t));}
/* gradient noise that repeats after per cells, about -1..1 */
float gn(vec2 p,vec2 per,float s){vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.),a=mod(i,per),b=mod(i+1.,per);s*=17.3;
  return 1.55*mix(mix(dot(dir(a,s),f),dot(dir(vec2(b.x,a.y),s),f-vec2(1,0)),u.x),mix(dot(dir(vec2(a.x,b.y),s),f-vec2(0,1)),dot(dir(b,s),f-1.),u.x),u.y);}
#define G(sx,sy,s) gn(uv*vec2(sx,sy),vec2(sx,sy),s)
`;
/** Strands along the fibre (u along, v around). r = height: cords of myofibrils and the fine threads they are made of,
 *  b = how far the bands are out of step here, a = slow mottling. */
const STRAND = LIB + `void main(){
  float w=uv.y*${CORDS}.+.80*G(5.,5.,1.)+.30*G(11.,14.,2.),id=mod(floor(w),${CORDS}.),c=abs(fract(w)*2.-1.),deep=.35+.65*h1(vec2(id,4.));
  float h=.52*(1.-deep*pow(c,5.))+.20*G(6.,9.,5.)+.17*(G(14.,150.,3.)*.6+G(24.,300.,4.)*.4)+.18;
  float jit=gn(vec2(uv.x*9.,id*3.+.5),vec2(9.,${CORDS * 3}.),6.),wave=.62*G(12.,5.,7.)+.38*G(26.,13.,8.),mot=.6*G(7.,3.,9.)+.3*G(17.,8.,10.)+.2*G(40.,22.,11.);
  o=vec4(clamp(h,0.,1.),0,.5+.5*clamp(.72*wave+.42*jit,-1.,1.),.5+.5*clamp(mot*1.2,-1.,1.));}`;
/** The cut end. r = height of the myofibril dots (0 in the gaps), a = tone: each dot and each field a little different. */
const DOT = LIB + `
vec3 cells(vec2 p,float n,float s){vec2 i=floor(p),f=p-i;float a=9.,b=9.,id=0.;for(int k=0;k<9;k++){vec2 g=vec2(k%3,k/3)-1.,c=mod(i+g,vec2(n)),r=g+.5+.66*(vec2(h1(c+s),h1(c+s+57.3))-.5)-f;float d=dot(r,r);if(d<a){b=a;a=d;id=h1(c+s+11.7);}else if(d<b)b=d;}return vec3(sqrt(a),sqrt(b),id);}
void main(){vec2 q=uv+.012*vec2(G(9.,9.,1.),G(9.,9.,2.));vec3 a=cells(q*${DOTN}.,${DOTN}.,3.),b=cells((q+.006*vec2(G(21.,21.,5.),G(21.,21.,6.)))*${FIELDN}.,${FIELDN}.,91.);
  float dome=smoothstep(.0,.42,a.y-a.x)*(1.-.45*a.x),field=smoothstep(.0,.15,b.y-b.x);o=vec4(dome*(.30+.70*field)*(.80+.20*a.z),0,0,.25+.40*a.z+.35*b.z);}`;
/** Adds the slope: strands -> (height, slope around, step, mottling); dots -> (height, tone, slope x, slope y). */
const SLOPE = HEAD + `out vec4 o;uniform sampler2D uSrc;uniform float uDots;
float H(ivec2 p){return texelFetch(uSrc,(p+${SIZE})%${SIZE},0).r;}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec4 c=texelFetch(uSrc,p,0);vec2 d=vec2(H(p+ivec2(1,0))-H(p-ivec2(1,0)),H(p+ivec2(0,1))-H(p-ivec2(0,1)))*.5;
  o=uDots>.5?vec4(c.r,c.a,.5+d*3.):vec4(c.r,clamp(.5+d.y*5.,0.,1.),c.b,c.a);}`;
export const STRAND_K = SIZE / 5, DOT_K = SIZE / 3;           // stored slope -> real slope per tile

/** Draws both textures. Returns { strands, dots } to be used as sampler uniforms. */
export function bakeDetail(E) {
  const gl = E.gl, aniso = gl.getExtension('EXT_texture_filter_anisotropic'), fbo = gl.createFramebuffer(), tmp = texture(gl, SIZE, SIZE, { filter: gl.NEAREST });
  const draw = (p, tex) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.viewport(0, 0, SIZE, SIZE); for (const s of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE]) gl.disable(s); gl.bindVertexArray(E.quad); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const bake = (fs, label, dots) => {
    draw(E.program(QUAD_VS, fs, label).use(), tmp.tex);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, Math.log2(SIZE) + 1, gl.RGBA8, SIZE, SIZE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.REPEAT); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 6);
    draw(E.program(QUAD_VS, SLOPE, 'bake slope').use().setAll({ uSrc: tmp, uDots: dots }), tex); gl.bindTexture(gl.TEXTURE_2D, tex); gl.generateMipmap(gl.TEXTURE_2D); return { tex };
  };
  const out = { strands: bake(STRAND, 'bake strands', 0), dots: bake(DOT, 'bake dots', 1) }; gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fbo); gl.deleteTexture(tmp.tex); return out;
}
