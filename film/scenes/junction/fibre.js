// The muscle side: the great striated fibre with its nuclei, the folded gutters under each contact, what the cut-away shows below,
// neighbouring fibres, capillaries and connective threads.
import { plane, tube, sphere, ico, lathe, instances, merge, paint, displace, computeNormals } from '../../../engine/geo.js';
import { meshField } from '../../../engine/sdf.js';
import { rgb, rng, noise3, curve, quat, clamp, lerp, smooth, mad, add, mul, norm, cross } from '../../../engine/math.js';
import { C } from '../../palette.js';
import { R, CUT, CONTACTS, GUTTER, GLSL, bend, up, rim, gutter, heroGutter, folds, shallowFolds } from './layout.js';

const SARC = 1.12;               // length of one sarcomere (one light and one dark band)
// Muscle nuclei just under the membrane: x, w, half length, half width, turn. The three near the middle belong to the endplate.
const NUCLEI = [[-2.6, 2.6, 2.6, 1.05, 0.15], [2.7, 5.6, 2.7, 1.0, -0.1], [-6.6, -4.2, 2.5, 1.0, 0.12], [12.6, 1.9, 2.9, 1.05, 0.05], [-14.2, 3.2, 2.9, 1.1, -0.06], [9.6, -6.6, 2.7, 1.05, 0.1], [-19, -5, 3, 1.1, 0], [21, -3, 3, 1.1, 0.04], [-11.5, 9.3, 2.8, 1, 0.1], [6.5, 10.5, 2.9, 1.05, -0.05], [18.5, 8.4, 3, 1.1, 0], [-24, 7, 3, 1.1, 0], [29, 4, 3, 1.1, 0]];

