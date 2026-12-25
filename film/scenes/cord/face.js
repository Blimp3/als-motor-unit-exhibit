// The cut face and the white matter: a cream-gold silk of fibre ends, the wet flank under it, the central canal and the vessels of the surface.
// The bundles are sculpted; the 90,000 single ends on them are drawn and embossed by the shader, so they stay crisp from the wide view to the close-up.
import { instances, lathe } from '../../../engine/geo.js';
import { rng, noise3, rgb, clamp, lerp, smooth, TAU } from '../../../engine/math.js';
import { C } from '../../palette.js';
import { GLSL, WAVE, AX, BZ, CANAL, ENTRIES, cord2, grey2, furrow, inTract, outline, fascicles, onSurface } from './shape.js';
import { Wires } from './wires.js';

const END = 0.0165;                                 // distance between neighbouring fibre ends: 1 unit holds 60 of them
const DEPTH = 6;                                    // how far the flank runs down

/** Colours of the silk (linear). Every bundle gets one tone of ivory, champagne, blush or pearl; the motor tracts are rose.
 *  fibre(): one fibre end seen from above, r = 0 centre .. 1 border: a pearly myelin ring around a warm core. */
const SILK = `
const vec3 IVORY=vec3(1.,.92,.72), CHAMP=vec3(1.,.72,.30), BLUSH=vec3(1.,.74,.62), PEARL=vec3(.84,.80,1.), ROSE=vec3(1.,.14,.36), SEAM=vec3(.62,.12,.30);
vec3 silk(float k,float t){vec3 c=mix(IVORY,CHAMP,smoothstep(.62,1.,k)*.62);c=mix(c,PEARL,ramp(.34,.0,k)*.52);c=mix(c,BLUSH,ramp(.10,.0,abs(k-.48))*.40);return mix(c,ROSE,t*.74);}
vec3 fibre(vec3 c,float r,float id,float t,float on){float core=ramp(.54,.42,r),gap=smoothstep(.80,1.02,r),ring=.5+.5*cos(r*46.);
  vec3 ax=mix(vec3(1.,.56,.34),vec3(1.,.10,.30),t),sheen=mix(vec3(1.,.96,.90),PEARL,ring);c=mix(c,c*sheen*1.12,on*(1.-core)*(1.-gap)*.8);c*=1.+on*(id-.5)*.20;c=mix(c,ax*(.74+.30*id),core*.66*on);return mix(c,c*vec3(.62,.34,.44),gap*on*.80);}
`;

