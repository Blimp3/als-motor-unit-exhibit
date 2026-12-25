// Studio edits must change a scene and must come off again without a trace.
import { TWEAKS, applyScene, applyPalette, loadTweaks } from '../film/tweaks.js';
import { C } from '../film/palette.js';
export default async ({ log, Engine }) => {
  await loadTweaks(); const E = new Engine(new OffscreenCanvas(64, 64), { width: 64, height: 64 }), m = E.material({ name: 'a', color: '#ff0000', rough: .4 });
  const s = applyScene(E.scene({ name: 'demo', nodes: [E.mesh((await import('../engine/geo.js')).sphere(1, 8), m)], env: { key: 2 }, params: { k: 0 }, update(t, p, x) { x.env.exposure = 1.5; } }));
  const snap = () => JSON.stringify([m.base, s.env.key, s.env.exposure, s.params]), run = () => { applyScene(s); s.update(0, {}); return snap(); }, before = run(), sig = C.signal;
  TWEAKS.scenes.demo = { env: { key: 5, exposure: .7 }, materials: { a: { color: '#00ff00', rough: .9 } }, params: { k: 1 } }; TWEAKS.palette.signal = '#123456'; applyPalette(); const mid = run();
  if (mid === before || s.env.key !== 5 || s.env.exposure !== .7 || m.base.uMat[0] !== .9 || s.params.k !== 1 || C.signal !== '#123456') throw new Error('edit did not apply ' + mid);
  delete TWEAKS.scenes.demo; delete TWEAKS.palette.signal; applyPalette(); const after = run(); if (after !== before || C.signal !== sig) throw new Error('edit left a trace\n' + before + '\n' + after); log('PASS tweaks apply and come off cleanly');
};
