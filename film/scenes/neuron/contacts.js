// Neuron scene: everything that sits on the membrane. Synaptic boutons (pink = excitatory, blue = inhibitory), the thin axons that bring them in as
// graceful bundles, and dendritic spines.
import { C } from '../../palette.js';
import { rgb, rng, mad, norm, add, sub, mul, cross, quat, mix3, dot, len, lerp, noise3 } from '../../../engine/math.js';
import { lathe, instances } from '../../../engine/geo.js';
import { scatter, tubes, wander, rounded, frames } from './mesher.js';
import { WIN, DIM } from './layout.js';
import { SWAY, SPARK, WINDOW, VEIL, GOLD, FINE, FADE } from './glsl.js';
import { LIFE } from './membrane.js';

export const COUNT = { boutons: 1750, twigBoutons: 1250, spines: 1500, twigSpines: 1500, threads: 210 };
/** Bundles of incoming axons: where each one reaches the cell (direction from the centre). Kept away from the window and the axon. */
export const TRACTS = [[-0.78, 0.6, -0.1], [-0.15, 0.95, -0.25], [0.42, 0.86, -0.3], [-0.95, -0.02, -0.45], [-0.7, -0.68, 0.12], [0.12, -0.95, -0.1], [0.5, 0.5, -0.75], [-0.5, 0.45, -0.8], [-0.4, -0.6, -0.75]];
const v3 = (hex, g = 1) => `vec3(${rgb(hex, g).map(v => v.toFixed(4)).join(',')})`;

/** A bud pressed onto the skin: a wide foot, a full round shoulder, a short neck where its axon arrives (radius, height). */
const BOUTON = [[0.01, -0.06], [0.66, -0.06], [0.9, 0.03], [1.0, 0.2], [0.97, 0.4], [0.82, 0.6], [0.56, 0.75], [0.31, 0.84], [0.17, 0.95], [0.11, 1.12], [0.05, 1.35]];
const SPINE = [[0.2, -0.05], [0.1, 0.12], [0.07, 0.42], [0.1, 0.64], [0.27, 0.76], [0.33, 0.93], [0.22, 1.08], [0.01, 1.13]];

/** Things rooted on the skin follow it when it sways and when a branch thins. iDat = (seed, s, local radius, body) */
const ROOTED = `
void deformWorld(inout vec3 p,inout vec3 n,VIn v){vec3 up=qrot(iRot,vec3(0,1,0));p-=up*v.dat.z*uSick*(1.-v.dat.w)*(.22+.42*vnoise(v.ipos*2.1));p+=sway(v.ipos,uTime)-v.ipos;}
`;
/** Even places on the thin branches: {p, n, uv, id, w}, like scatter(). */
function twigSites(list, count, seed, keep) {
  const R = rng(seed), F = list.map(c => frames(c.pts)), L = list.map(c => c.s[c.s.length - 1] - c.s[0]), acc = []; let sum = 0; for (const l of L) acc.push(sum += l); const out = [];
  for (let n = 0; n < count * 4 && out.length < count; n++) { const x = R() * sum, i = acc.findIndex(a => a >= x), c = list[i], u = R.range(0.04, 0.97) * (c.pts.length - 1), k = Math.min(c.pts.length - 2, Math.floor(u)), t = u - k, a = R() * 6.2832, f = F[i][k], d = norm(add(mul(f.n, Math.cos(a)), mul(f.b, Math.sin(a)))), r = lerp(c.r[k], c.r[k + 1], t), s = lerp(c.s[k], c.s[k + 1], t); if (keep && !keep(s, r, R)) continue; out.push({ p: mad(mad(c.pts[k], sub(c.pts[k + 1], c.pts[k]), t), d, r), n: d, uv: [s, r], id: [c.tree, c.code, c.depth, 1], w: [0, 0, 0, 0] }); }
  return out;
}

