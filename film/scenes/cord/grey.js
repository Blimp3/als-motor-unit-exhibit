// The grey-matter butterfly: one luminous coral jelly with a bright rim. From afar it is a velvety cushion; close up it clears and shows
// the felt of fine fibres, small cells and capillaries inside. When the horns glow, light wells up from below.
import { instances } from '../../../engine/geo.js';
import { rng, noise3, rgb, mix3, smooth, clamp, lerp, quat, TAU } from '../../../engine/math.js';
import { C } from '../../palette.js';
import { GLSL, WAVE, CANAL, grey2, frontness } from './shape.js';
import { Wires } from './wires.js';
import { multipolar } from './neurons.js';

const HOLE = `if(length((f.P.xz-vec2(${CANAL[0].toFixed(3)},${CANAL[1].toFixed(3)}))/vec2(${CANAL[2].toFixed(3)},${CANAL[3].toFixed(3)}))<1.38)s.alpha=0.;`;      // leaves room for the central canal
const BOWL = 0.27, TOP = 0.060, CELL = 0.0175;      // depth of the bowl, height of the jelly, grid size
export const gelTop = (x, z) => { const k = smooth(0.0, -0.11, grey2(x, z)); return -0.040 + (TOP + 0.040 + 0.030 * noise3(x * 2.1, z * 2.1, 4) + 0.012 * noise3(x * 6.5, z * 6.5, 8)) * k; };
export const bowl = (x, z) => -0.05 - (BOWL + 0.04 * noise3(x * 3, z * 3, 1.5)) * smooth(0.02, -0.17, grey2(x, z));

/** Height field trimmed to the butterfly by its distance value (uv.x). uv.y = front-horn weight. */
function sheet(fn) {
  const x0 = -2.2, x1 = 2.2, z0 = -1.72, z1 = 1.56, nx = Math.round((x1 - x0) / CELL), nz = Math.round((z1 - z0) / CELL), id = new Int32Array((nx + 1) * (nz + 1)).fill(-1), P = [], N = [], U = [], I = [], e = 0.012;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = x0 + i * CELL, z = z0 + j * CELL, g = grey2(x, z); if (g > 0.04) continue; id[j * (nx + 1) + i] = P.length / 3; const y = fn(x, z), a = (fn(x + e, z) - fn(x - e, z)) / (2 * e), b = (fn(x, z + e) - fn(x, z - e)) / (2 * e), l = Math.hypot(a, 1, b); P.push(x, y, z); N.push(-a / l, 1 / l, -b / l); U.push(g, frontness(z)); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const o = j * (nx + 1) + i, a = id[o], b = id[o + nx + 1], c = id[o + nx + 2], d = id[o + 1]; if (a < 0 || b < 0 || c < 0 || d < 0) continue; I.push(a, b, c, a, c, d); }
  return { pos: new Float32Array(P), nrm: new Float32Array(N), uv: new Float32Array(U), idx: new Uint32Array(I) };
}
const inside = (r, margin = -0.05, zlo = -1.6, zhi = 1.45) => { for (let k = 0; k < 400; k++) { const x = r.range(-2.05, 2.05), z = r.range(zlo, zhi); if (grey2(x, z) < margin) return [x, z]; } return [1, .8]; };

