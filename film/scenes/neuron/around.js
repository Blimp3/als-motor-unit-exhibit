// Neuron scene: the neighbourhood. Astrocytes, microglia, a capillary, the first myelin sleeves with the oligodendrocyte that wraps them, neighbour axons
// that run alongside; far behind them a soft landscape of other neurons, flowing fibre tracts and round out-of-focus lights; drifting motes.
import { C } from '../../palette.js';
import { rgb, rng, mad, norm, add, sub, mul, quat, mix3, dot, len, noise3, lerp, clamp, curve } from '../../../engine/math.js';
import { ico, lathe, sphere, instances, computeNormals } from '../../../engine/geo.js';
import { prim } from '../../../engine/sdf.js';
import { skin, tubes, wander, join, limbs, byThickness, frames } from './mesher.js';
import { DIM, axonCurve, axonAt, axonS } from './layout.js';
import { SWAY, VEIL, FINE, GOLD, DETAIL, TILT, FADE } from './glsl.js';

const fix = v => Number(v).toFixed(4), v3 = (hex, g = 1) => `vec3(${rgb(hex, g).map(v => v.toFixed(4)).join(',')})`;
/** Support cells: position, size and turn. The first of each kind is the one the camera and the label use. */
export const PLACE = {
  astro: [{ p: [4.5, -3.5, -1.0], s: 1.0 }, { p: [-4.2, 3.6, 0.6], s: 0.95 }, { p: [2.9, 3.6, -2.6], s: 1.05 }, { p: [-5.6, -3.3, -1.8], s: 1.1 }, { p: [7.4, 2.3, -3.0], s: 1.1 }],
  micro: [{ p: [3.6, 1.9, -0.7], s: 0.9 }, { p: [-3.0, -2.7, 1.8], s: 0.85 }, { p: [6.2, -1.9, -1.0], s: 0.9 }, { p: [0.2, 4.0, 0.4], s: 0.8 }, { p: [-6.6, 1.2, 0.8], s: 0.9 }],
  oligo: { p: [12.9, 1.75, -1.7], s: 1 },   // wraps our sleeves and its neighbours', as in the real spinal cord
  // neighbour axons: they come out of the haze and swing in beside ours, so the picture always leads to the right
  kin: [
    { c: '#6a4dff', r: 0.34, pts: [[-6, 9.5, -15], [3, 6.4, -10], [9.5, 3.4, -5.4], [15, 2.1, -3.4], [22, 1.5, -2.6], [34, 1.6, -2.4], [58, 2.2, -2.6]] }, { c: '#2f7dff', r: 0.40, pts: [[-8, 5.6, -18], [3, 3.8, -13], [10, 1.6, -7.6], [16, 0.7, -4.8], [24, 0.2, -3.6], [36, 0.3, -3.2], [58, 0.0, -3.4]] },
    { c: '#5a58ff', r: 0.30, pts: [[-6, -9.6, -14], [3, -6.6, -9.6], [9, -3.6, -4.8], [14.5, -2.2, -2.9], [22, -1.9, -2.0], [34, -2.0, -1.9], [58, -2.4, -2.2]] }, { c: '#19a7b8', r: 0.36, pts: [[-9, -5.2, -19], [3, -4.4, -14], [10, -2.6, -8.4], [16, -1.4, -5.6], [24, -1.1, -4.4], [36, -1.2, -4.0], [58, -1.0, -4.2]] },
    { c: '#8a5cff', r: 0.42, pts: [[-4, 13, -20], [5, 8.5, -14.5], [12, 4.9, -9.0], [18, 3.3, -6.2], [26, 2.6, -5.0], [38, 2.8, -4.8], [58, 3.0, -5.0]] },
  ],
  neurons: [{ p: [-13, 5.5, -13], s: 1.35 }, { p: [9.5, 7, -15], s: 1.6 }, { p: [15, -4.5, -13], s: 1.3 }, { p: [-7, -8, -16], s: 1.6 }, { p: [2, 2.5, -24], s: 1.9 }, { p: [24, 4, -20], s: 1.8 }],
};
const vesselCurve = curve([[-30, -7, -9], [-15, -6.6, -8], [-8, -5.2, -7.2], [-3.5, -4.6, -6.6], [1, -4.9, -7.0], [5, -5.6, -7.6], [9, -5.2, -8.4], [15, -6.4, -9], [30, -7, -11], [80, -9, -18]]);

