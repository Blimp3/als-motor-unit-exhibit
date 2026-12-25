// Handoffs and camera edits, checked with numbers only (no drawing). Run: python tools/soma.py script tests/camera.js
import { handoff, offset, seen, blurOf, basis, NEUTRAL } from '../film/camera.js';
import { rng, dist, norm, sub, mul, add } from '../engine/math.js';
export default async ({ log, Engine }) => {
  const R = rng(5), E = new Engine(new OffscreenCanvas(192, 108), { width: 192, height: 108 }), v = k => [(R() - .5) * k, (R() - .5) * k, (R() - .5) * k]; let worst = { ends: 0, fov: 0, blur: 0, place: 0, screen: 0, step: 0 }, bad = [];
  const gap = (x, y) => Math.max(dist(x.eye, y.eye), dist(x.at, y.at), Math.abs(x.fov - y.fov), Math.abs((x.aperture || 0) - (y.aperture || 0)));
  for (let k = 0; k < 400; k++) {
    const cam = () => { const at = v(4), eye = add(at, mul(norm(v(1)), 2 + R() * 9)); return { eye, at, fov: 22 + R() * 24, aperture: R() * .2, roll: (R() - .5) * .2, focus: R() < .5 ? undefined : add(at, v(.6)) }; };
    const a = cam(), b = cam(), A = { p: add(a.at, v(.8)), r: .1 + R() * .3 }, B = { p: add(b.at, v(.8)), r: .3 + R() }, T = k % 3 ? { A, B } : {};
    // our own projection must agree with the engine's
    const s0 = seen(a, A.p), s1 = E.toScreen(a, A.p); worst.screen = Math.max(worst.screen, Math.abs(s0.x * .5 + .5 - s1.x), Math.abs(.5 - s0.y * .5 - s1.y));
    worst.ends = Math.max(worst.ends, gap(handoff(a, b, 0, T).a, { ...a, aperture: a.aperture }), gap(handoff(a, b, 1, T).b, b));
    let last = null; for (let i = 0; i <= 96; i++) {
      const q = i / 96, h = handoff(a, b, q, T); worst.fov = Math.max(worst.fov, Math.abs(h.a.fov - h.b.fov)); worst.blur = Math.max(worst.blur, Math.abs(blurOf(h.a) - blurOf(h.b)));
      if (T.A) { const x = seen(h.a, A.p, A.r), y = seen(h.b, B.p, B.r); worst.place = Math.max(worst.place, Math.hypot(x.x - y.x, x.y - y.y)); }
      for (const c of [h.a, h.b]) if (![...c.eye, ...c.at, c.fov, c.aperture].every(Number.isFinite)) bad.push([k, q]);
      if (last) worst.step = Math.max(worst.step, dist(h.b.eye, last.b.eye) / dist(b.eye, b.at)); last = h;
    }
    const n = offset(a, { ...NEUTRAL }); if (n !== a) bad.push('neutral edit changed a camera'); const o = offset(a, { dolly: 1.25 }), p = seen(a, a.at, .2), r = seen(o, a.at, .2); if (Math.abs(r.size / p.size - 1.25) > 1e-9 || Math.hypot(r.x - p.x, r.y - p.y) > 1e-9) bad.push('dolly'); const y = offset(offset(a, { yaw: 20 }), { yaw: -20 }); if (gap(y, { ...a }) > 1e-9) bad.push('yaw does not come back'); const pan = seen(offset(a, { panX: .1 }), a.at); if (Math.abs(pan.x - .2) > 1e-9) bad.push('pan ' + pan.x);
  }
  // Shake: graphics chips keep about 7 digits. Compare that rounding with the size of one pixel at 4K, at the far corner of a 20-unit world.
  const rounding = 20 * 2 ** -24, pixel = 2 * .5 * Math.tan(11 * Math.PI / 180) / 2160; await log(`rounding at 20 units ${rounding.toExponential(2)}, one 4K pixel half a unit away ${pixel.toExponential(2)}: ${(pixel / rounding).toFixed(0)} times larger`);
  await log(JSON.stringify(worst)); if (bad.length) throw new Error('problems: ' + JSON.stringify(bad.slice(0, 5))); const lim = { ends: 1e-9, fov: 1e-9, blur: 1e-9, place: 1e-9, screen: 1e-6 }; for (const k in lim) if (worst[k] > lim[k]) throw new Error(`${k} ${worst[k]} is above ${lim[k]}`); await log('PASS camera');
};
