// What the engine promises, on tiny pictures: the sub-frames of a picture are spread evenly and independently, a moving blurred point keeps its width from frame to frame,
// two half gone things show both, the engine says so when a graphics chip cannot add up float pictures, and it gives programs back.
//   python tools/soma.py script tests/engine.js                          everything (a few seconds)
//   python tools/soma.py script tests/engine.js --args "only=chip"       one part: samples, blur, dissolve, chip, programs
import { sphere } from '../engine/geo.js';
export default async ({ job, log, Engine }) => {
  const only = job.args?.only ? [].concat(job.args.only) : null, bad = [], ok = async (name, yes, more = '') => { await log(`${yes ? 'PASS' : 'FAIL'} ${name}${more && ': ' + more}`); if (!yes) bad.push(name); };
  const parts = {
    /** Numbers only: shutter time, lens, pixel, lamp, dissolves and noise of all sub-frames. */
    async samples() {
      const { sample } = await import('../engine/samples.js'), fr = x => x - Math.floor(x), all = (n, f = 0) => Array.from({ length: n }, (_, i) => sample(i, n, f)), corr = (A, B) => { const m = X => X.reduce((x, y) => x + y, 0) / X.length, a = m(A), b = m(B); let c = 0, u = 0, v = 0; A.forEach((x, i) => { c += (x - a) * (B[i] - b); u += (x - a) ** 2; v += (B[i] - b) ** 2; }); return c / Math.sqrt(u * v || 1); };
      /** How unevenly points fill a unit cube, as a share of what chance would do (wrap-around L2 discrepancy). */
      const uneven = P => { const n = P[0].length, d = P.length, m = (4 / 3) ** d; let s = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { let p = 1; for (const X of P) { const x = Math.abs(X[i] - X[j]); p *= 1.5 - x * (1 - x); } s += p; } return (s / n / n - m) / ((1.5 ** d - m) / n); };
      const o = sample(0, 1, 7); await ok('a single sub-frame looks exactly at t, through the middle of the lens', o.time === 0 && o.lx === 0 && o.ly === 0 && o.ax === 0 && o.ay === 0);
      let once = true; for (const n of [1, 2, 3, 4, 6, 8, 16, 24, 64, 65, 96, 200]) { const hit = new Set(all(n).map(s => Math.floor((s.time + .5) * n))); if (hit.size !== n) once = false; } await ok('each part of the shutter time is used exactly once, for 1 to 200 sub-frames', once);
      let c = [0, ''], u = [0, '']; for (const n of [16, 24, 64, 96]) { const S = all(n, 3), T = S.map(s => s.time), Q = { lens: [S.map(s => fr(Math.atan2(s.ly, s.lx) / 6.2831853)), S.map(s => s.lx ** 2 + s.ly ** 2)], pixel: [S.map(s => s.ax / 1.15 + .5), S.map(s => s.ay / 1.15 + .5)], lamp: [S.map(s => fr(Math.atan2(s.sy, s.sx) / 6.2831853)), S.map(s => s.sx ** 2 + s.sy ** 2)], dissolve: [S.map(s => s.st)], noise: [S.map(s => fr(s.i * .618034))], time: [T.map(t => t + .5)], ...Object.fromEntries([0, 1, 2, 3].map(q => ['rhythm ' + q, [S.map(s => s.own(q))]])) }, K = Object.keys(Q);
        for (const [k, X] of [['lens x', S.map(s => s.lx)], ['lens y', S.map(s => s.ly)], ['pixel x', S.map(s => s.ax)], ['pixel y', S.map(s => s.ay)], ['lamp x', S.map(s => s.sx)], ['lamp y', S.map(s => s.sy)], ['dissolve', S.map(s => Math.cos(s.st * 6.2831853))], ['dissolve', S.map(s => Math.sin(s.st * 6.2831853))]]) { const v = Math.abs(corr(T, X)); if (v > c[0]) c = [v, `${k} at ${n}`]; }
        for (let a = 0; a < K.length; a++) for (let b = a + 1; b < K.length; b++) { const v = uneven([...Q[K[a]], ...Q[K[b]]]); if (v > u[0]) u = [v, `${K[a]} and ${K[b]} at ${n}`]; } }
      let few = [0, '']; for (const n of [4, 5, 6, 8]) for (let f = 0; f < 12; f++) { const S = all(n, f), T = S.map(s => s.time); for (const k of ['lx', 'ly']) { const v = Math.abs(corr(T, S.map(s => s[k]))); if (v > few[0]) few = [v, `${n} sub-frames`]; } } await ok('nor does the lens in live playback, with 4 to 8 sub-frames', few[0] < .45, `highest correlation ${few[0].toFixed(2)} (${few[1]})`);
      await ok('nothing goes up and down with the shutter time', c[0] < .35, `highest correlation ${c[0].toFixed(2)} (${c[1]})`); await ok('every two of them fill their space together', u[0] < .45, `worst pair ${u[0].toFixed(2)} of chance (${u[1]})`);
    },
    /** A small light far behind the sharp plane crosses the picture at constant speed. Twelve frames in a row must show a streak of the same width. The time that sets the final colours is checked with it. */
    async blur() {
      const W = 160, H = 90, E = new Engine(new OffscreenCanvas(W, H), { width: W, height: H, shadowSize: 64 }), v = 84, dot = E.mesh(sphere(.16, 16), E.material({ name: 'dot', color: '#000000', emissive: [4, 4, 4], spec: 0, rim: 0 })), seen = [];
      const scene = E.scene({ name: 'dot', nodes: [dot], env: { bgTop: '#000000', bgMid: '#000000', bgBot: '#000000', bgGlowAmt: 0, bgClouds: 0, fogDensity: 0, ao: 0, ambient: 0, key: 0, rimA: 0, rimB: 0, shadow: 0 }, update(t) { seen.push(t); dot.pos = [v * t, 0, 0]; scene.env.exposure = t; } });
      for (const n of [8, 24]) { const w = []; for (let f = 0; f < 12; f++) { const t = f / 60; seen.length = 0; E.render({ t, samples: n, shutter: 1 / 120, frame: f, layersAt: () => [{ scene, params: {}, camera: { eye: [v * t, 0, 10], at: [v * t, 0, 0], fov: 35, focus: 5, aperture: .42 } }] }); if (scene.env.exposure !== t) bad.push('the final colours are not those of t');
        E.T.acc.bind(); const p = new Float32Array(W * H * 4); E.gl.readPixels(0, 0, W, H, E.gl.RGBA, E.gl.FLOAT, p); let s = 0, a = 0, b = 0; for (let i = 0; i < W * H; i++) { const x = i % W, c = p[i * 4]; s += c; a += c * x; b += c * x * x; } w.push(Math.sqrt(b / s - (a / s) ** 2)); }
        const lo = Math.min(...w), hi = Math.max(...w); await ok(`a moving, blurred point keeps its width over 12 frames (${n} sub-frames)`, hi / lo < (n < 24 ? 1.35 : 1.15), `${lo.toFixed(1)} to ${hi.toFixed(1)} pixels`); }
    },
    /** A red plane in front of a green one, both half gone, over black. By themselves: half red, a quarter green, a quarter black. */
    async dissolve() {
      const W = 64, H = 36, E = new Engine(new OffscreenCanvas(W, H), { width: W, height: H, shadowSize: 64 }), plane = { pos: new Float32Array([-9, -9, 0, 9, -9, 0, 9, 9, 0, -9, 9, 0]), nrm: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), idx: new Uint32Array([0, 1, 2, 0, 2, 3]) };
      const dark = { bgTop: '#000000', bgMid: '#000000', bgBot: '#000000', bgGlowAmt: 0, bgClouds: 0, fogDensity: 0, ao: 0, ambient: 0, key: 0, rimA: 0, rimB: 0, shadow: 0 }, sheet = (name, emissive, z, a, dissolve) => { const m = E.mesh(plane, E.material({ name, color: '#000000', emissive, alpha: a, spec: 0, rim: 0, dissolve })); m.pos = [0, 0, z]; return m; };
      const shares = (n, front, rear, samples = 24) => { const w = E.scene({ name: 'sheets', nodes: [sheet('front', [1, 0, 0], 1, ...front), sheet('rear', [0, 1, 0], 0, ...rear)], env: dark }); E.render({ t: 0, samples, frame: n, layersAt: () => [{ scene: w, params: {}, camera: { eye: [0, 0, 5], at: [0, 0, 0] } }] }); E.T.acc.bind(); const p = new Float32Array(W * H * 4); E.gl.readPixels(0, 0, W, H, E.gl.RGBA, E.gl.FLOAT, p); let r = 0, g = 0, e = 0, hole = 0; for (let i = 0; i < W * H; i++) { const a = p[i * 4] / samples, b = p[i * 4 + 1] / samples; r += a; g += b; hole = Math.max(hole, 1 - a - b); e += (1 - a - b - (1 - front[0]) * (1 - rear[0])) ** 2; } return [r / W / H, g / W / H, Math.sqrt(e / W / H), hole]; };
      const near = (got, r, g, d = .02) => Math.abs(got[0] - r) < d && Math.abs(got[1] - g) < d, say = q => `${(q[0] * 100).toFixed(1)}% front, ${(q[1] * 100).toFixed(1)}% rear, ${((1 - q[0] - q[1]) * 100).toFixed(1)}% background`; let q;
      q = shares(0, [.5], [.5]); await ok('two half gone things show both', near(q, .5, .25), say(q)); await ok('in every single pixel too', q[2] < .08, `one pixel is off by ${(q[2] * 100).toFixed(1)}%`); q = shares(0, [.7], [.4]); await ok('also when one is more gone than the other', near(q, .7, .12), say(q));
      { let a = [0, 0]; for (let f = 0; f < 6; f++) { const v = shares(f, [.5], [.5], 1); a = a.map((x, i) => x + v[i] / 6); } await ok('even with a single sub-frame', near(a, .5, .25, .04), say(a)); }
      q = shares(0, [.5, 'pair'], [.5, 'pair']); await ok('things that share a rhythm go as one', near(q, .5, 0), say(q)); q = shares(0, [.3, 'pair'], [.7, '!pair']); await ok('one thing turns into another without a hole', near(q, .3, .7) && q[3] < .002, say(q));
    },
    /** Each ability is taken away on its own. The canvas hands out the browser's real context with one call changed, so what is checked is the picture and not the name of an extension. */
    async chip() {
      const start = change => { const cv = new OffscreenCanvas(64, 36), gl = cv.getContext('webgl2'); change?.(gl); try { new Engine({ getContext: () => gl, width: 64, height: 36 }, { width: 64, height: 36, shadowSize: 64 }); return null; } catch (e) { return e; } }, say = e => e ? e.message : 'the engine started';
      await ok('a healthy graphics chip is accepted', !start(), say(start()));
      const cases = [['no drawing into float pictures', 'EXT_color_buffer_float', gl => { const f = gl.getExtension.bind(gl); gl.getExtension = n => n === 'EXT_color_buffer_float' ? null : f(n); }],
        ['no adding up of float pictures', 'EXT_float_blend', gl => { const f = gl.enable.bind(gl); gl.enable = k => k === gl.BLEND || f(k); }],
        ['no reading between the pixels of float pictures', 'OES_texture_float_linear', gl => { const f = gl.getExtension.bind(gl); gl.getExtension = n => n === 'OES_texture_float_linear' ? null : f(n); }]];
      for (const [what, name, change] of cases) { const e = start(change); await ok(what + ' is refused in plain words', e?.chip && e.message.includes(name) && /Update the graphics driver/.test(e.message), say(e)); }
      // A card that is lost while the engine starts may be a good one: no word about an unsuitable chip
      const lose = gl => gl.getExtension('WEBGL_lose_context').loseContext(), when = name => gl => { const f = gl[name].bind(gl), x = gl.getExtension('WEBGL_lose_context'); gl[name] = (...a) => { x.loseContext(); return f(...a); }; };
      for (const [what, change] of [['before the start', lose], ['while a program is built', when('linkProgram')], ['while it draws', when('drawArrays')], ['while it reads', when('readPixels')]]) { const e = start(change); await ok(`a card lost ${what} is not called unsuitable`, e && !e.chip && /lost the card/.test(e.message), say(e)); }
      const gl = new OffscreenCanvas(8, 8).getContext('webgl2'), T = []; const { createGL } = await import('../engine/gl.js'); for (let i = 0; i < 9; i++) { const a = performance.now(); createGL({ getContext: () => gl }); T.push(performance.now() - a); } T.sort((a, b) => a - b); await log(`the try-out takes ${T[4].toFixed(1)} ms (longest ${T[8].toFixed(1)} ms)`);
    },
    /** A world whose shader carries a colour in its text is built again and again, as the Studio does when the palette changes. */
    async programs() {
      const cv = new OffscreenCanvas(64, 36), gl = cv.getContext('webgl2'), live = { Shader: 0, Program: 0 }; for (const k in live) { const make = gl['create' + k].bind(gl), drop = gl['delete' + k].bind(gl); gl['create' + k] = (...a) => { live[k]++; return make(...a); }; gl['delete' + k] = o => { live[k]--; drop(o); }; }
      const E = new Engine({ getContext: () => gl, width: 64, height: 36 }, { width: 64, height: 36, shadowSize: 64 }), ball = sphere(1, 12), same = E.material({ name: 'same' }), world = i => E.scene({ name: 'w' + i, nodes: [E.mesh(ball, E.material({ name: 'tinted', surf: `void surface(inout Surface s,FIn f){s.albedo=vec3(${(i / 10).toFixed(2)});}` })), E.mesh(ball, same)] });
      const camera = { eye: [0, 0, 5], at: [0, 0, 0] }, draw = s => E.render({ t: 0, layersAt: () => [{ scene: s, params: {}, camera }], samples: 1 }), other = world(0), count = []; draw(other); let now = world(1); draw(now);
      for (let i = 2; i < 9; i++) { const old = now; now = world(i); E.release?.(old, [now, other]); draw(now); draw(other); count.push(live.Program); }
      await ok('programs of an old palette are given back', new Set(count).size === 1 && count[0] === E.programs.size, `${count.join(', ')} programs after each new colour`); await ok('no shader object is left after linking', live.Shader === 0, `${live.Shader} left`); await ok('and everything can still be drawn', !gl.getError());
    },
  };
  for (const k in parts) if (!only || only.includes(k)) await parts[k](); if (bad.length) throw new Error(`${bad.length} promises are broken`); await log('PASS engine');
};