export function buildFace(E, root) {
  const r = rng(21), F = fascicles(), U = { uIll: 0, uGlow: 0, uCool: 0, uDim: 1, uClose: 0 };
  /** Height of the cut face. Bundles are soft cushions, septa fine creases, motor axons lie in shallow furrows, the rim rolls over. */
  const top = (x, z) => { const [e, id, deep] = F.at(x, z), q = F.sites[id] || { h: .5 }, c = 1 - (1 - smooth(-.01, .085, e)) * deep, o = cord2(x, z), calm = smooth(-.01, -.17, o); return -.036 + .036 * lerp(.8, c, calm) + (q.h - .5) * .030 * c * calm + .030 * noise3(x * 1.1, z * 1.1, 7) - .055 * smooth(-.15, 0, o) ** 2 - .030 * smooth(.09, 0, grey2(x, z)) - .042 * furrow(x, z); };
  // ---- the sheet ----
  const h = .0185, nx = Math.ceil(2 * (AX + .1) / h), nz = Math.ceil(2 * (BZ + .1) / h), id = new Int32Array((nx + 1) * (nz + 1)).fill(-1), Y = new Float32Array((nx + 1) * (nz + 1)), P = [], N = [], T = [], K = [], I = [], X0 = -AX - .1, Z0 = -BZ - .1;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = X0 + i * h, z = Z0 + j * h; if (cord2(x, z) < .05 && grey2(x, z) > -.07) Y[j * (nx + 1) + i] = top(x, z); }
  for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) { const x = X0 + i * h, z = Z0 + j * h, o = cord2(x, z), g = grey2(x, z), q = j * (nx + 1) + i; if (o > .02 || g < -.04) continue; const a = (Y[q + 1] - Y[q - 1]) / (2 * h), b = (Y[q + nx + 1] - Y[q - nx - 1]) / (2 * h), l = Math.hypot(a, 1, b), [e, k, deep] = F.at(x, z); id[q] = P.length / 3; P.push(x, Y[q], z); N.push(-a / l, 1 / l, -b / l); T.push(o, g); K.push(1 - (1 - smooth(.002, .030, e)) * deep, F.sites[k].k, inTract(x, z), 0); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const o = j * (nx + 1) + i, a = id[o], b = id[o + nx + 1], c = id[o + nx + 2], d = id[o + 1]; if (a < 0 || b < 0 || c < 0 || d < 0) continue; I.push(a, b, c, a, c, d); }
  const sheet = E.mesh({ pos: new Float32Array(P), nrm: new Float32Array(N), uv: new Float32Array(T), col: new Float32Array(K), idx: new Uint32Array(I) }, E.material({
    name: 'white-matter', color: '#ffffff', rough: .27, spec: .55, sss: .5, sssColor: '#ffbf8a', trans: .12, rim: .14, rimPow: 3, rimColor: C.myelinSheen, uniforms: U,
    surf: `${GLSL}${WAVE}${SILK}
    vec4 ends(vec2 p,out vec2 away){vec2 i=floor(p),q=fract(p);float a=9.,b=9.;vec2 id=vec2(0);away=vec2(0);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y);vec3 h=hash33(vec3(i+g,7.));vec2 r=g+.5+(h.xy-.5)*.74-q;float d=dot(r,r);if(d<a){b=a;a=d;id=h.zx;away=-r;}else if(d<b)b=d;}return vec4(sqrt(a),sqrt(b),id);}
    void surface(inout Surface s,FIn f){
      if(f.uv.x>-.014||f.uv.y<-.012)s.alpha=0.; float t=f.col.b, k=f.col.g, px=length(fwidth(f.P.xz))*${(1 / END).toFixed(1)}, on=1.-smoothstep(.20,.62,px), seam=1.-f.col.r;
      vec2 d=vec2(0.); vec4 e=vec4(.5,.5,.5,.5); if(on>0.)e=ends(f.P.xz*${(1 / END).toFixed(1)},d); float r=2.*e.x/(e.x+e.y), core=ramp(.54,.42,r); d/=max(e.x,1e-3);
      /* every bundle is cut at its own small angle, so neighbours catch the light in turn, like inlaid silk */
      vec2 lean=(vec2(hash11(k*91.7),hash11(k*57.3+3.))-.5)*.50; float slope=(smoothstep(.56,1.,r)*1.3-ramp(.62,.52,r)*smoothstep(.38,.5,r)*.9+core*r*1.2)*on;
      /* from further away the ends melt into fine strands that run from the rim inwards */
      float an=atan(f.P.z*1.62,f.P.x), st=vnoise(vec3(an*150.,f.uv.x*5.,k*40.))*.6+vnoise(vec3(an*420.,f.uv.x*9.,k*70.))*.4; st=mix(.5,st,ramp(1.6,.5,length(fwidth(vec2(an*150.,0.)))));
      s.N=normalize(s.N+vec3(lean.x+d.x*slope,0.,lean.y+d.y*slope)); float broad=vnoise(f.P*2.1), zone=vnoise(vec3(f.P.xz*1.1,5.));
      float back=ramp(-.1,-1.2,f.P.z)*ramp(1.35,.5,abs(f.P.x)), rim=smoothstep(-.42,-.05,f.uv.x);
      s.albedo=silk(k,t); s.albedo=mix(s.albedo,vec3(.88,.80,1.),back*.40*(1.-t)); s.albedo=mix(s.albedo,vec3(1.,.62,.30),rim*smoothstep(.35,.75,zone)*.42*(1.-t)); s.albedo=mix(s.albedo,vec3(.74,.70,1.),ramp(.42,.15,zone)*.24);
      s.albedo=fibre(s.albedo*(.80+.40*st),r,e.z,t,on)*(.86+.24*broad); s.albedo=mix(s.albedo,SEAM,seam*.55); s.albedo=mix(s.albedo,vec3(1.,.36,.40),ramp(.085,.0,f.uv.y)*.46);
      s.ao=1.-.45*seam; s.rough=mix(.27,.40,core*on)+.08*broad; float tw=pow(abs(.5+.5*sin(uTime*(.5+e.z)+e.w*40.)),20.); s.emis=s.albedo*(.03+.34*tw*step(.93,e.w)*on);
      /* light that leaks from the glowing horn into the silk around it, and a soft pulse of light that runs along the strands */
      float sp=glowAt(f.P)*smoothstep(-.35,.30,f.P.z); s.emis+=s.albedo*vec3(1.6,.26,.18)*sp*(.62*exp(-f.uv.y*7.)+.05)*(1.-.6*uClose);
      s.albedo*=mix(vec3(1.),vec3(.56,.66,1.06),uCool*.80); s.sssCol=mix(s.sssCol,vec3(.50,.52,1.),uCool*.75);   /* at dusk the silk turns periwinkle, so the coral horns stand out */
      s.albedo=cold(s.albedo,vec3(.80,.82,1.02),uIll*.55); }`,
  }), { parent: root, order: 2 });
  // ---- flank: long silky fibre bundles under a wet, glassy skin (pia). Small cones rise where nerve filaments leave or enter ----
  const O = outline(), m = O.length, len = O.length_, lip = [[.120, -.066], [.080, -.032], [.040, -.030], [.012, -.050], [.001, -.095]], rows = 84, w = m + 1, V = [], Nn = [], UV = [], Q = [], X = [], cone = new Map();
  for (const n of ENTRIES) { let b = 0, bd = 9; for (let i = 0; i < m; i++) { const q = Math.hypot(O[i].x - n.x, O[i].z - n.z); if (q < bd) { bd = q; b = i; } } for (let q = -9; q <= 9; q++) { const i = (b + q + m) % m; (cone.get(i) || cone.set(i, []).get(i)).push([q * .016, n.y]); } }
  const swell = (i, y) => { let v = 0; const L = cone.get(i); if (L) for (const [q, y0] of L) { const d = y - y0; if (d < .2 && d > -.3) v = Math.max(v, Math.exp(-((q / .042) ** 2)) * smooth(.12, 0, d) * smooth(-.26, -.02, d)); } return v; };
  const ridge = (s, y) => { const a = s / len * TAU, c = Math.cos(a), d = Math.sin(a), q = noise3(c * 5, d * 5, y * .22); return .013 * noise3(c * 9 + q, d * 9, y * .3) + .006 * noise3(c * 27 + q * 2, d * 27, y * .5); };
  for (let k = 0; k <= rows; k++) for (let i = 0; i <= m; i++) { const o = O[i % m], L = lip[k], y = L ? L[1] + (k === 0 ? 0 : .010 * noise3(o.x * 3, o.z * 3, 5)) : -.095 - (DEPTH - .095) * ((k - 4) / (rows - 4)) ** 1.4, sw = L ? 0 : swell(i % m, y), g = ridge(o.s, y) * smooth(1, 9, k) + .036 * sw - (L ? L[0] : 0); V.push(o.x + o.nx * g, y, o.z + o.nz * g); Nn.push(o.nx, 0, o.nz); UV.push(o.s / len, y); Q.push(sw, o.z > 0 ? smooth(.34, .12, Math.abs(o.x)) * smooth(BZ + .02, BZ - .10, o.z) : 0, inTract(o.x * .75, o.z * .75), smooth(5, 1, k)); }
  for (let k = 0; k < rows; k++) for (let i = 0; i < m; i++) { const a = k * w + i; X.push(a, a + w + 1, a + w, a, a + 1, a + w + 1); }
  const flankGeo = { pos: new Float32Array(V), nrm: new Float32Array(Nn), uv: new Float32Array(UV), col: new Float32Array(Q), idx: new Uint32Array(X) }; smoothGrid(flankGeo, w, rows + 1);
  const flank = E.mesh(flankGeo, E.material({ name: 'flank', color: C.whiteMatter, side: 'double', rough: .18, spec: .9, sss: .6, sssColor: '#ffab86', trans: .3, rim: .34, rimPow: 2.8, rimColor: '#e6d2ff', uniforms: U,
    surf: `${GLSL}void surface(inout Surface s,FIn f){ float a=f.uv.x*6.2832, y=f.uv.y, fis=f.col.g; vec2 c2=vec2(cos(a),sin(a)); float drift=vnoise(vec3(c2*7.,y*.45)); vec3 q=vec3(c2*62.,y*.30+drift*1.3);
      float n=vnoise(q)*.5+vnoise(q*vec3(2.6,2.6,1.7)+5.)*.3+vnoise(q*vec3(6.1,6.1,2.6)+9.)*.2, big=vnoise(vec3(c2*3.6,y*.55+3.)), mid=vnoise(vec3(c2*15.,y*.35+8.));
      s.N=relief(s.N,f.P,vec3(11.,.55,11.),.016); s.N=relief(s.N,f.P,vec3(38.,1.4,38.),.0035);
      s.albedo=mix(vec3(1.,.70,.50),vec3(1.,.94,.82),smoothstep(.22,.66,n)); s.albedo=mix(s.albedo,vec3(1.,.60,.56),smoothstep(.45,.9,mid)*.34); s.albedo=mix(s.albedo,vec3(.80,.72,1.),smoothstep(.5,.85,big)*.42); s.albedo=mix(s.albedo,vec3(1.,.90,.82),f.col.a*.6);
      s.albedo=mix(s.albedo,vec3(1.,.90,.84),f.col.r*.55);
      s.albedo=mix(s.albedo,vec3(.70,.06,.20),fis*.86); s.ao=1.-.72*fis; s.rim*=1.-.94*fis; s.spec*=1.-.8*fis; s.trans*=1.-fis; s.rough=.15+.16*n+.5*fis; s.emis=s.albedo*(.02+.05*fis);
      float c=y<WATER+.5&&y>-2.9?vnoise(vec3(c2.x*9.,y*3.6-uTime*.3,c2.y*9.+uTime*.15))*.6+vnoise(vec3(c2.x*21.,y*8.+uTime*.2,c2.y*21.))*.4:0., web=ramp(.10,.0,abs(c-.5))*smoothstep(-2.9,WATER,y)*ramp(WATER+.5,WATER,y); s.emis+=vec3(.05,.62,.70)*web*.08*(1.-fis);
      s.albedo*=mix(vec3(1.),vec3(.56,.66,1.06),uCool*.80); s.sssCol=mix(s.sssCol,vec3(.50,.52,1.),uCool*.75); s.albedo=wet(s.albedo,y); float dk=deep(y); s.albedo*=mix(.35,1.,dk); s.rim*=dk; s.spec*=dk; s.albedo=cold(s.albedo,vec3(.80,.82,1.02),uIll*.55); }` }), { parent: root, order: 1 });

  // ---- vessels: the front artery, the branching net on the surface, and fine twigs that dip along the septa into the face ----
  const W = new Wires(), rv = rng(5), red = [0, 0, 0, 1], vein = [1, 0, 0, 1], at = (x, z, y, off) => { const s = onSurface(x, z, off); return [s.x, y, s.z]; };
  const trunk = (x, z, rad, col, wob, off) => { const p = []; for (let i = 0; i <= 16; i++) { const y = -.05 - i * .36; p.push(at(x + wob * noise3(i * .55, x * 3, 1.7), z, y, off)); } W.add(p, u => rad * (1 - .2 * u), { seg: 64, sides: 9, col }); };
  // the front artery and its vein run in the mouth of the fissure and end in an open cut
  const mouth = (x0, z0, rad, col, wob, ph) => { const p = []; for (let i = 0; i <= 20; i++) { const y = -.035 - i * .30; p.push([x0 + wob * noise3(i * .5, ph, 1.7) * smooth(0, 3, i), y, z0 + .03 * noise3(i * .4, ph, 5)]); } W.add(p, u => rad * (1 - .2 * u) * (1 + .05 * Math.sin(u * 60 + ph)), { seg: 90, sides: 12, col }); };
  mouth(-.028, BZ - .055, .056, red, .055, 3); mouth(.088, BZ - .030, .036, vein, .07, 8);
  const lumen = E.mesh(lathe([[1.04, -.35], [1.06, .0], [.98, .22], [.84, .26], [.70, .14], [.64, -.12], [.30, -.24], [.001, -.26]], 28), E.material({ name: 'vessel-cut', color: '#ff3b52', rough: .2, spec: .8, sss: .7, sssColor: '#ff5a5a', rim: .3, rimColor: '#ffd0c8', uniforms: U, surf: `void surface(inout Surface s,FIn f){ float r=length(f.L.xz); s.albedo=mix(vec3(.30,.0,.05),vec3(1.,.20,.24),smoothstep(.60,.74,r)); s.albedo=mix(s.albedo,vec3(1.,.62,.56),smoothstep(.70,.80,r)*ramp(1.02,.92,r)); s.emis=s.albedo*.04; }` }), { parent: root, instances: instances([[-.028, BZ - .055 + .03 * noise3(0, 3, 5), .056], [.088, BZ - .030 + .03 * noise3(0, 8, 5), .036]].map(([x, z, q]) => ({ pos: [x, -.040, z], scale: q }))) });
  trunk(1.72, -1.7, .030, red, .2, .02); trunk(-1.70, -1.7, .030, red, .2, .02); trunk(.03, -BZ, .040, vein, .24, .02);
  const walk = (a, y, da, dy, rad, n, depth, col) => { const p = []; let A = a, Yy = y, v = da, q = dy; for (let i = 0; i <= n; i++) { p.push(at(AX * Math.cos(A), BZ * Math.sin(A), Math.min(Yy, -.13), .013 + rad * .75)); v = v * .92 + rv.range(-.026, .026); q += rv.range(-.20, .18); q *= .80; A += v; Yy += q; if (depth && i > 1 && i < n - 4 && rv() < .30) walk(A, Yy, v * rv.range(.3, .9) + rv.range(-.05, .05), rv.range(-.32, .30), rad * .62, Math.floor(rv.range(8, 13)), depth - 1, col); } if (Yy > -3.4) W.add(p, u => rad * (1 - .80 * u), { seg: n * 4, sides: 6, col }); };
  for (let i = 0; i < 5; i++) for (const s of [1, -1]) { walk(Math.PI / 2 - s * .05, -.30 - i * .52 + rv.range(-.16, .16), -s * rv.range(.05, .10), rv.range(-.10, .24), rv.range(.009, .015), Math.floor(rv.range(12, 19)), 3, rv() < .6 ? red : vein); if (i < 5) walk(-Math.PI / 2 + s * .62, -.3 - i * .6 + rv.range(-.2, .2), s * rv.range(.07, .11), rv.range(-.06, .06), .017, 9, 2, rv() < .5 ? red : vein); }
  for (const [x, o] of [[-.010, 0], [.022, .3]]) W.add([[x, -.13, BZ - .06], [x + .02, -.07, 1.5], [x - .02, -.06, 1.05], [x + .01, -.07, .66], [x - .16 + o, -.03, .42]], u => .020 * (1 - .55 * u), { seg: 36, sides: 8, col: o ? vein : red });
  for (let i = 0; i < 40; i++) { const a = i / 40 * TAU + rv.range(-.06, .06), s = onSurface(AX * Math.cos(a), BZ * Math.sin(a)); let x = s.x - s.nx * .05, z = s.z - s.nz * .05, ok = true; const p = [[x, -.07, z]], n = Math.floor(rv.range(4, 12)); for (let k = 0; k < n && ok; k++) { let bx = x, bz = z, be = 9; for (let q = -3; q <= 3; q++) { const th = Math.atan2(-s.nz, -s.nx) + q * .2, x2 = x + Math.cos(th) * .08, z2 = z + Math.sin(th) * .08, e = F.at(x2, z2)[0] + Math.abs(q) * .004; if (e < be) { be = e; bx = x2; bz = z2; } } x = bx; z = bz; if (grey2(x, z) < .02 || cord2(x, z) > -.04 || furrow(x, z) > .3) ok = false; p.push([x, top(x, z) + .001, z]); } if (p.length > 3) W.add(p, u => .0062 * (1 - .85 * u), { seg: p.length * 4, sides: 6, col: [rv() < .7 ? .15 : .8, 1, 0, 1] }); }
  const vessels = E.mesh(W.done(), E.material({ name: 'vessels', color: C.blood, rough: .20, spec: .8, sss: .7, sssColor: '#ff3a4a', rim: .45, rimPow: 2.5, rimColor: '#ffb8b0', uniforms: U,
    surf: `${GLSL}void surface(inout Surface s,FIn f){ s.albedo=mix(vec3(1.,.040,.085),vec3(.46,.05,.46),f.col.r); s.albedo=mix(s.albedo,vec3(1.,.30,.36),f.col.g*.45); float p=.5+.5*sin(uTime*5.2-f.P.y*2.4-f.P.z*3.); s.albedo*=.85+.25*p; s.emis=s.albedo*(.05+.07*p); s.N=relief(s.N,f.P,vec3(24.),.0022); s.albedo=mix(s.albedo,vec3(1.,.40,.42),ramp(-.10,-.16,f.P.y)*.22); s.albedo=wet(s.albedo,f.P.y); s.rim*=deep(f.P.y); s.albedo=mix(s.albedo,vec3(.25,.12,.2),uIll*.45); }` }), { parent: root });

  // ---- central canal: a small well of turquoise fluid, lined by a rosette of tall cells that the shader draws end-on ----
  const [cx, cz, ca, cb] = CANAL, Y0 = .034, well = lathe([[2.10, -.060], [1.80, -.012], [1.52, .012], [1.30, .018], [1.12, .012], [1.00, -.004], [.92, -.030], [.86, -.080], [.84, -.150]], 72);
  const canal = E.mesh(well, E.material({ name: 'canal-wall', color: '#ffb3c8', side: 'double', rough: .24, spec: .7, sss: .9, sssColor: '#ff5f9a', trans: .3, rim: .3, rimColor: '#ffe3f4', uniforms: U,
    surf: `${GLSL}void surface(inout Surface s,FIn f){ float a=atan(f.L.z,f.L.x)/6.2832, r=length(f.L.xz), c=a*34., i=floor(c), q=abs(fract(c)-.5), h=hash11(i+3.), r0=mix(1.12,1.34,h), nu=ramp(.9,.5,length(vec2((fract(c)-.5)*2.5,(r-r0)*9.))), gap=smoothstep(.36,.5,q)*smoothstep(.9,1.05,r)*ramp(1.62,1.40,r);
      s.albedo=mix(vec3(1.,.50,.62),vec3(1.,.74,.80),h)*(1.-.30*gap); s.albedo=mix(s.albedo,vec3(.36,.16,.84),nu*.70); s.albedo=mix(s.albedo,vec3(1.,.24,.28),smoothstep(1.35,1.80,r)); s.alpha=ramp(2.08,1.60,r+.10*vnoise(vec3(a*40.,1.,1.))); s.N=relief(s.N,f.P,vec3(60.),.003); float in_=ramp(1.06,.88,r); s.albedo=mix(s.albedo,vec3(.10,.70,.80),in_*.7); s.emis=vec3(.02,.55,.62)*in_*.5+s.albedo*.05; s.albedo=cold(s.albedo,vec3(.80,.82,1.02),uIll*.55); }` }), { parent: root });
  canal.matrix = [ca, 0, 0, 0, 0, 1, 0, 0, 0, 0, cb, 0, cx, Y0, cz, 1];
  const fluid = E.mesh(lathe([[1.0, 0], [.7, .002], [.3, .003], [.001, .003]], 40), E.material({ name: 'canal-fluid', color: '#18cfe0', rough: .05, spec: 1, emissive: rgb('#12c9e0', .55), rim: .5, rimColor: '#c9ffff', surf: `void surface(inout Surface s,FIn f){ float r=length(f.L.xz), w=sin(r*26.-uTime*2.2+3.*vnoise(vec3(f.L.xz*3.,uTime*.3))); s.N=normalize(s.N+vec3(f.L.x,0.,f.L.z)*w*.16); s.emis*=.55+.5*ramp(1.,.1,r)+.12*w; }` }), { parent: root }); fluid.matrix = [ca * .92, 0, 0, 0, 0, 1, 0, 0, 0, 0, cb * .92, 0, cx, Y0 - .034, cz, 1];
  const all = [sheet, flank, vessels, canal, lumen];
  return { nodes: [...all, fluid], top, F, update(t, p) { for (const q of all) q.set({ uIll: p.ill, uGlow: p.hornGlow, uCool: p.cool, uDim: p.dim, uClose: p.close }); }, stats: `sheet ${I.length / 3 | 0}, flank ${X.length / 3 | 0}, vessels ${W.tris} tris` };
}