/** The skin of a muscle fibre. uFib: axis height, axis z, radius, phase. */
export const MUSCLE_GLSL = `
vec3 fibCoord(vec3 P){vec2 q=vec2(P.y-uFib.x,P.z-uFib.y);return vec3(P.x,length(q)-uFib.z,atan(q.y,q.x)*uFib.z);}
/* light and dark bands: 0 = middle of the dark band, 1 = light band; z line in .y */
vec2 bands(float x,float row){float s=fract((x+row)/${SARC.toFixed(2)});float d=abs(s-.5)*2.;return vec2(smoothstep(.42,.70,d),smoothstep(.90,.97,d));}
/* the muscle's own electrical wave: a gold ring that starts under the contacts and runs along the fibre */
float wave(vec3 u,float f){if(f<=0.||f>=1.)return 0.;float d=length(vec2(u.x*.92,u.z*.62)),q=clamp(f/.16,0.,1.),front=3.2*q*q*(3.-2.*q)-1.3*(1.-smoothstep(0.,.03,f))+72.*pow(clamp((f-.13)/.87,0.,1.),1.35),w=.55+front*.045,k=(front-d)/w;return (k<0.?exp(-k*k*3.):.80*exp(-k*k*.5)+.20*exp(-k*.30))*(1.-smoothstep(.8,1.,f));}
`;
/** A second, smooth highlight that ignores the fine relief: living tissue is always wet. Fragment shader only. */
export const WET_GLSL = `
vec3 wet(vec3 N,vec3 V,float gloss,float k){vec3 a=normalize(uKeyDir+V),b=normalize(uRimADir+V);float f=.05+.95*pow(1.-sat(dot(N,V)),5.),n=(gloss+8.)*.04;
  return k*f*n*(uKeyCol*pow(sat(dot(N,a)),gloss)*sat(dot(N,uKeyDir)*4.)+uRimACol*pow(sat(dot(N,b)),gloss)*sat(dot(N,uRimADir)*4.));}
`;
const MUSCLE_SURF = () => `
${GLSL}${MUSCLE_GLSL}${WET_GLSL}
void surface(inout Surface s,FIn f){
  float keep=uFib.w>.5?cutKeep(f.P,uCut):1.;if(keep<=0.)discard;s.alpha*=keep;   /* discard, not return: the engine throws the pixel away after this function, so its neighbours still have its derivatives */
  vec3 u=fibCoord(uFib.w>.5?f.L:f.P);   /* the fibre itself uses rest coordinates: its bands move closer together when it contracts */
  float depth=f.col.g,inG=f.col.b,nuc=f.col.a-1.;
  float big=fbm(vec3(u.x*.13,u.z*.22,3.)),fine=vnoise(vec3(u.x*.55,u.z*8.5,1.)),pits=vnoise(vec3(u.x*8.,u.z*8.,2.));
  /* myofibrils: long round columns just under the membrane, each a little out of step with its neighbour */
  float col0=u.z*3.9+big*2.4+.8*vnoise(vec3(u.x*.22,u.z*.5,5.)),fid=floor(col0),ed=abs(fract(col0)-.5)*2.,hid=hash11(fid),aa=1.-smoothstep(.20,.60,fwidth(col0));   /* aa: the columns melt together before they get thinner than a pixel */
  float afar=smoothstep(7.,20.,f.z),row=(hid-.5)*.17*aa*(1.-.75*afar)+(big-.5)*1.3;vec2 b=bands(u.x,row);
  float calm=1.-inG*.9,groove=smoothstep(.60,1.,ed)*calm*(.35+.65*hash11(fid+31.))*aa*(1.-.62*afar),body=mix(.78,sqrt(max(1.-ed*ed,0.)),aa);
  vec3 deep=${v3('muscleDeep')},red=${v3('muscle')},pale=${v3('muscleBand')};
  /* dark band: wine to crimson. light band: warm coral that lets light through. z line: a fine pale seam */
  vec3 dark=mix(deep*.62,red*vec3(.86,.42,.62),.20+.55*fine*body+.25*hid),light=mix(red*vec3(1.,.80,.72),pale,.18+.5*fine*body);
  float veil=.30+.70*smoothstep(.30,.62,vnoise(vec3(u.x*.35+9.,u.z*.55,8.)));   /* the membrane over them is clear in places and milky in others */
  vec3 c=mix(dark,light,b.x*calm*veil*.85);c=mix(c,pale*1.05,b.y*.50*calm*body*veil);c=mix(c,deep*vec3(.38,.25,.80),groove*.70*veil);
  c=mix(c,c*vec3(1.12,.55,.35)+vec3(.05,.01,0.),smoothstep(.50,.78,big)*.55);c=mix(c,c*vec3(.72,.50,1.15),ramp(.48,.24,big)*.6);
  /* mitochondria in pairs beside the z lines, glimpsed between the columns */
  float sx=(u.x+row)/${SARC.toFixed(2)},mx=abs(abs(fract(sx)-.5)-.39)*${(SARC / 0.11).toFixed(2)},mt=ramp(1.,.35,length(vec2(mx,(1.-ed)*3.2)))*step(.45,hash12(vec2(floor(sx+.5),floor(col0+.5))))*calm*aa;c=mix(c,vec3(1.,.42,.12),mt*.6*veil);
  float h=(.30*b.x*body+.42*body*(1.-.6*afar)-.10*b.y)*calm+.20*fine+.12*pits+.25*big+.18*mt;
  s.trans=.25;float wetK=1.;
  if(uFib.w>.5){
    /* nuclei: indigo cushions pressed against the membrane from inside, the columns part around them */
    if(nuc>0.){float ch=fbm(vec3(u.x*1.9,u.z*2.6,4.)),gr=vnoise(f.P*15.),m=smoothstep(.0,.42,nuc),dome=sqrt(nuc);vec3 nc=mix(vec3(.05,.015,.20),${v3('nucleus')}*.62,dome);nc=mix(nc,vec3(.36,.20,1.),smoothstep(.40,.75,ch)*.55*dome);nc*=.84+.32*gr;
      nc=mix(nc,${v3('nucleolus')}*.6,smoothstep(.90,.99,nuc+.03*ch)*.75);c=mix(c,mix(nc,c,.10*b.x+.25*groove*(1.-nuc)),m*.95);h=mix(h,ch*.35+gr*.05+.12*body,m*.85);s.sssCol=mix(s.sssCol,vec3(.40,.10,1.),m);s.trans=.4;}
    /* membrane inside the gutters: rosier, with violet shade down in the folds */
    vec3 g=mix(vec3(.62,.05,.22),vec3(.96,.24,.32),f.col.r*.8);g=mix(g,vec3(1.,.52,.42),smoothstep(.55,.8,big+.25*pits)*.5);c=mix(c,g*(.80+.35*pits),inG*.85);c=mix(c,vec3(.16,.01,.26),depth*.92);
    s.sssCol=mix(s.sssCol,vec3(.55,.03,.55),depth);wetK=1.-.8*depth;
    /* close up the membrane is a carpet of packed lipid heads with small proteins among them */
    vec3 w=unroll(f.P);vec2 hp=(w.xz+vec2(0.,w.y))*130.,wh=fwidth(hp);if(f.z<3.2){float near=ramp(3.2,1.1,f.z);near*=ramp(.34,.12,length(wh));if(near>.01){float raft=vnoise(f.P*9.);vec4 hx=hexCell(hp+vec2(vnoise(f.P*18.),vnoise(f.P*21.+7.))*2.6);float hb=hash12(hx.zw),bead=ramp(.34+.22*fract(hb*37.),.06,length(hx.xy));near*=.35+.65*smoothstep(.30,.60,raft);c*=mix(1.,.58+(.45+.40*fract(hb*13.))*bead,near*.28);c=mix(c,vec3(1.,.78,.62),near*step(.975,hb)*bead*.35);h=mix(h,pits*.4+bead*.015,near);}}
    /* a carpet of receptors on the crests of the contacts seen from afar */
    vec3 q=vec3(u.x,u.z,0.)*11.;vec2 wq=fwidth(q.xy);if(uCarpet>0.&&f.col.r>.02){vec3 wo=worley(q);float fw=smoothstep(.30,.85,length(wq)),dotm=mix(ramp(.46,.30,wo.x),.42,fw)*smoothstep(.05,.35,f.col.r),dim=uFaint;float alive=mix(step(wo.z,1.-.45*dim),1.-.45*dim,fw);
      vec3 rc=mix(${v3('receptor')},${v3('receptorOpen')}*1.25,uOpen*step(wo.z,.72));rc=mix(rc,vec3(.16,.18,.42),dim*.75);c=mix(c,rc,dotm*alive*.95);s.emis+=rc*dotm*alive*(.16+.9*uOpen)*(1.-dim*.8);h+=dotm*alive*.8;}
    s.emis+=vec3(.22,.01,.20)*depth*.22*(1.-uIll);if(uCarpet<.5)s.emis+=vec3(.05,.45,.75)*uOpen*f.col.r*(.22+.12*sin(uFire*40.+f.P.x*7.));
  }
  c=mix(c,mix(vec3(dot(c,vec3(.32,.48,.2)))*vec3(.95,.55,.95),c,.55)*.80,uIll*.85);
  s.albedo=c;s.N=bump(s.N,f.P,h,.095*uBump);s.rough=.36+.20*fine+.12*uIll;s.spec=.55;
  s.rim=.26*(1.-.4*uIll);s.rimPow=3.4;s.rimCol=mix(vec3(1.,.36,.52),vec3(.62,.50,1.),.35+.4*uIll);s.ao=1.-.6*depth-.25*groove;
  s.emis+=wet(normalize(mix(f.N,s.N,.45*(1.-.75*afar))),f.V,70.,.55*wetK*(1.-.35*uIll));
  /* the wave, broken up by the bands so it reads as thousands of small gates opening one after another */
  if(uFib.w>.5){float e=cutRim(f.P,uCut);s.emis+=vec3(1.,.34,.22)*e*1.1;}   /* the glowing lip of the cut-away window */
  float w=uFib.w>.5?wave(u,uFire):0.;if(w>.002){float gate=smoothstep(.55,.95,abs(fract((u.x+row)/${SARC.toFixed(2)}*2.)-.5)*2.),vn=veins(vec3(u.x*.55,u.z*1.5,uFire*3.));vec3 gold=${v3('signal')};
    float w2=w*w;s.albedo=mix(s.albedo,vec3(.62,.20,.004),sat(w*1.6)*.90);s.rim*=1.-.8*sat(w*1.5);
    s.emis+=vec3(1.,.44,.020)*(w*.05+w2*(.16+.42*gate*body)*mix(.35,1.,smoothstep(1.5,6.,f.z))+1.15*vn*w*(.15+w)+.45*depth*w)+vec3(1.,.70,.16)*pow(w,10.)*(.25+gate)*.85*smoothstep(2.,7.,f.z);}
}`;
function v3(k, g = 1) { return `vec3(${rgb(C[k], g).map(v => v.toFixed(4)).join(',')})`; }
export { v3 };

