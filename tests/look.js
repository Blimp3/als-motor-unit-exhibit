// Engine check scene: every geometry builder, the SDF mesher, transparency, instancing and lens blur in one picture.
import { tube, sphere, ico, lathe, torus, plane, capsule, box, instances, displace } from '../engine/geo.js';
import { Field, prim, meshField } from '../engine/sdf.js';
import { rng, noise3, mad, quat, mixHex } from '../engine/math.js';
export default async function (E) {
  const geos = { tube: tube([[-1, 0, 0], [-.3, .5, .2], [.4, -.3, 0], [1, .2, 0]], u => .16 - .08 * u), sphere: sphere(.5), ico: displace(ico(.5, 4), (p, n) => mad(p, n, .12 * noise3(p[0] * 4, p[1] * 4, p[2] * 4))), lathe: lathe([[.01, -.5], [.4, -.4], [.25, 0], [.45, .4], [.01, .5]]), torus: torus(.4, .15), capsule: capsule(.6, .25), box: box(.7, .7, .7) };
  const f = new Field(); f.add(prim.sphere([0, 0, 0], .45)); for (let i = 0; i < 7; i++) { const r = rng(i + 3), d = r.dir(); f.add(prim.cone([0, 0, 0], d.map(v => v * 1.15), .2, .04), { k: .3 }); }
  geos.sdf = meshField(f, [[-1.4, -1.4, -1.4], [1.4, 1.4, 1.4]], .03);
  for (const k in geos) { const g = geos[k]; let good = 0, n = 0; for (let i = 0; i < g.idx.length; i += 3) { const [a, b, c] = [0, 1, 2].map(q => g.idx[i + q] * 3), P = o => [g.pos[o], g.pos[o + 1], g.pos[o + 2]], A = P(a), B = P(b), C = P(c), u = B.map((v, q) => v - A[q]), v = C.map((w, q) => w - A[q]), x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], d = x[0] * g.nrm[a] + x[1] * g.nrm[a + 1] + x[2] * g.nrm[a + 2]; if (Math.hypot(...x) > 1e-12) { n++; if (d > 0) good++; } } console.log(k, 'faces', n, 'outward', (good / n * 100).toFixed(1) + '%'); }
  const cols = ['#ff4d6d', '#ffb703', '#3ddc97', '#4cc9f0', '#9b5de5', '#f15bb5', '#ff7b00', '#2ec4b6'], nodes = [];
  Object.values(geos).forEach((g, i) => nodes.push(E.mesh(g, E.material({ name: 'm' + i, color: cols[i], sss: .7, sssColor: '#ff5533', rough: .35, trans: .4, rim: .6, rimColor: '#ffd6f0', surf: `void surface(inout Surface s,FIn f){float h=fbm(f.L*9.);s.N=bump(s.N,f.P,h,.03);s.albedo*=.8+.5*h;}` }), { pos: [(i % 4 - 1.5) * 1.9, i < 4 ? 1.1 : -.9, 0] })));
  nodes.push(E.mesh(sphere(1.25, 48, 32), E.material({ name: 'shell', blend: 'alpha', color: '#7fdcff', alpha: .12, rim: 1.4, rimPow: 2.2, rimColor: '#9be8ff', rough: .1 }), { pos: [2.85, 1.1, 0] }));
  const r = rng(5); nodes.push(E.mesh(ico(1, 1), E.material({ name: 'crowd', instanceColor: true, sss: .5 }), { instances: instances(Array.from({ length: 1500 }, () => ({ pos: [r.range(-9, 9), r.range(-4, 4), r.range(-9, 3)], scale: r.range(.02, .07), col: mixHex(r.pick(cols), '#ffffff', .1) }))) }));
  nodes.push(E.mesh(plane(30, 30), E.material({ name: 'floor', color: '#5b2a86', rough: .6 }), { pos: [0, -2, 0] }));
  return E.scene({ name: 'look', nodes, env: { shafts: .5 }, cams: { wide: { eye: [0, .8, 9], at: [0, 0, 0], fov: 38, aperture: .12, focus: 9 }, close: { eye: [2.2, 1.5, 3.2], at: [2.6, .8, 0], fov: 38, aperture: .1 } } });
}