/** Unit ball with few triangles, for small cells. */
export function blob(w = 14, h = 9) { const p = [], n = [], i = []; for (let a = 0; a <= h; a++) for (let b = 0; b <= w; b++) { const u = a / h * Math.PI, v = b / w * TAU, q = [Math.sin(u) * Math.cos(v), Math.cos(u), Math.sin(u) * Math.sin(v)]; p.push(...q); n.push(...q); } for (let a = 0; a < h; a++) for (let b = 0; b < w; b++) { const k = a * (w + 1) + b; i.push(k, k + 1, k + w + 2, k, k + w + 2, k + w + 1); } return { pos: new Float32Array(p), nrm: new Float32Array(n), idx: new Uint32Array(i) }; }
/** Smooth normals of a closed grid (w columns with a repeated seam, h rows) from its positions. */
function smoothGrid(g, w, h) { const P = g.pos, at = (i, k, c) => P[(k * w + i) * 3 + c]; for (let k = 0; k < h; k++) for (let i = 0; i < w; i++) { const a = i ? i - 1 : w - 2, b = i < w - 1 ? i + 1 : 1, u = Math.max(0, k - 1), d = Math.min(h - 1, k + 1), sx = at(b, k, 0) - at(a, k, 0), sy = at(b, k, 1) - at(a, k, 1), sz = at(b, k, 2) - at(a, k, 2), tx = at(i, u, 0) - at(i, d, 0), ty = at(i, u, 1) - at(i, d, 1), tz = at(i, u, 2) - at(i, d, 2); let x = ty * sz - tz * sy, y = tz * sx - tx * sz, z = tx * sy - ty * sx; const o = (k * w + i) * 3, s = x * g.nrm[o] + z * g.nrm[o + 2] + (k < 2 ? y : 0) < 0 ? -1 : 1, l = Math.hypot(x, y, z) || 1; g.nrm[o] = s * x / l; g.nrm[o + 1] = s * y / l; g.nrm[o + 2] = s * z / l; } }
