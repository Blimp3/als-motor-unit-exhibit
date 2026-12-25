// The zoom joins between two worlds: does the subject still sit at the same place and size in both when one world takes over from the other?
//   python tools/soma.py script tests/joins.js                              all joins
//   python tools/soma.py script tests/joins.js --args "only=axon,junction"  some of them
//   python tools/soma.py script tests/joins.js --args "save=yes"            writes today's numbers to out/joins.json. Copy that file to tests/joins.json, and later runs report every drift from them.
// Fails if the subject jumps, if the two worlds do not meet in the middle, or if something moved since the numbers were kept.
import { SHOTS, HANDOFF } from '../film/timing.js';
import { seen, handoff } from '../film/camera.js';
export default async ({ job, log, save, Engine }) => {
  const o = job.args || {}, W = 320, H = 180, asp = W / H, only = o.only ? String(o.only).split(',') : null, cv = new OffscreenCanvas(W, H), E = new Engine(cv, { width: W, height: H }), { createFilm } = await import('../film/film.js'), film = await createFilm(E, { width: W, height: H, overlay: false });
  let kept = {}; try { const r = await fetch('/tests/joins.json', { cache: 'no-store' }); if (r.ok) kept = await r.json(); } catch {} const now = {}, bad = [], pct = v => (v * 100).toFixed(2) + '%';
  for (let i = 1; i < SHOTS.length; i++) {
    const s = SHOTS[i], J = HANDOFF[s.id], D = s.in.dur; if (!J || only && !only.includes(s.id)) continue; await film.loadShot(SHOTS[i - 1].id); await film.loadShot(s.id);
    const look = t => { const L = film.layersAt(t), r = {}; for (const l of L) { l.scene.update(t, l.params); const a = L.length > 1 ? (l === L[0] ? 'a' : 'b') : t < s.start ? 'a' : 'b', [n, k] = a === 'a' ? J.from : J.to; r[a] = seen(l.camera, l.scene.anchor(n), k, asp); } return r; };
    const R = []; for (let k = -30; k <= Math.round(D * 60) + 30; k++) R.push({ q: ((k + .5) / 60) / D, ...look(s.start + (k + .5) / 60) });
    // middle: both worlds at once. The size may differ only where a limit (closer, back) leaves the rest of the jump to the iris.
    const m = look(s.start + D / 2), gap = Math.hypot((m.a.x - m.b.x) * asp, m.a.y - m.b.y) / 2, ratio = m.b.size / m.a.size; let step = 0, zoom = 0, kink = 0;
    for (const w of ['a', 'b']) for (let k = 2; k < R.length; k++) { const A = R[k - 2][w], B = R[k - 1][w], C = R[k][w]; if (!A || !B || !C) continue; step = Math.max(step, Math.hypot((C.x - B.x) * asp, C.y - B.y) / 2); const z = Math.log(C.size / B.size); if (Math.abs(z) > Math.abs(zoom)) zoom = z; kink = Math.max(kink, Math.abs(z - Math.log(B.size / A.size))); }
    // the raw places, before the join moves any camera: this is what drifts when a scene or a shot is edited
    const own = [[SHOTS[i - 1], J.from, 'out'], [s, J.to, 'in']].map(([sh, [n, k]]) => { const keep = HANDOFF[s.id]; delete HANDOFF[s.id]; const l = film.layersAt(s.start + D / 2)[sh === s ? 1 : 0]; HANDOFF[s.id] = keep; l.scene.update(s.start + D / 2, l.params); const p = seen(l.camera, l.scene.anchor(n), k, asp); return [p.x, p.y, p.size].map(v => +v.toFixed(4)); });
    now[s.id] = { out: own[0], in: own[1], gap: +gap.toFixed(4), ratio: +ratio.toFixed(4) }; const K = kept[s.id], drift = K ? Math.max(...['out', 'in'].flatMap(w => [Math.abs(K[w][0] - now[s.id][w][0]), Math.abs(K[w][1] - now[s.id][w][1]), Math.abs(Math.log(K[w][2] / now[s.id][w][2]))])) : null;
    const why = [gap > .02 && 'the subject sits at two places', kink > .02 && 'the zoom jumps', step > .06 && 'the subject jumps', drift > .01 && 'moved since the numbers were kept'].filter(Boolean); if (why.length) bad.push(s.id);
    await log(`${why.length ? 'LOOK' : 'ok  '} ${s.id.padEnd(9)} ${J.from[0]} -> ${J.to[0]}: apart ${pct(gap)} of the height, size new/old ${ratio.toFixed(3)}, largest step ${pct(step)}, fastest zoom ${pct(Math.expm1(zoom))} a frame, largest change of zoom ${pct(kink)}, drift ${drift === null ? 'no kept numbers' : pct(drift)}${why.length ? '  <- ' + why.join(', ') : ''}`);
  }
  if (o.save) await save('out/joins.json', new Blob([JSON.stringify({ ...kept, ...now }, null, 1)])); if (bad.length) throw new Error('joins to look at: ' + bad.join(', ')); await log('PASS joins');
};