/** A star of branching arms. Returns chains for skin() / limbs() plus fine processes for tubes(). */
function star(seed, { arms, body, r0, len: L0, levels, fork, spread, curl, tip, hairs = 0, hair = 0.006, hairLen = 0.4 }) {
  const R = rng(seed), chains = [], hair_ = [];
  const go = (p, d, r, L, lev, s0) => {
    const n = Math.max(6, Math.round(L / 0.1)), pts = [p], rs = [r * (lev ? 1 : 1.7)], s = [s0], sd = R() * 70, end = lev >= levels ? tip : r * 0.6; let q = p, dir = d;
    for (let i = 1; i <= n; i++) { const u = i / n, w = [noise3(q[0] * 1.7 + sd, q[1] * 1.7, q[2] * 1.7), noise3(q[0] * 1.7, q[1] * 1.7 + sd, q[2] * 1.7 + 9), noise3(q[0] * 1.7 + 33, q[1] * 1.7, q[2] * 1.7 + sd)]; dir = norm(mad(mad(dir, w, curl), norm(q), 0.04)); q = mad(q, dir, L / n); pts.push(q); rs.push(Math.max(tip, (lev ? lerp(r, end, u) : lerp(r * 1.7, end, 1 - Math.pow(1 - u, 2.2))) * (1 + 0.10 * noise3(sd + i * 0.8, 1, 2))) * (lev >= levels ? 1 - 0.8 * Math.pow(u, 2.5) : 1)); s.push(s0 + L * u); }   // the last twigs run out to a point
    chains.push({ pts, r: rs, s, tree: 0, code: 0, depth: lev, kind: 1, seed: R(), tip: lev >= levels });
    const m = Math.round(hairs * (lev >= levels ? 1.5 : lev ? 1 : 0.5)); for (let h = 0; h < m; h++) { const i = 1 + Math.floor((h + R()) / m * (n - 1)), k = Math.floor(hairLen / 0.045 * R.range(0.6, 1.3)); hair_.push({ pts: wander(pts[i], norm(add(mul(dir, 0.5), R.dir())), k, 0.045, { curl: 0.62, freq: 3.4, seed: h + chains.length * 9 }), r: u => hair * (1.2 - u), col: [1, 1, 1, 1], id: [0, 0, 9, 1], w: [0, 1, R(), hair] }); }
    if (lev < levels) for (let k = 0, m = fork[lev]; k < m; k++) go(mad(q, dir, -0.02), norm(add(dir, mul(R.dir(), spread))), rs[n] * (k ? 0.78 : 0.95), L * R.range(0.6, 0.85), lev + 1, s0 + L);
  };
  for (let i = 0; i < arms; i++) { const y = 1 - 2 * (i + 0.5) / arms, a = i * 2.399963 + seed, q = Math.sqrt(1 - y * y), d = norm(add([q * Math.cos(a), y, q * Math.sin(a)], mul(R.dir(), 0.35))); go(mul(d, body[0] * 0.35), d, r0 * R.range(0.7, 1.2), L0 * R.range(0.7, 1.25), 0, 0); }
  return { chains, hairs: hair_, blobs: [{ c: [0, 0, 0], R: Math.max(...body), k: 0.12, f: prim.ellipsoid([0, 0, 0], body) }] };
}
/** Thick arms in one skin with the body, thin ones as tubes, hairs on top. */
function starGeo(s, { h, thin, web = 1.6, kMax = 0.16, sides = 6 }) { const b = byThickness(s.chains, thin), g = join(skin({ chains: b.thick, blobs: s.blobs, h, web, kMax }), limbs(b.thin, sides, 1)); return s.hairs.length ? join(g, tubes(s.hairs, 4)) : g; }

/** glia 0 → calm green, 1 → warm amber: fewer, thicker arms that lean gently towards the neuron. */
const GLIA_VERT = SWAY + FINE + `
void deform(inout vec3 p,inout vec3 n,VIn v){float hair=step(8.5,aSkI.z),r=mix(v.uv.y,aSkW.w*(1.2-v.uv.y),hair);p+=n*uGlia*uThick*mix(min(max(r,.010),.07),0.,hair);p+=.022*sin(uTime*.7+p.yzx*3.+v.dat.x*40.)*smoothstep(.2,1.4,length(p));vDat=vec4(v.dat.x,length(v.pos),hair,1.);vUV.x=r;}
void deformWorld(inout vec3 p,inout vec3 n,VIn v){vec3 to=normalize(-v.ipos),d=p-v.ipos;float l=length(d),face=max(dot(d/max(l,1e-3),to),0.);p+=to*uGlia*uLean*smoothstep(.25,2.4,l)*(.2+face*face)*(1.+.12*sin(uTime*.9+v.dat.x*30.));p+=sway(v.ipos,uTime)-v.ipos;vDat.w=fine(p,n,vUV.x*iPos.w);}
`;