export function buildContacts(E, M) {
  const R = rng(21), pink = rgb(C.synapseIn), blue = rgb(C.synapseInhib), rose = rgb('#ff6fae'), lilac = rgb('#d99bff'), sky = rgb('#8fb8ff');
  // ---- boutons: dense on the body and thick branches, thinner further out, few in front of the nucleus
  const sites = [...scatter(M.body, COUNT.boutons, { seed: 11, gap: 0.085, keep: (p, n, uv, id, w, r) => { const front = dot(p, WIN) / len(p); return (id[3] < 1.5 || (w[0] > 0.6 && p[0] < 1.3)) && uv[0] < 7.5 && r() < (w[0] > 0.4 ? (p[2] > 0.2 ? Math.max(0.05, 0.62 - 0.62 * Math.max(0, (front - 0.35) / 0.5)) : 0.8) : 0.85 - uv[0] * 0.07); } }), ...twigSites(M.thin, COUNT.twigBoutons, 71, (s, r, q) => q() < 1.05 - s * 0.09)];
  const list = sites.map(q => { const body = q.w[0], inh = R() < (body > 0.4 ? 0.42 : 0.14), c = inh ? mix3(blue, sky, R() * 0.7) : mix3(pink, R() < 0.55 ? rose : lilac, R() * 0.7), s = (0.040 + 0.036 * R() * R()) * (q.uv[1] < 0.07 ? 0.62 : 1); return { q, inh, pos: mad(q.p, q.n, -0.004), rot: quat.mul(quat.between([0, 1, 0], norm(add(q.n, mul(R.dir(), 0.16)))), quat.axis([0, 1, 0], R() * 6.28)), scale: s, scl: [R.range(0.85, 1.3), R.range(0.75, 1.1), R.range(0.85, 1.3)], col: c, dat: [R(), q.uv[0], q.uv[1], body] }; });
  const bouton = E.material({
    name: 'bouton', instanceColor: true, color: '#ffffff', sss: 0.8, sssColor: '#c0408f', trans: 0.7, rough: 0.2, spec: 0.8, rim: 0.55, rimPow: 2.2, rimColor: '#ffe6f6', uniforms: LIFE,
    vert: SWAY + WINDOW(WIN, DIM.windowCos) + `
void deform(inout vec3 p,inout vec3 n,VIn v){
  float sd=v.dat.x,y=max(p.y-.7,0.)*step(v.icol.a,.75);p.y=min(p.y,mix(.76+.10*(p.y-.76),9.,step(v.icol.a,.75))); p.xz+=vec2(sin(sd*40.),cos(sd*40.))*y*y*.6; p.xz*=1.+.14*(vnoise(v.pos*1.3+sd*60.)-.5); p*=1.+.05*sin(uTime*(1.3+sd)+sd*50.);
  float gone=smoothstep(sd-.12,sd+.05,uSick*.62-.03); p*=1.-gone; p.y+=gone*.9*step(.001,1.-gone);
  // each contact speaks at its own moments: a quick flash that fades
  float r=.55+.9*hash11(sd*91.),x=uTime*r+sd*37.,k=floor(x),on=step(hash11(k*1.7+sd*311.),uSyn*.5); vDat.y=on*exp(-fract(x)/r*4.5)*smoothstep(0.,.06,fract(x)); vDat.z=v.pos.y; vDat.w=1.-smoothstep(.0,.5,windowAt(v.ipos));   // a bud goes when the skin under it opens
  float back=ramp(.10,-.25,dot(qrot(iRot,vec3(0.,1.,0.)),normalize(uEye-v.ipos)))*uIn; p*=1.-back;   // seen from inside, no cups poke through the skin
}` + ROOTED,
    surf: VEIL + GOLD + `
void surface(inout Surface s,FIn f){
  float y=f.dat.z; veil((1.-smoothstep(.95,1.3,y))*smoothstep(.15,.7,f.z)*f.dat.w,2.);
  // clear glass around a cloud of vesicles: pale and dense low down, glassy at the shoulder
  float nv=sat(dot(f.N,f.V)),w=worley(f.L*4.6+f.dat.x*20.).x,ves=(1.-smoothstep(.12,.40,w))*smoothstep(.25,.8,nv)*(1.-smoothstep(.45,.85,y));
  vec3 c=f.icol.rgb,dark=c*vec3(.60,.34,.80); s.albedo=mix(mix(dark,c,smoothstep(.0,.9,pow(1.-nv,1.1)+.35*y)),min(c*1.05+.25,vec3(1.)),ves*.6); s.sssCol=mix(dark,vec3(.30,.08,.50),.3);
  s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.33)))*vec3(.86,.82,1.05),uSick*.55); s.albedo*=.38+.62*smoothstep(-.04,.26,y); s.rimCol=min(c*1.2+.2,vec3(1.2));
  float m=f.dat.y*(.35+1.1*nv+.7*ves)*(1.-smoothstep(.2,1.3,y)); s.albedo*=1.-.8*sat(m); s.emis+=goldLight(m*1.15);
}`,
  });
  const nWin = p => dot(p, WIN) / len(p) > DIM.windowCos[0] - 0.14 && len(p) < 1.9 && p[2] > 0;

  // ---- spines
  const sp = [...scatter(M.body, COUNT.spines, { seed: 5, gap: 0.04, keep: (p, n, uv, id, w, r) => id[3] > 0.5 && id[3] < 1.5 && w[0] < 0.05 && uv[0] > 0.7 && r() < 0.4 + uv[0] * 0.12 }), ...twigSites(M.thin, COUNT.twigSpines, 17)];
  const spine = E.material({
    name: 'spine', color: C.nerve, sss: 0.8, sssColor: '#0a6cc8', trans: 0.6, rough: 0.35, rim: 0.6, rimColor: '#b8fff0', uniforms: LIFE,
    vert: SWAY + `void deform(inout vec3 p,inout vec3 n,VIn v){float sd=v.dat.x;p.xz+=vec2(sin(sd*60.),cos(sd*60.))*p.y*p.y*.3+.05*sin(uTime*1.7+sd*60.)*p.y;p*=1.-smoothstep(sd-.1,sd+.06,uSick*1.3-.04);vDat.y=v.pos.y;}` + ROOTED,
    surf: `void surface(inout Surface s,FIn f){float y=f.dat.y;s.albedo=mix(${v3('#0b7fae')},${v3(C.nerveTip)},smoothstep(.2,1.,y));float k=smoothstep(0.,.5,uSick);s.albedo=mix(s.albedo,${v3(C.sick)}*.7,k*.9);s.sssCol=mix(s.sssCol,${v3('#6a58b8')},k);s.rimCol=mix(s.rimCol,${v3('#a99ad8')},k);}`,
  });
  const spines = E.mesh(lathe(SPINE, 5), spine, { shadow: false, instances: instances(sp.map(q => ({ pos: mad(q.p, q.n, -0.006), rot: quat.between([0, 1, 0], norm(add(q.n, mul(R.dir(), 0.4)))), scale: R.range(0.045, 0.085) * (q.uv[1] < 0.06 ? 0.8 : 1), scl: [R.range(0.8, 1.3), 1, R.range(0.8, 1.3)], dat: [R(), q.uv[0], q.uv[1], q.w[0]] }))) });

  // ---- incoming axons. Each tract is one long guide; its axons run side by side along it, twist slowly, then fan out to their own contacts
  const guides = TRACTS.map((d, i) => { const e = norm(d), a = norm(add(e, mul(norm(cross(e, [0.3, 0.2, 1])), i % 2 ? 0.7 : -0.7))); return wander(mul(e, 2.5), a, 46, 0.3, { curl: 0.13, freq: 0.32, seed: i * 5 + 2, pull: p => { const L = len(p), w = dot(p, WIN) / L; let v = mul(p, 0.05 / L); if (w > 0.3) v = mad(v, norm(mad(p, WIN, -dot(p, WIN))), (w - 0.3) * 0.5); if (p[0] > 0.8 && Math.hypot(p[1] + 0.3, p[2]) < 2) v = mad(v, [0, Math.sign(p[1] + 0.3), -0.4], 0.16); return v; } }); }), GF = guides.map(frames);
  const reach = list.filter(b => !nWin(b.pos) && b.dat[1] < 3.2).map(b => { const n = norm(b.q.n), g = TRACTS.map((d, i) => [dot(n, norm(sub(guides[i][2], b.pos))) - 0.12 * len(sub(guides[i][2], b.pos)), i]).sort((x, y) => y[0] - x[0])[0]; return { b, i: g[1], v: g[0] }; }).filter(x => x.v > 0.02), picks = [], per = TRACTS.map(() => 0); for (const x of reach) if (per[x.i] < COUNT.threads / TRACTS.length && picks.length < COUNT.threads) { per[x.i]++; picks.push(x); }
  const threads = tubes(picks.map(({ b, i }, k) => {
    const G = guides[i], F = GF[i], up = quat.rot(b.rot, [0, 1, 0]), p0 = mad(b.pos, up, b.scale * 1.1), a0 = R() * 6.28, rad = 0.05 + 0.17 * Math.sqrt(R()), tw = R.range(-1.6, 1.6), join = Math.floor(R.range(1, 5)), c = mix3(b.inh ? mix3(blue, lilac, 0.3) : mix3(pink, rose, R()), lilac, R() * 0.5), r0 = R.range(0.0075, 0.0135), ph = R() * 9, fr = R.range(12, 19);
    const on = j => { const u = j / (G.length - 1), a = a0 + tw * u * 3, q = rad * (1 + 2.2 * u * u + 0.4 * noise3(k * 3.1, j * 0.2, 1)); return add(G[j], add(mul(F[j].n, Math.cos(a) * q), mul(F[j].b, Math.sin(a) * q))); }, e = on(join), D = len(sub(e, p0)), h1 = mad(p0, up, 0.12 + 0.40 * D), h2 = mad(e, F[join].t, -0.42 * D), m = Math.max(8, Math.round(D * 9)), pts = Array.from({ length: m }, (_, q) => { const t = q / m, s = 1 - t; return [0, 1, 2].map(x => s * s * s * p0[x] + 3 * s * s * t * h1[x] + 3 * s * t * t * h2[x] + t * t * t * e[x]); }); for (let j = join; j < G.length; j++) pts.push(on(j));
    for (let q = 0; q < 16; q++) for (let i = 1; i < pts.length - 1; i++) pts[i] = pts[i].map((v, x) => 0.5 * v + 0.25 * (pts[i - 1][x] + pts[i + 1][x]));   // no kinks where a thread leaves its bundle
    return { pts: rounded(pts, 1), r: u => r0 * (1 + 1.1 * Math.pow(Math.max(0, Math.sin(u * fr * 6.28 + ph)), 10)) * (u > 0.95 ? Math.max(0.05, (1 - u) / 0.05) : 1), col: [...c, 1], id: [100 + k, 0, 0, 0], w: [R(), 0, 0, r0] };
  }), 5);
  for (const { b } of picks) b.col = [...b.col.slice(0, 3), 0.5];   // half alpha = this bud has a neck, the others are plain domes
  // plain domes need no neck and no underside: fewer rings, rounder outline
  const neck = b => b.col[3] === 0.5, dome = [[0.66, -0.06], [0.9, 0.03], [1.0, 0.2], [0.95, 0.44], [0.68, 0.68], [0.01, 0.80]], boutons = E.mesh(lathe(dome, 14), bouton, { instances: instances(list.filter(b => !neck(b))) }), necked = E.mesh(lathe(BOUTON, 14), bouton, { instances: instances(list.filter(neck)) });
  const thread = E.material({
    name: 'thread', vertexColor: true, color: '#ffffff', sss: 0.8, sssColor: '#8a2f9e', trans: 0.5, rough: 0.35, rim: 0.45, rimColor: '#ffc4ec', uniforms: LIFE,
    vert: SWAY + SPARK + FINE + `void deform(inout vec3 p,inout vec3 n,VIn v){float g=spark(v.uv.x*1.0,aSkI,uTime,uSyn*.42,0.)*exp(-v.uv.x*.10);float x=v.uv.x-uSick*(.05+.75*aSkW.x),q=smoothstep(0.,.02+.6*uSick,x);p+=n*(g*.006-.003*uSick-aSkW.w*(1.-q));p=sway(p,uTime);vDat=vec4(g,aSkW.x,q,1.);}   // illness: a thread lets go and draws back, thin and soft at its end
void deformWorld(inout vec3 p,inout vec3 n,VIn v){vDat.w=fine(p,n,aSkW.w)*vDat.z;}`,
    surf: FADE + VEIL + GOLD + `void surface(inout Surface s,FIn f){veil(f.dat.w*smoothstep(.5,2.2,f.z),2.);s.albedo*=.62;s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.33)))*vec3(.85,.85,1.1),uSick*.5);s.sssCol=s.albedo*vec3(.7,.35,.8);float m=f.dat.x*.9;s.albedo*=1.-.9*sat(m*1.5);s.emis+=goldLight(m);}`,
  });
  /** A good synapse to point at near p: big, pink and turned to the viewer. */
  const near = p => { const cost = q => len(sub(q.pos, p)) - 9 * q.scale - 0.5 * q.q.n[2] + (q.col[0] > q.col[2] ? 0 : 0.6), b = list.reduce((a, q) => cost(q) < cost(a) ? q : a); return mad(b.pos, b.q.n, b.scale * 0.7); };
  return { near, nodes: [boutons, necked, spines, E.mesh(threads, thread, { shadow: false })] };
}