export function buildGrey(E, root) {
  const r = rng(33), U = { uGlow: 0, uDim: 1, uIll: 0, uClose: 0 };
  const floor = E.mesh(sheet(bowl), E.material({ name: 'grey-floor', color: '#ff5a5a', rough: .5, sss: 1, sssColor: '#ff3a4a', uniforms: U,
    surf: `${GLSL}${WAVE}void surface(inout Surface s,FIn f){ if(f.uv.x>.022)s.alpha=0.; float n=fbm(f.P*7.), m=vnoise(f.P*32.); s.N=relief(s.N,f.P,vec3(14.),.03);
      vec3 front=mix(vec3(.95,.13,.16),vec3(1.,.42,.30),n), back=mix(vec3(.85,.12,.30),vec3(1.,.42,.46),n); s.albedo=mix(back,front,f.uv.y)*(.75+.4*m); float g=glowAt(f.P)*f.uv.y*ramp(.02,-.16,f.uv.x);
      s.albedo*=mix(.70,.60,g); s.emis=s.albedo*.05+vec3(1.,.14,.08)*g*(.15+1.6*n*n*n)*(1.-.4*uClose)*(.9+.1*sin(uTime*2.+f.P.x*4.)); s.albedo=mix(s.albedo,vec3(.33,.27,.42)*(.6+n),uIll*.65); }` }), { parent: root, order: 3 });

  // ---- neuropil: a felt of fine fibres, coral in front, rose and orchid at the back ----
  const W = new Wires(), cols = [['#ff7f76', '#ffa384', '#ff6a80', '#ffc2a0', '#ff9a90', '#ffb07c'], ['#ff8fb8', '#ff9fb0', '#d79cff', '#ffb8c0', '#ff86a0', '#ffd0d4']].map(l => l.map(c => rgb(c)));
  for (let i = 0; i < 1700; i++) {
    let [x, z] = inside(r, -.03); const f = frontness(z), low = r(), y0 = lerp(.020, -.22, low), len = r.range(.18, .5) * (f > .5 ? 1.15 : .9), pts = []; let a = r() * TAU; if (f < .5) a = (r() < .5 ? 0 : Math.PI) + Math.PI / 2 + r.gauss() * .5 + (x > 0 ? -.22 : .22); if (Math.abs(x) < .5 && Math.abs(z) < .3) a = r.gauss() * .3 + (r() < .5 ? Math.PI : 0);
    for (let k = 0; k < 6; k++) { pts.push([x, clamp(y0 + .04 * noise3(x * 6, z * 6, i), bowl(x, z) + .015, gelTop(x, z) - .010), z]); a += 1.1 * noise3(x * 2.6, z * 2.6, i * .37); const nx = x + Math.cos(a) * len / 5, nz = z + Math.sin(a) * len / 5; if (grey2(nx, nz) > -.02) { a += 1.6; continue; } x = nx; z = nz; }
    const c = mix3(r.pick(cols[1]), r.pick(cols[0]), f), d = lerp(1, .6, low), q = r.range(.0030, .0070); W.add(pts, u => q * (1 - .35 * u + .25 * Math.sin(u * 19 + i)), { seg: 12, sides: 5, col: [c[0] * d, c[1] * d, c[2] * d, r()] });
  }
  const felt = E.mesh(W.done(), E.material({ name: 'neuropil', vertexColor: true, color: '#ffffff', rough: .35, sss: .5, sssColor: '#ff3040', trans: .5, rim: .16, rimColor: '#ffd8d0', uniforms: U, vert: `void deform(inout vec3 p,inout vec3 n,VIn v){ p+=.006*vec3(sin(uTime*.9+p.z*9.+v.col.a*20.),.5*sin(uTime*.7+p.x*8.),cos(uTime*.8+p.x*7.+v.col.a*9.)); }`,
    surf: `${GLSL}void surface(inout Surface s,FIn f){ float g=uGlow*uDim*smoothstep(.02,.44,f.P.z); s.albedo*=mix(.78,1.,g); s.albedo*=1.-.30*uClose; s.emis=s.albedo*(.03+.22*g*(1.-.5*uClose)); s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.4,.4,.2)))*vec3(.8,.75,1.),uIll*.7); }` }), { parent: root, order: 1 });

  // ---- small cells: relay cells in peach and orchid, astrocytes in mint ----
  const small = [], glia = [], S = [multipolar(3, { arms: 5, reach: 2.6, detail: 1, sides: 4, seg: 5 }), multipolar(8, { arms: 9, reach: 3.0, detail: 1, sides: 3, seg: 5, soma: .8, thin: .55 })], ip = ['#ffc49a', '#ff9fc0', '#ffd8a6', '#e8a6ff', '#ffb09d'].map(c => rgb(c));
  for (let i = 0; i < 420; i++) { const [x, z] = inside(r, -.05), f = frontness(z), s = r.range(.012, .023), y = i % 3 ? gelTop(x, z) + r.range(-.018, .006) : lerp(gelTop(x, z) - .02, bowl(x, z) + .03, r()), c = r.pick(ip), g = i % 6 === 0; (g ? glia : small).push({ pos: [x, y, z], scale: s * (g ? .85 : 1), rot: quat.axis(r.dir(), r() * TAU), col: [...(g ? mix3(rgb(C.astro), rgb(C.microglia), r()) : c), r()], dat: [x, y, z, s] }); }
  const cellMat = name => E.material({ name, instanceColor: true, color: '#ffffff', rough: .3, spec: .6, sss: .5, sssColor: '#ff5f6f', trans: .4, rim: .22, rimPow: 2.4, rimColor: '#fff0e0', uniforms: U,
    surf: `${GLSL}void surface(inout Surface s,FIn f){ vec3 q=f.P-f.dat.xyz; float d=length(cross(f.V,q))/f.dat.w, body=ramp(1.35,1.0,length(f.L)); float nu=ramp(.62,.46,d)*body; s.albedo=mix(s.albedo,vec3(.36,.14,.85),nu*.75); s.albedo=mix(s.albedo,vec3(1.,.35,.75),ramp(.2,.12,d)*body); s.emis=s.albedo*(.08+.18*uGlow*uDim*smoothstep(.02,.44,f.P.z)); s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.4,.4,.2)))*vec3(.8,.78,1.),uIll*.6); }` });
  const inter = E.mesh(S[0], cellMat('interneurons'), { parent: root, instances: instances(small) }), astro = E.mesh(S[1], cellMat('astrocytes'), { parent: root, instances: instances(glia) });

  // ---- capillaries ----
  const V = new Wires(); for (let i = 0; i < 30; i++) { let [x, z] = inside(r, -.08), a = r() * TAU; const pts = [], y = r.range(-.16, .0), n = 9; for (let k = 0; k < n; k++) { pts.push([x, clamp(y + .07 * Math.sin(k * 1.3 + i), bowl(x, z) + .02, gelTop(x, z) - .012), z]); a += r.range(-.7, .7); const nx = x + Math.cos(a) * .1, nz = z + Math.sin(a) * .1; if (grey2(nx, nz) > -.05) a += 2.2; else { x = nx; z = nz; } } V.add(pts, .0085, { seg: 34, sides: 6, col: [r(), 0, 0, 1] }); }
  const caps = E.mesh(V.done(), E.material({ name: 'capillaries', color: C.blood, rough: .2, spec: .8, sss: .6, sssColor: '#ff1f30', rim: .5, rimColor: '#ffb0a0', uniforms: U, surf: `${GLSL}void surface(inout Surface s,FIn f){ float c=ramp(.25,.0,abs(fract(f.uv.x*16.-uTime*.8+f.col.r*3.)-.5)-.18); s.albedo=mix(vec3(1.,.10,.10),vec3(.75,.0,.08),c); s.emis=s.albedo*.14; s.albedo=mix(s.albedo,vec3(.3,.1,.2),uIll*.5); }` }), { parent: root });

  // ---- the jelly itself ----
  const gel = E.mesh(sheet(gelTop), E.material({ name: 'gel', blend: 'alpha', side: 'front', color: C.greyMatter, alpha: .6, rough: .22, spec: .75, sss: .7, sssColor: '#ff4a4a', rim: .16, rimPow: 2, rimColor: '#ffd3dc', uniforms: U,
    surf: `${GLSL}${WAVE}void surface(inout Surface s,FIn f){ float g0=f.uv.x, edge=smoothstep(-.115,-.012,g0), line=smoothstep(-.055,-.020,g0)*ramp(.012,-.006,g0), fr=f.uv.y; vec2 p=f.P.xz;
      vec2 w=vec2(vnoise(vec3(p*2.3,1.)),vnoise(vec3(p*2.3,9.)))-.5; vec2 q=p+w*.55; float streak=vnoise(vec3(q.x*13.,q.y*46.,uTime*.05)), streak2=vnoise(vec3(q.x*52.,q.y*15.,4.)), soft=vnoise(vec3(p*3.1,2.+uTime*.08));
      s.N=relief(s.N,vec3(f.P.x,uTime*.012,f.P.z),vec3(7.),.050); s.N=relief(s.N,vec3(f.P.x,uTime*.005,f.P.z),vec3(34.),.005);
      vec3 front=mix(vec3(.82,.025,.09),vec3(1.,.20,.19),soft), back=mix(vec3(.70,.02,.22),vec3(1.,.17,.34),soft); s.albedo=mix(back,front,fr); float th=streak*.55+streak2*.45; s.albedo=mix(s.albedo*.72,mix(s.albedo,vec3(1.,.50,.38),.45),smoothstep(.30,.78,th));
      float cap=(1.-fr)*ramp(-.80,-1.22,f.P.z); s.albedo=mix(s.albedo,vec3(1.,.62,.78),cap*.62); s.albedo=mix(s.albedo,vec3(1.,.34,.22),edge*.42); s.albedo=mix(s.albedo,vec3(1.,.80,.60),line*.80*(1.-.5*glowAt(f.P)*fr));
      float body=mix(mix(.72,.56,fr),mix(.34,.10,fr),uClose)*(.62+.76*th); s.alpha=sat(mix(body,.92,edge*edge))*(1.-smoothstep(.0,.03,g0)); float g=glowAt(f.P)*fr, crest=g*(1.-g)*4.;
      s.albedo*=mix(.92,mix(.42,.80,uClose),g); s.emis=s.albedo*(.05+.12*g)+(vec3(1.,.075,.050)*(.50+7.0*soft*th*th)+vec3(1.,.30,.17)*(line*1.9+4.*smoothstep(.62,.86,th)*soft))*g*(.92+.08*sin(uTime*1.9))*(1.-.80*uClose)+vec3(1.,.28,.20)*crest*.95; s.rough=.26+.16*streak; s.albedo=cold(s.albedo,vec3(1.,.9,1.25),uIll*.7); ${HOLE} }` }), { parent: root, order: 1 });
  const all = [floor, felt, inter, astro, caps, gel]; return { nodes: all, update(t, p) { for (const m of all) m.set({ uGlow: p.hornGlow, uDim: p.dim, uIll: p.ill, uClose: p.close }); }, stats: `${W.tris + V.tris} fibre triangles` };
}