export function buildAround(E) {
  const R = rng(404), nodes = [], M = {}, turn = () => { const q = [R.gauss(), R.gauss(), R.gauss(), R.gauss()], l = Math.hypot(...q); return q.map(v => v / l); };

  // ---- astrocytes: star-shaped, bushy, silky
  const as = star(12, { arms: 10, body: [0.25, 0.21, 0.22], r0: 0.062, len: 1.05, levels: 2, fork: [2, 2], spread: 0.7, curl: 0.24, tip: 0.009, hairs: 6, hair: 0.0064, hairLen: 0.46 }), aGeo = starGeo(as, { h: 0.034, thin: 0.045 });
  const gliaSurf = (calm, deep, tipc, warm, warmDeep) => FADE + VEIL + `
void surface(inout Surface s,FIn f){
  float l=f.dat.y,hair=f.dat.z; veil(f.dat.w*smoothstep(.12,.5,f.dat.w)*smoothstep(1.2,3.6,f.z)*mix(1.,.9-.5*uGlia,hair),2.);
  float b=fbm(f.L*4.+f.dat.x*9.),nv=sat(dot(f.N,f.V)),k=smoothstep(0.,1.,uGlia*1.25-.25*sat(l*.5)+.2*(b-.5))*.94; s.N=bump(s.N,f.P,b,.03);
  vec3 c=mix(${v3(deep)},${v3(calm)},smoothstep(.25,.75,b+.25*pow(1.-nv,2.)));c=mix(c,${v3(tipc)},smoothstep(.4,2.6,l)*.5);vec3 w=mix(${v3(warmDeep)},${v3(warm)},smoothstep(.25,.75,b+.3*pow(1.-nv,2.)));s.albedo=mix(c,w,k)*mix(1.,.72,hair);
  s.sssCol=mix(${v3(deep)}*1.2,${v3(warmDeep)}*1.2,k);s.rimCol=mix(${v3(tipc)},${v3('#ffe2a8')},k);s.emis+=s.albedo*(.03+.22*k*(.7+.3*sin(uTime*1.1+f.dat.x*20.)))*(1.-smoothstep(.0,.9,l));}`;
  const GU = { uGlia: 0, uLean: 0.4, uThick: 0.36 };
  M.astro = E.mesh(aGeo, E.material({ name: 'astrocyte', color: C.astro, sss: 0.85, sssColor: '#0c7f5a', trans: 0.6, rough: 0.38, rim: 0.5, rimPow: 2.4, uniforms: GU, vert: GLIA_VERT, surf: gliaSurf('#34c48a', '#07585a', '#a8f7c0', '#f2c08c', '#a85a4c') }), { instances: instances(PLACE.astro.map((a, i) => ({ pos: a.p, scale: a.s, rot: i ? turn() : [0.12, 0.3, 0.05, 0.94], dat: [i ? R() : 0.31, 0, 0, 0] }))) });
  // ---- microglia: small bodies, delicate ramified arms
  const mg = star(33, { arms: 7, body: [0.15, 0.095, 0.1], r0: 0.027, len: 0.42, levels: 3, fork: [2, 2, 2], spread: 0.85, curl: 0.42, tip: 0.0055, hairs: 1.4, hair: 0.0045, hairLen: 0.22 }), mGeo = starGeo(mg, { h: 0.026, thin: 0.03, kMax: 0.08, sides: 5 });
  M.micro = E.mesh(mGeo, E.material({ name: 'microglia', color: C.microglia, sss: 0.85, sssColor: '#1f8f86', trans: 0.5, rough: 0.36, rim: 0.55, rimPow: 2.3, uniforms: { ...GU, uThick: 0.7, uLean: 0.3 }, vert: GLIA_VERT, surf: gliaSurf(C.microglia, '#2a9d8c', '#e2ffe9', '#f5b79a', '#a84f62') }), { instances: instances(PLACE.micro.map((a, i) => ({ pos: a.p, scale: a.s * 1.2, rot: turn(), dat: [R(), 0, 0, 0] }))) });

  // ---- capillary, deep in the haze, with red cells sliding through
  const vp = Array.from({ length: 300 }, (_, i) => vesselCurve.at(i / 299)), vessel = computeNormals(tubes([{ pts: vp, r: u => 0.46 * (1 + 0.09 * noise3(u * 44, 3, 1) + 0.22 * Math.exp(-Math.pow((u - 0.42) * 70, 2)) + 0.18 * Math.exp(-Math.pow((u - 0.6) * 80, 2))), col: [1, 1, 1, 1] }], 24), false);
  M.vessel = E.mesh(vessel, E.material({ name: 'capillary', side: 'double', color: C.capillary, sss: 0.9, sssColor: '#a0184a', trans: 0.7, rough: 0.3, rim: 0.75, rimPow: 2.2, rimColor: '#ff9e8a', uniforms: { uSick: 0 }, surf: FADE + VEIL + `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),b=fbm(f.P*1.4);bool inner=!gl_FrontFacing;veil(inner?1.:mix(.30,.95,pow(1.-nv,1.2)),3.);s.N=bump(s.N,f.P,b,.06);s.albedo=mix(${v3('#5c0f3c')},${v3('#c23f66')},b);if(inner)s.albedo*=.45;s.albedo=mix(s.albedo,s.albedo*vec3(.62,.6,.95),uSick*.6);}` }), { shadow: false });
  const disc = lathe([[0.001, -0.1], [0.3, -0.13], [0.62, -0.2], [0.86, -0.18], [1, 0], [0.86, 0.18], [0.62, 0.2], [0.3, 0.13], [0.001, 0.1]], 18), nR = 84, rb = { count: nR, pos: new Float32Array(nR * 4), rot: new Float32Array(nR * 4) }, sd = Array.from({ length: nR }, () => [R(), R(), R()]);
  M.blood = E.mesh(disc, E.material({ name: 'red-cell', color: '#d83a52', sss: 0.8, sssColor: '#a00a2a', rough: 0.35, rim: 0.4, rimColor: '#ffb0a0', surf: FADE + `void surface(inout Surface s,FIn f){s.N=bump(s.N,f.P,vnoise(f.P*9.),.01);}` }), { shadow: false, instances: { ...rb, pos: rb.pos, rot: rb.rot } });
  M.flow = t => { for (let i = 0; i < nR; i++) { const u = ((i + 0.6 * sd[i][0]) / nR + t * 0.007) % 1, f = vesselCurve.frame(u), a = sd[i][1] * 6.28 + t * 0.4, o = 0.15 * sd[i][2], p = [0, 1, 2].map(k => f.p[k] + (f.n[k] * Math.cos(a) + f.b[k] * Math.sin(a)) * o), q = quat.between([0, 1, 0], norm(add(f.t, mul(f.n, Math.sin(a * 1.3) * 0.8)))); rb.pos.set([...p, 0.27], i * 4); rb.rot.set(q, i * 4); } M.blood.stream(rb); };

  // ---- myelin: cream-white pearl, wrapped in many thin turns, with the little end loops beside each gap
  const sleeve = (x0, x1) => { const n = x0 < 25 ? 200 : 80, pts = [], L0 = DIM.axonLength - 0.55, u0 = (x0 - 0.55) / L0, u1 = (x1 - 0.55) / L0, at = i => { const u = i / (n - 1); return u - 0.125 * Math.sin(u * 6.2832); }; for (let i = 0; i < n; i++) pts.push(axonCurve.at(lerp(u0, u1, at(i)))); const L = x1 - x0;
    return { pts, r: q => { const i = Math.round(q * (n - 1)), w = at(i) * L, e = Math.min(w, L - w), k = clamp(e / 0.85), loops = 0.013 * Math.sqrt(Math.abs(Math.sin(e * 36))) * Math.pow(1 - clamp((e - 0.04) / 0.62), 0.7); return 0.172 + (DIM.myelinR - 0.172) * (1 - Math.pow(1 - k, 2.4)) * (1 + 0.045 * noise3(w * 1.1, x0, 3) + 0.02 * noise3(w * 3.3, x0, 8)) + loops; }, col: [axonS(x0), 0, 0, 1], w: [R(), L, 0, 0] }; };
  const sl = []; for (let x = DIM.myelinStart; x < DIM.axonLength - 5; x += DIM.myelinLen + DIM.nodeGap) sl.push(sleeve(x, Math.min(DIM.axonLength, x + DIM.myelinLen)));
  M.myelin = E.mesh(computeNormals(tubes(sl, 32), false), E.material({ name: 'myelin', color: C.myelin, sss: 0.35, sssColor: '#c9bdf0', trans: 0.1, rough: 0.26, spec: 0.85, rim: 0.4, rimPow: 3, rimColor: C.myelinSheen, uniforms: { uFire: -99, uSick: 0 }, vert: SWAY + `void deform(inout vec3 p,inout vec3 n,VIn v){vDat=vec4(v.col.x+v.uv.x-uFire,min(v.uv.x,aSkW.y-v.uv.x),v.uv.x,0.);p=sway(p,uTime);}`, surf: FADE + GOLD + DETAIL + TILT + `
void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),b=fbm(f.L*vec3(1.3,3.2,3.2)),e=f.dat.y,ang=atan(f.L.z-.1,f.L.y+.35),end=1.-smoothstep(.05,1.0,e);
  // the wraps: fine lines that run slightly askew around the sleeve, and one soft outer seam
  float lay=mix(.5,.5+.5*sin(ang*2.+f.dat.z*61.+b*16.),seen(f.L,12.)),turns=mix(.5,lay,.16+.60*end),seam=ramp(.16,.0,abs(fract(ang/6.2832-f.dat.z*.16+.10*b)-.5)*2.-.02),silk=vnoise(vec3(f.dat.z*1.1,ang*5.,b*3.));
  s.N=bump(s.N,f.P,b*1.3+.12*turns+.10*silk-.14*seam,.030*smoothstep(.12,.6,nv));
  vec3 cream=${v3('#fdfbe6')},butter=${v3('#e9e2b4')},lilac=${v3('#9aa4ff')};s.albedo=mix(butter,cream,smoothstep(.28,.66,b+.18*(silk-.5)))*(.54+.22*turns+.10*silk);
  vec3 film=.5+.5*cos(6.2831*(vec3(.02,.30,.62)+1.1*nv+.5*b));s.albedo*=mix(vec3(1.),film*.5+.74,.24);s.albedo=mix(s.albedo,lilac,pow(1.-nv,1.6)*.66+.12*(1.-smoothstep(.3,.6,b)));s.albedo*=1.-.14*seam;s.albedo=mix(s.albedo,butter*.8,(1.-smoothstep(.0,.5,e))*.45);
  s.albedo=mix(s.albedo,s.albedo*vec3(.72,.7,.9),uSick*.6); s.rough=mix(.95,s.rough,smoothstep(.10,.55,nv));   // no hot glints along the outline
  // the message passes underneath: the sleeve glows like a lampshade
  float d=f.dat.x+.14*(1.-nv),m=d>0.?exp(-d*d*9.):.75*exp(d*1.7)+.25*exp(d*.6);m*=.20+1.05*pow(nv,1.6);m*=.72+.45*turns+.22*silk;s.albedo*=1.-.8*sat(m*1.3);s.emis+=goldLight(m*1.9);}` }), { shadow: false });   // no self-shadow: on such a smooth sleeve it would only draw a hard step

  // ---- neighbour axons: one tube each, its radius pinches at every gap; coloured sleeves, a warm belt at each gap
  const PER = 3.9, GAP = 0.30, kin = PLACE.kin.map((K, i) => { const cv = curve(K.pts), L = cv.length, n = Math.round(L / 0.13); return { pts: Array.from({ length: n }, (_, j) => cv.at(j / (n - 1))), r: u => { const s = u * L + i * 1.7, m = s - PER * Math.floor(s / PER), e = Math.min(m, PER - m), k = clamp((e - GAP / 2) / 0.75); return e < GAP / 2 ? K.r * 0.40 : K.r * (0.52 + 0.48 * (1 - Math.pow(1 - k, 2.4))) * (1 + 0.06 * noise3(s * 0.8, i * 7, 2)); }, col: [...rgb(K.c), 1], w: [i * 1.7, R(), 0, 0] }; });
  M.kin = E.mesh(computeNormals(tubes(kin, 14), false), E.material({ name: 'kin-axon', vertexColor: true, color: '#ffffff', sss: 0.6, sssColor: '#4a3ad0', trans: 0.3, rough: 0.3, spec: 0.7, rim: 0.55, rimPow: 2.4, rimColor: '#cfe0ff', uniforms: { uSick: 0 }, vert: SWAY + `void deform(inout vec3 p,inout vec3 n,VIn v){float s=v.uv.x+aSkW.x,m=mod(s,${fix(PER)});vDat=vec4(min(m,${fix(PER)}-m),s,aSkW.y,0.);p=sway(p,uTime);}`, surf: FADE + `
void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),b=fbm(f.L*vec3(1.2,2.6,2.6)),gap=1.-smoothstep(${fix(GAP / 2 - 0.03)},${fix(GAP / 2 + 0.03)},f.dat.x),end=1.-smoothstep(.1,.8,f.dat.x),rings=.5+.5*sin(f.dat.y*70.);
  s.N=bump(s.N,f.P,b+.1*rings*end,.03*smoothstep(.1,.6,nv));s.rough=mix(.95,s.rough,smoothstep(.10,.55,nv));
  vec3 c=s.albedo;s.albedo=mix(c*c*.55,c,smoothstep(.25,.7,b))*(.62+.25*rings*end);s.albedo=mix(s.albedo,min(c+.35,vec3(1.)),pow(1.-nv,2.)*.55);s.albedo=mix(s.albedo,${v3('#ff8a3c')},gap*.85);s.sssCol=c*.8;
  s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.33)))*vec3(.62,.66,1.05),uSick*.6);
  // now and then a faint message runs here too
  float x=f.dat.y*.045-uTime*(.16+.05*f.dat.z)+f.dat.z*7.,d=fract(x);s.emis+=${v3('#ffb04a')}*exp(-d*26.)*smoothstep(0.,.02,d)*(.15+.5*pow(nv,2.))*(1.-.7*uSick)*.8;}` }), { shadow: false });

  // ---- the oligodendrocyte: a small round body whose arms end as flat cuffs on several sleeves
  const O = PLACE.oligo.p, onto = (q, side) => { const a = axonAt(q), d = norm(sub(O, a)); return mad(a, norm(add(d, side)), DIM.myelinR * 0.93); }, kinAt = (i, x) => { const cv = curve(PLACE.kin[i].pts); let b = null, m = 1e9; for (let j = 0; j <= 200; j++) { const p = cv.at(j / 200), e = Math.abs(p[0] - x); if (e < m) { m = e; b = p; } } return mad(b, norm(sub(O, b)), PLACE.kin[i].r * 0.9); };
  const ends = [onto(9.7, [0, 0.2, 0.3]), onto(13.6, [0, 0.1, 0.5]), onto(15.4, [0, 0.4, 0.2]), onto(18.7, [0, 0.3, 0.2]), kinAt(0, 14.4), kinAt(0, 10.6), kinAt(1, 16.2), kinAt(4, 14.5), kinAt(2, 15.0)], ochains = ends.map((e, k) => { const n = 26, d = sub(e, O), L = len(d), dir = norm(d), p0 = mad(O, dir, 0.1), nrm = norm(add(sub(O, e), [0, 0.9 * L * (k % 2 ? 0.25 : 0.5), 0])), h1 = mad(mad(O, dir, L * 0.36), norm(add([0, 1, 0.35], mul(R.dir(), 0.8))), L * 0.20), h2 = mad(e, nrm, L * 0.30), pts = [], r = [], s = []; for (let i = 0; i <= n; i++) { const t = i / n, q = 1 - t, w = 0.05 * Math.sin(t * Math.PI); pts.push([0, 1, 2].map(x => q * q * q * p0[x] + 3 * q * q * t * h1[x] + 3 * q * t * t * h2[x] + t * t * t * e[x] + w * noise3(i * 0.35, k * 5, x * 9))); r.push(0.026 + 0.085 * Math.pow(1 - t, 4) + 0.055 * Math.pow(t, 9) + 0.006 * noise3(i * 0.6, k, 4)); s.push(t * L); } return { pts, r, s, tree: 0, code: 0, depth: 0, kind: 1, seed: R(), tip: false }; });
  const og = skin({ chains: ochains, blobs: [{ c: O, R: 0.36, k: 0.12, f: prim.ellipsoid(O, [0.35, 0.29, 0.30]) }, { c: add(O, [0.14, -0.08, 0.06]), R: 0.26, k: 0.12, f: prim.ellipsoid(add(O, [0.14, -0.08, 0.06]), [0.25, 0.22, 0.22]) }], h: 0.036, web: 1.8, kMax: 0.2 });
  M.oligo = E.mesh(og, E.material({ name: 'oligodendrocyte', color: C.astro, sss: 0.85, sssColor: '#1a8f7a', trans: 0.6, rough: 0.32, spec: 0.7, rim: 0.6, rimPow: 2.3, uniforms: { uGlia: 0, uFire: -99 }, vert: SWAY + `void deform(inout vec3 p,inout vec3 n,VIn v){vDat.x=v.uv.x;p+=n*.012*sin(uTime*1.1+v.pos.x*3.)*aSkW.x;p=sway(p,uTime);}`, surf: FADE + DETAIL + `
void surface(inout Surface s,FIn f){const vec3 O=vec3(${O.map(fix)});float l=length(f.L-O),nv=sat(dot(f.N,f.V)),b=fbm(f.L*3.4),g=vnoise(f.L*21.);s.N=bump(s.N,f.P,b+.12*g*seen(f.L,21.),.035);
  vec3 c=mix(${v3('#0b6a63')},${v3('#5fdcae')},smoothstep(.25,.75,b+.3*pow(1.-nv,2.)));c=mix(c,${v3('#f3f2c8')},smoothstep(.9,3.2,l)*.62);   // green like all support cells, creamy where it turns into myelin
  float core=exp(-l*l*26.)*pow(nv,2.);c=mix(c,${v3('#2f7fd0')},core*.6);
  s.albedo=mix(c,mix(${v3('#a85a4c')},${v3('#f2c08c')},b),uGlia*.9);s.sssCol=mix(${v3('#149a80')},${v3('#a85a4c')},uGlia*.9);s.rimCol=mix(${v3('#d8ffe8')},${v3('#ffe2a8')},uGlia);s.emis+=s.albedo*(.05+.10*exp(-l*l*3.)*(1.+.3*sin(uTime*1.1)));}` }), { shadow: false });


  // ---- far away: other neurons, fibre tracts and lights, soft in the haze
  const tcol = ['#7a4fe0', '#3f7ae0', '#c04f9a', '#2fa0c0', '#8a5ae8'], fcol = ['#8f5cff', '#7a6cff', '#5a86ff', '#b06bff', '#6f8cff', '#9a6bff'], far = star(71, { arms: 9, body: [1.05, 0.85, 0.85], r0: 0.26, len: 2.4, levels: 3, fork: [2, 2, 2], spread: 0.5, curl: 0.18, tip: 0.03 }), fGeo = starGeo(far, { h: 0.16, thin: 0.17, web: 1.5, kMax: 0.5, sides: 6 });
  const farMat = { sss: 0.8, sssColor: '#5a1fa0', trans: 0.8, rough: 0.5, rim: 0.7, rimPow: 1.8, rimColor: '#ffd0e4' };
  M.far = E.mesh(fGeo, E.material({ name: 'far-neuron', instanceColor: true, color: '#ffffff', ...farMat, uniforms: { uSick: 0 }, vert: `void deform(inout vec3 p,inout vec3 n,VIn v){p+=.05*sin(uTime*.35+p.yzx*.8+v.dat.x*20.)*length(p)*.3;vDat.y=length(v.pos);}`, surf: FADE + `void surface(inout Surface s,FIn f){float b=vnoise(f.L*2.2),core=exp(-f.dat.y*f.dat.y*.9);s.albedo*=.5+.6*b;s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.33)))*vec3(.7,.75,1.2),uSick*.7);s.sssCol=s.albedo*.8;s.emis+=s.albedo*(.10+.55*core*(.8+.2*sin(uTime*.6+f.dat.x*30.)))*(1.-.6*uSick);}` }), { shadow: false, instances: instances(PLACE.neurons.map((a, i) => ({ pos: a.p, scale: a.s, rot: turn(), col: rgb(fcol[i % 6]), dat: [R(), 0, 0, 0] }))) });
  // tracts: bundles of parallel fibres that sweep through the depth in long curves
  const ways = [[[-34, 9, -16], [-14, 7, -14], [2, 9.5, -17], [18, 6, -15], [44, 10, -18]], [[-34, -3, -22], [-12, -1, -20], [6, -4.5, -19], [22, -1, -21], [46, -5, -24]], [[-30, -12, -12], [-12, -9, -13], [6, -8.6, -12], [22, -11, -14], [48, -8, -16]], [[-6, -20, -20], [-4, -7, -19], [3, 4, -21], [13, 13, -20], [24, 26, -24]], [[-28, 18, -22], [-12, 8, -21], [-1, 0, -22], [12, -4, -20], [40, -16, -22]]].map(curve), fib = [];
  ways.forEach((c, w) => { const P = Array.from({ length: 64 }, (_, i) => c.at(i / 63)), F = frames(P), base = rgb(tcol[w]), other = rgb(tcol[(w + 2) % 5]); for (let k = 0; k < 13; k++) { const a0 = R() * 6.28, q = 1.5 * Math.sqrt(R()), tw = R.range(-1.5, 1.5), s1 = R() * 60; fib.push({ pts: P.map((p, i) => { const u = i / 63, a = a0 + tw * u, r = q * (1 + 0.5 * noise3(s1, u * 5, w)); return mad(mad(p, F[i].n, Math.cos(a) * r), F[i].b, Math.sin(a) * r); }), r: (v => () => v)(R.range(0.03, 0.10)), col: [...mix3(base, other, R()), 1], w: [R(), 0, 0, 0] }); } });
  M.fibres = E.mesh(tubes(fib, 6), E.material({ name: 'far-fibre', vertexColor: true, color: '#ffffff', ...farMat, rim: 0.4, uniforms: { uSick: 0, uSyn: 0 }, vert: `void deform(inout vec3 p,inout vec3 n,VIn v){p+=.14*sin(uTime*.3+p.yzx*.35+aSkW.x*30.);}`, surf: FADE + `void surface(inout Surface s,FIn f){s.albedo=mix(s.albedo*.8,vec3(dot(s.albedo,vec3(.33)))*vec3(.6,.7,1.2),uSick*.7);s.sssCol=s.albedo*.8;}` }), { shadow: false });
  // lights: big soft discs, as a wide lens draws points it is not focused on
  const lights = Array.from({ length: 90 }, () => { const z = R.range(-30, -9), w = 9 + -z * 0.55; return { pos: [R.range(-w, w * 1.5), R.range(-w * 0.6, w * 0.6), z], scale: R.range(0.10, 0.42) * (0.6 - z * 0.03), col: rgb(R.pick(['#ffb4d8', '#ff9ec8', '#b79aff', '#8fb6ff', '#ffc9a0', '#ff7fb8'])), dat: [R(), R(), R(), 0] }; });
  M.lights = E.mesh(sphere(1, 20, 12), E.material({ name: 'far-light', blend: 'add', side: 'front', instanceColor: true, color: '#000000', rough: 1, spec: 0, sss: 0, rim: 0, uniforms: { uSick: 0, uDim: 1 }, vert: `void deformWorld(inout vec3 p,inout vec3 n,VIn v){p+=.5*vec3(sin(uTime*.12+v.dat.x*40.),sin(uTime*.10+v.dat.y*40.),0.);}`, surf: `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),r=sqrt(1.-nv*nv),e=(1.-smoothstep(.86,1.,r))*(.62+.38*smoothstep(.55,.9,r));s.emis=mix(f.icol.rgb,vec3(.35,.5,1.),uSick*.6)*e*uDim*(.030+.075*f.dat.z*f.dat.z)*(.75+.25*sin(uTime*(.4+f.dat.y*.5)+f.dat.x*50.));s.N=f.V;}` }), { order: 1, instances: instances(lights) });

  // ---- motes in the fluid
  M.motes = E.mesh(ico(1, 1), E.material({ name: 'mote', blend: 'add', color: '#000000', rough: 1, spec: 0, sss: 0, rim: 0, uniforms: { uSick: 0 }, vert: `void deformWorld(inout vec3 p,inout vec3 n,VIn v){vec3 q=v.dat.xyz*vec3(40.,70.,90.);p+=vec3(.5*sin(uTime*.13+q.x)+.05*uTime*(v.dat.x-.3),.45*sin(uTime*.11+q.y)+.12*sin(uTime*.5+q.z),.4*sin(uTime*.12+q.z));}`, surf: `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V)),tw=.55+.45*sin(uTime*(.6+f.dat.y)+f.dat.x*50.);s.emis=mix(${v3('#ffd0e0')},${v3('#9fc4ff')},max(uSick,step(.7,f.dat.z)))*pow(nv,2.5)*tw*.7;s.alpha=smoothstep(.3,1.5,f.z);}` }), { order: 9, instances: instances(Array.from({ length: 700 }, () => ({ pos: [R.range(-11, 15), R.range(-7, 7), R.range(-9, 9)], scale: 0.008 + 0.022 * Math.pow(R(), 3), dat: [R(), R(), R(), 0] }))) });

  nodes.push(M.astro, M.micro, M.vessel, M.blood, M.myelin, M.kin, M.oligo, M.far, M.fibres, M.lights, M.motes);
  return { nodes, M };
}