export function buildFibre(E) {
  const nodes = [], uni = { uFib: [-R, 0, R, 1], uCut: 0, uFire: 0, uOpen: 0, uFaint: 0, uIll: 0, uCarpet: 0, uBump: 1 };
  const muscle = E.material({ name: 'muscle', color: C.muscle, sss: 0.45, sssColor: '#e0123f', trans: 0.2, rough: 0.42, rim: 0.5, rimColor: '#ffb0c4', surf: MUSCLE_SURF(), uniforms: uni });

  // ---- the fibre: a cylinder grid, finer near the contacts -------------------------------------
  const nucBump = (x, w) => { let m = 0; for (const [cx, cw, a, b, t] of NUCLEI) { const dx = x - cx, dw = w - cw; if (Math.abs(dx) > 4 || Math.abs(dw) > 3) continue; const p = (dx * Math.cos(t) + dw * Math.sin(t)) / a, q = (dw * Math.cos(t) - dx * Math.sin(t)) / b, r = p * p + q * q; if (r < 1) m = Math.max(m, 1 - r); } return m; };
  const NX = 260, NW = 190, skin = plane(1, 1, NX, NW), S = u => Math.sign(u) * (16 * Math.abs(u) + 34 * Math.abs(u) ** 3), T = u => Math.sign(u) * (13 * Math.abs(u) + 15.5 * Math.abs(u) ** 3);
  const near = (x, w) => { let e = 9; for (let i = 0; i < CONTACTS.length; i++) e = Math.min(e, rim(i, x, w)); return e; };
  for (let i = 0; i < skin.pos.length / 3; i++) {
    const x = S(skin.pos[i * 3] * 2), w = T(skin.pos[i * 3 + 2] * 2), e = near(x, w), n = nucBump(x, w), soft = smooth(1.1, 2.0, e);
    const h = gutter(x, w) + 0.42 * Math.sqrt(n) * (0.6 + 0.4 * n) + soft * (0.16 * noise3(x * 0.22, w * 0.3, 2) + 0.05 * noise3(x * 0.8, w * 0.9, 5)) - 0.12 * (1 - smooth(1.2, 1.32, e));     // sink a little below the fine patches
    skin.pos.set(bend(x, h, w), i * 3); skin.col.set([0, 0, 0, 1 + n], i * 4);
  }
  computeNormals(skin);
  // open the skin under every contact: the fine patches take over there, and their grooves must stay empty
  { const open = new Uint8Array(skin.pos.length / 3), keep = []; for (let i = 0; i < open.length; i++) { const x = skin.pos[i * 3], w = Math.atan2(skin.pos[i * 3 + 2], skin.pos[i * 3 + 1] + R) * R; open[i] = near(x, w) < 1.18 ? 1 : 0; } for (let k = 0; k < skin.idx.length; k += 3) if (!(open[skin.idx[k]] && open[skin.idx[k + 1]] && open[skin.idx[k + 2]])) keep.push(skin.idx[k], skin.idx[k + 1], skin.idx[k + 2]); skin.idx = new Uint32Array(keep); }
  const fibre = E.mesh(skin, muscle); nodes.push(fibre);

  // ---- gutters: one finely modelled patch under each contact -----------------------------------
  const patches = [], EDGE = 1.36;
  for (let i = 1; i < CONTACTS.length; i++) {
    const c = CONTACTS[i], n = 104, half = 2.35, g = plane(half * 2, half * 2, n, n), keep = [];
    for (let k = 0; k < g.pos.length / 3; k++) { const x = c.x + g.pos[k * 3], w = c.w + g.pos[k * 3 + 2], q = shallowFolds(i, x, w), e = rim(i, x, w), h = q.h + 0.012 - 0.3 * smooth(1.26, 1.5, e); g.pos.set(bend(x, h, w), k * 3); g.col.set([q.crest * (1 - smooth(0.78, 0.98, e)), clamp((gutter(x, w) - q.h) / 0.34), 1 - smooth(1.0, 1.3, e), 1], k * 4); keep.push(e < EDGE + 0.12); }
    const idx = []; for (let k = 0; k < g.idx.length; k += 3) if (keep[g.idx[k]] && keep[g.idx[k + 1]] && keep[g.idx[k + 2]]) idx.push(g.idx[k], g.idx[k + 1], g.idx[k + 2]); g.idx = new Uint32Array(idx);
    computeNormals(g); const m = E.mesh(g, muscle, { uniforms: { uCarpet: 1 } }); patches.push(m); nodes.push(m);
  }
  // The hero's folds are real folds: a solid modelled as a distance field, deep enough to look into.
  const heroGeo = cell => { const hero = meshField((x, h, w) => { const e = rim(0, x, w); return Math.max(folds(x, h, w, e), (e - EDGE) * 1.2, -1.95 - h); }, [[-2.75, -2.0, -2.5], [2.75, 0.2, 2.5]], cell, { slack: 1.5 });
  for (let i = 0; i < hero.pos.length; i += 3) {
    const x = hero.pos[i], h = hero.pos[i + 1], w = hero.pos[i + 2], a = w / R, ny = hero.nrm[i + 1], nz = hero.nrm[i + 2], e = rim(0, x, w), g = heroGutter(x, w), d = clamp((g - h) / 0.85);
    hero.pos.set(bend(x, h + 0.012 - 0.3 * smooth(1.26, 1.5, e), w), i); hero.nrm[i + 1] = ny * Math.cos(a) - nz * Math.sin(a); hero.nrm[i + 2] = nz * Math.cos(a) + ny * Math.sin(a);
    hero.col.set([clamp(ny * 1.4 - 0.3) * (1 - smooth(0.03, 0.12, g - h)) * (1 - smooth(0.95, 1.1, e)), smooth(0.02, 1, d), 1 - smooth(1.0, 1.3, e), 1], i / 3 * 4);
  } return hero; };
  const heroPatch = E.mesh(heroGeo(0.031), muscle, { uniforms: { uBump: 0.35 } }), heroFar = E.mesh(heroGeo(0.052), muscle, { uniforms: { uBump: 0.35 } }); nodes.push(heroPatch, heroFar);

  // ---- what the cut-away shows: the cut face, then the working parts of the muscle below it ---------
  const below = [], uCutaway = { uCut: 0, uFire: 0, uIll: 0, uT: 0, uOpen: 0, uGate: 0, uFib: uni.uFib };
  const X0 = -13, X1 = 13, xs = [], ys = []; for (let x = X0; x < -2.9; x += 0.12) xs.push(x); for (let x = -2.9; x < 2.9; x += 0.0215) xs.push(x); for (let x = 2.9; x <= X1; x += 0.12) xs.push(x); for (let y = 0.36; y > -2.1; y -= 0.0215) ys.push(y); ys.push(-2.3, -2.5);
  const face = plane(1, 1, xs.length - 1, ys.length - 1), shal = CONTACTS.map((c, i) => i).filter(i => i && Math.abs(CONTACTS[i].w - CUT) < 2);
  for (let j = 0, k = 0; j < ys.length; j++) for (let i = 0; i < xs.length; i++, k++) { const x = xs[i], y = ys[j], rr = Math.sqrt((y + R) ** 2 + CUT * CUT), h = rr - R, w = Math.asin(CUT / rr) * R; let d = Math.abs(x) < 2.9 ? folds(x, h - 0.012, w) : h - gutter(x, w) - 0.012; for (const q of shal) if (rim(q, x, w) < 1.2) d = h - shallowFolds(q, x, w).h - 0.012; face.pos.set([x, y, CUT + 0.001], k * 3); face.nrm.set([0, 0, 1], k * 3); face.uv.set([x, y], k * 2); face.col.set([d, 0, 0, 1], k * 4); }
  { const keep = [], D = i => face.col[i * 4]; for (let k = 0; k < face.idx.length; k += 3) if (Math.min(D(face.idx[k]), D(face.idx[k + 1]), D(face.idx[k + 2])) < 0.004) keep.push(face.idx[k], face.idx[k + 1], face.idx[k + 2]); face.idx = new Uint32Array(keep); }   // the open gap would only be thrown away pixel by pixel
  const FACE_SURF = `${GLSL}${MUSCLE_GLSL}
void surface(inout Surface s,FIn f){float d=-f.col.r;vec3 P=f.P;float x=P.x,y=P.y;vec2 gd=vec2(dFdx(d),dFdy(d));if(d<0.||uCut<.01)discard;
  float open=step(.01,uCut),edge=fbm(vec3(x*.9,y*1.4,2.)),floorY=-1.78-.55*(edge-.5)*2.;s.alpha=open*step(0.,d)*smoothstep(floorY-.10,floorY+.10,y+.06*vnoise(P*14.));
  float n=vnoise(P*5.),g=fbm(P*34.),g2=vnoise(P*110.),big=fbm(P*1.5),deepY=ramp(-.55,-1.8,y);vec3 w1=worley(vec3(x*17.,y*17.,1.));
  /* cytoplasm: wine red, lit from the gap above, with fine filaments running along the fibre */
  vec3 c=mix(vec3(.30,.01,.10),vec3(.86,.10,.15),.10+.55*n+.35*big);c=mix(c,vec3(.17,.0,.13),deepY*.75);float fil=ramp(.35,.0,abs(sin(y*58.+n*7.+big*6.+x*1.5)))*ramp(-.9,-1.3,y);c=mix(c,vec3(1.,.36,.30),fil*.35*g);
  float run0=x;
  /* away from the folds: bundles of filaments with their Z lines, and mitochondria cut across */
  float away=smoothstep(1.75,2.25,abs(x)+.25*(big-.5))*smoothstep(.06,.22,d);if(away>.01){float row=.5+.5*sin(y*46.+big*7.+n*1.6),fine1=.5+.5*sin(y*210.+n*9.),zl=ramp(.045,.0,abs(fract(x/1.12+.03*n)-.5)*1.12),ab=smoothstep(.16,.24,abs(fract(x/1.12)-.5)*1.12);
    vec3 fc=mix(vec3(.30,.0,.10),mix(vec3(.80,.05,.13),vec3(1.,.27,.22),fine1*.6),smoothstep(.10,.55,row));fc*=mix(1.18,.80,ab);fc=mix(fc,vec3(1.,.62,.50),zl*row*.75);c=mix(c,fc,away*.80);
    vec3 wm=worley(vec3(x*2.3,y*5.4,4.));float md=.40-wm.x,mt=smoothstep(0.,.03,md)*step(.42,wm.z)*away,cr=smoothstep(.35,.75,abs(sin(x*74.+n*6.+wm.z*30.)))*smoothstep(.07,.10,md),sk=ramp(.035,.012,abs(md-.03));
    c=mix(c,mix(mix(vec3(.62,.09,.05),vec3(1.,.36,.10),cr),vec3(1.,.70,.36),sk),mt);s.emis+=vec3(1.,.30,.06)*mt*(.10+.18*sk)*(1.-uIll);}
  /* protein scaffold packed under the receptors on each crest: violet, dense, fading inwards */
  float crest=ramp(.26,.03,abs(d-.055))*smoothstep(-.84,-.56,y)*(1.-smoothstep(1.4,1.75,abs(x)));float strut=ramp(.30,.0,abs(sin(run0*230.+g*5.)))*smoothstep(.05,.075,d);c=mix(c,mix(vec3(.05,.005,.22),vec3(.24,.10,.78),smoothstep(.36,.64,g)+.35*strut),crest*.80);
  float gran=smoothstep(.66,.82,g2)*(1.-crest),body=ramp(.34,.12,w1.x)*step(.62,w1.z)*step(.10,d);   /* grains and soft round bodies */
  c=mix(c,vec3(1.,.42,.22),gran*.30);c=mix(c,mix(vec3(.55,.03,.24),vec3(1.,.46,.40),ramp(.30,.10,w1.x)),body*.45);
  /* the membrane seen edge-on: two rows of round lipid heads with their tails between */
  float px=fwidth(d)*.7,run=(abs(dFdx(d)*dFdy(y)-dFdy(d)*dFdx(y))>abs(dFdx(d)*dFdy(x)-dFdy(d)*dFdx(x))?y:x)/.0092,q=(fract(run)-.5)*.0092,h1=length(vec2(q,d-.0055))/.0048,h2=length(vec2(q,d-.0285))/.0048,cl=ramp(3.0,1.1,f.z);
  float l1=ramp(.010+px,.004,abs(d-.0055)),l2=ramp(.010+px,.004,abs(d-.0285)),beads=max(ramp(1.,.7,h1),ramp(1.,.7,h2)),tails=ramp(.0011,.0004,abs(abs(q)-.0021))*step(.009,d)*step(d,.025)*step(.0011,abs(d-.017));
  float mem=mix(max(l1,l2),beads,cl)*step(0.,d),core=step(d,.034)*step(0.,d);c=mix(c,mix(vec3(.45,.02,.20),vec3(1.,.40,.45),tails*cl),core);c=mix(c,vec3(1.,.74,.66),mem*.95);s.emis+=vec3(1.,.36,.32)*(mem*.16+.05*core)*(1.-.8*uIll);
  s.emis+=vec3(.25,.02,.10)*(1.-deepY)*n*.35*(1.-uIll)+vec3(.03,.22,1.)*uOpen*crest*.16;
  /* the first charge gathers under the open receptors: gold sparks streaming down */
  {float gate=uGate*smoothstep(-1.05,-.62,y)*step(.036,d)*(1.-smoothstep(1.3,1.7,abs(x)));if(gate>.01){vec2 q=vec2(x*62.,y*11.+uT*2.2);q.y+=hash11(floor(q.x))*9.;vec2 id=floor(q),o=(fract(q)-.5)*vec2(1./62.,1./11.);float sp=ramp(.0050,.0016,length(o*vec2(1.,.62)+vec2(0.,.02*(hash12(id)-.5))))*step(.45,hash12(id+7.));
    s.emis+=vec3(1.,.58,.10)*gate*(.02+.16*smoothstep(-.80,-.57,y)*g+2.6*sp);}}
  float shade=mix(.16,1.,exp(-max(length(vec2(x*.52,(y+.35)*.95))-.62,0.)*1.15));c*=shade;s.emis*=.35+.65*shade;
  s.albedo=c*(1.-.35*uIll);s.N=bump(vec3(0,0,1),P,n*.5+body*.35+(gran*.2+g*.16)*ramp(1.6,.6,f.z),.022);s.rough=.42;s.sss=.6;s.sssCol=vec3(1.,.08,.22);s.ao=1.;
  float w=wave(vec3(x,0.,-y*1.3),uFire);s.emis+=(${v3('signal')}*vec3(1.,.74,.35)*w*(core*1.4+.10+1.4*veins(vec3(x*2.2,y*2.2,uFire*9.))*w)+vec3(1.,.66,.14)*mem*w*w*1.9)*smoothstep(-2.2,-.2,y);
  s.albedo=mix(s.albedo,vec3(.95,.40,.03),w*w*(.25+.6*core));s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.3,.5,.2)))*vec3(.95,.9,1.15),uIll*.4);}`;
  const cutFace = E.mesh(face, E.material({ name: 'cutFace', side: 'double', color: C.muscle, surf: FACE_SURF, uniforms: uCutaway }), { shadow: false }); below.push(cutFace);

  const pr = rng(9), rows = []; for (let j = 0; j < 8; j++) for (let k = 0; k < 3; k++) rows.push({ pos: [0, -3.0 - j * 0.93 + (k % 2) * 0.42 + pr.range(-0.05, 0.05), CUT - 0.62 - k * 0.85], scl: [1, pr.range(0.92, 1.05), pr.range(0.92, 1.05)], dat: [pr.range(-0.07, 0.07), pr(), 0, 0] });
  const fibril = tube([[X0, 0, 0], [-5, 0.05, 0.03], [4, -0.05, 0], [X1, 0, 0]], 0.43, { seg: 110, sides: 16 });
  const fibrilMat = E.material({ name: 'myofibril', color: C.muscle, sss: 0.5, sssColor: '#ff3050', rough: 0.38, rim: 0.35, rimColor: '#ffb0a0', uniforms: uCutaway, surf: `${GLSL}${MUSCLE_GLSL}
void surface(inout Surface s,FIn f){vec2 b=bands(f.P.x,f.dat.x);float a=f.uv.y*6.2831,fine=vnoise(vec3(f.P.x*1.2,a*9.,f.dat.y*20.)),fil=.5+.5*sin(a*26.+fine*3.);
  vec3 c=mix(${v3('muscleDeep')}*.95,${v3('muscleBand')},b.x*.75);c=mix(c,vec3(1.,.93,.82),b.y*.85);float mid=ramp(.10,.0,abs(fract((f.P.x+f.dat.x)/${SARC.toFixed(2)})-.5));c=mix(c,vec3(.98,.35,.38),mid*.5);c*=.72+.45*fil*fine+.15*fine;
  /* sarcoplasmic reticulum: a lilac lace sleeve */
  vec3 w=worley(vec3(f.P.x*6.4,a*3.2,f.dat.y*9.));float lace=ramp(.13,.03,w.y-w.x)*(.35+.65*smoothstep(.35,.6,fine));c=mix(c,vec3(.55,.30,.95),lace*.34);
  s.albedo=c;s.N=bump(s.N,f.P,b.x*.25+fil*.25+lace*.9+b.y*.3,.030);float wv=wave(vec3(f.P.x,0.,-(f.P.y)*1.3),uFire);s.emis+=${v3('signal')}*wv*(.10+.9*lace*smoothstep(.45,.6,b.x)*(1.-b.y));
  s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.3,.5,.2)))*vec3(.95,.9,1.15),uIll*.45);s.alpha*=cutKeep(f.P,uCut);}` });
  below.push(E.mesh(fibril, fibrilMat, { instances: instances(rows) }));
  // T-tubules: the surface membrane dips down as fine tubes at every sarcomere and carries the wave inwards
  const tt = []; for (let x = Math.round(X0 / SARC) * SARC; x < X1; x += SARC) for (const o of [-0.21 * SARC, 0.21 * SARC]) { const q = x + o; if (q > -3.1 && q < 1.3) continue; const top = Math.abs(q) < 2.4 ? -1.75 : -0.12, pts = [[q, top, CUT - 0.10]]; for (let y = -2.55; y > -9; y -= 0.47) pts.push([q + pr.range(-0.05, 0.05), y, CUT - (Math.round((y + 3) / 0.47) & 1 ? 0.42 : 0.10) + pr.range(-0.03, 0.03)]); tt.push(tube(pts, u => 0.034 + 0.008 * Math.sin(u * 60), { seg: 90, sides: 9 })); }
  below.push(E.mesh(merge(tt), E.material({ name: 'tTubule', color: '#ff9fc4', sss: 0.7, sssColor: '#ff4f8a', rough: 0.3, rim: 0.5, rimColor: '#ffe0ee', uniforms: uCutaway, surf: `${GLSL}${MUSCLE_GLSL}void surface(inout Surface s,FIn f){float w=wave(vec3(f.P.x,0.,-f.P.y*1.3),uFire);s.emis+=vec3(1.,.56,.08)*w*.9+${v3('signalHot')}*pow(w,5.)*.8;s.albedo*=.8+.4*vnoise(f.P*9.);s.albedo=mix(s.albedo,vec3(.45,.40,.55),uIll*.5);s.alpha*=cutKeep(f.P,uCut);}` })));
  // a nucleus of the endplate and a few muscle mitochondria, tucked under the folds
  const nucGeo = displace(ico(1, 5), (p, n) => { const k = 1 + 0.06 * noise3(p[0] * 1.7, p[1] * 1.7, p[2] * 1.7); return [p[0] * 1.75 * k - 0.9, p[1] * 0.52 * k - 2.42, p[2] * 0.8 * k + CUT - 0.98]; });
  below.push(E.mesh(nucGeo, E.material({ name: 'nucleus', color: C.nucleus, sss: 0.7, sssColor: '#8a3bff', trans: 0.4, rough: 0.35, rim: 0.7, rimPow: 2.4, rimColor: '#c8a8ff', uniforms: { ...uCutaway }, surf: `${GLSL}void surface(inout Surface s,FIn f){vec3 w=worley(f.P*vec3(7.,8.,7.));float pore=ramp(.22,.10,w.x),n=fbm(f.P*2.4);s.albedo=mix(${v3('nucleus')}*.7,vec3(.45,.35,1.),smoothstep(.35,.7,n));s.albedo=mix(s.albedo,vec3(.85,.7,1.),pore*.6);s.emis+=${v3('nucleolus')}*smoothstep(.62,.8,n)*.18;s.N=bump(s.N,f.P,n-pore*.5,.03);s.albedo=mix(s.albedo,vec3(.35,.33,.5),uIll*.5);s.alpha*=cutKeep(f.P,uCut);}` })));
  const back = E.mesh(plane(30, 14, 1, 1), E.material({ name: 'depthsOfFibre', color: '#5a0a2c', side: 'double', rough: 0.8, spec: 0, sss: 0, rim: 0, uniforms: uCutaway, surf: `${GLSL}void surface(inout Surface s,FIn f){s.albedo*=.5+.9*vnoise(vec3(f.P.x*.6,f.P.y*3.,0.));s.alpha*=1.-cutKeep(vec3(f.P.xy,CUTZ+.02),uCut);}` }), { pos: [0, -7.35, CUT - 3.1], rot: quat.axis([1, 0, 0], Math.PI / 2), shadow: false }); below.push(back);
  nodes.push(...below);

  return { nodes, fibre, patches, heroPatch, muscle, nucBump, below,
    update(t, p) {
      const far = p.range > 11 && p.cut < 0.001, wide = p.range > 7, out = p.range > 1.45;   // inside the gap nothing beyond the hero contact can be seen
      for (const m of [fibre, ...patches]) m.visible = out;
      heroPatch.visible = !far; heroFar.visible = far; fibre.shadow = wide; for (const m of patches) m.shadow = wide;
      for (const m of [fibre, heroPatch, heroFar, ...patches]) m.set({ uCut: p.cut, uFire: p.fires, uIll: p.ill, uOpen: p.bind * (1 - p.clear), uFaint: smooth(0.2, 1, p.retract) });
      for (const m of below) { m.visible = p.cut > 0.01 && (out || m === cutFace || m === back); m.shadow = false; m.set({ uCut: p.cut, uFire: p.fires, uIll: p.ill, uT: t, uOpen: p.bind * (1 - p.clear), uGate: smooth(0.15, 0.75, p.bind) * (1 - p.clear) }); }
    } };
}
