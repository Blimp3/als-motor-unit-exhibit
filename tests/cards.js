// Every graphics card must draw the same film. GLSL leaves some results open (pow of a negative number, normalize of nothing, smoothstep with its limits the wrong way round, dFdx or bump()
// inside an if): one driver returns something harmless, another one black patches. This test draws with the checking mode of engine/check.js, which notes every such calculation on any computer,
// and reads the text of all shaders for the faults that show without drawing. Run it after every change to a shader.
//   python tools/soma.py script tests/cards.js                                      the whole film, one picture a second, and the Explore room (about 9 minutes)
//   python tools/soma.py script tests/cards.js --args "only=cord,neuron"            some shots, so it can be split into parts of about a minute
//   python tools/soma.py script tests/cards.js --args "only=explore-body"           one world of the Explore room, disease from 0 to 5
//   more: step=.5 (seconds between pictures), w=640 (width of the pictures)
import { CheckedEngine, flow } from '../engine/check.js';
import { QUAD_VS } from '../engine/shaders.js';
const ROOM = ['body', 'cord', 'neuron', 'axon', 'junction', 'unit'];

export default async ({ log, job }) => {
  const a = job.args || {}, only = a.only ? [].concat(a.only) : null, W = +a.w || 320, H = Math.round(W * 9 / 16), step = +a.step || 1, bad = [];
  const { createFilm } = await import('../film/film.js'), { SHOTS } = await import('../film/timing.js'), names = [...SHOTS.map(s => s.id), ...ROOM.map(r => 'explore-' + r)];
  for (const n of only || []) if (!names.includes(n)) throw new Error(`no part is called ${n}. There are: ${names.join(' ')}`);
  const want = n => !only || only.includes(n), t0 = performance.now(), since = () => ((performance.now() - t0) / 1000).toFixed(0) + ' s';

  // 1. does the checking mode see at all? Small shaders with one fault each, and one without
  {
    const E = new CheckedEngine(new OffscreenCanvas(32, 18), { width: 32, height: 18, shadowSize: 16 }), FS = s => `#version 300 es\nprecision highp float;in vec2 uv;out vec4 o;uniform float uZero;uniform sampler2D uTex;\nvoid main(){float x=uv.x-.5,r=1.;${s}o=vec4(r);}`;
    const see = async s => { const p = E.program(QUAD_VS, FS(s), 'trial'); E.found.clear(); await E.look(() => { p.use().setAll({ uZero: 0 }); E._quad(p, null); }, 0); return [...E.found.values()].map(f => f.site.what); };
    for (const [what, s] of [['pow', 'r=pow(x,2.);'], ['sqrt', 'r=sqrt(x);'], ['normalize', 'r=normalize(vec3(uZero)).x;'], ['smoothstep', 'r=smoothstep(.5+uv.y,.2,x);'], ['acos', 'r=acos(uv.x+.6);'], ['log', 'r=log(x);'], ['atan', 'r=atan(uZero,uZero);'], ['inversesqrt', 'r=inversesqrt(uZero);'], ['division', 'r=x/uZero;']]) { const got = await see(s); if (!got.some(g => g.startsWith(what))) bad.push(`the checking mode does not see: ${s} (it noted: ${got.join(', ') || 'nothing'})`); }
    const none = await see('r=pow(abs(x),2.)+sqrt(uv.x)+smoothstep(.2,.5,x)+normalize(vec3(x,1.,0.)).x;'); if (none.length) bad.push('the checking mode complains about a correct shader: ' + none.join(', '));
    const wrong = ['if(x>0.)r=fwidth(uv.y);', 'if(x>0.)discard;r=dFdx(uv.y);', 'if(x>0.){o=vec4(0);return;}r=fwidth(uv.y);', 'if(x>0.)discard;r=texture(uTex,uv).x;', 'if(x>0.)r=texture(uTex,uv).x;', 'r=smoothstep(.5,.2,x);', 'float q;if(x>9.)q=1.;r=q;'], right = ['if(uZero>.5)r=fwidth(uv.y);', 'float w=fwidth(uv.y);if(x>0.)r=w;', 'r=dFdx(uv.y)+texture(uTex,uv).x;if(x>0.)discard;'];
    for (const [s, ok] of [...wrong.map(s => [s, 0]), ...right.map(s => [s, 1])]) if (!flow(FS(s)).length !== !!ok) bad.push(`reading the text is wrong about: ${s}`);
    if (bad.length) { for (const b of bad) await log('FAIL ' + b); throw new Error('the checking mode itself is broken'); }
    await log(`the checking mode sees 9 faults of 9 while drawing and ${wrong.length} of ${wrong.length} in the text`);
  }

  // 2. the film and the Explore room
  const E = new CheckedEngine(new OffscreenCanvas(W, H), { width: W, height: H, shadowSize: 1024 }), film = await createFilm(E, { width: W, height: H }); let n = 0;
  for (const s of SHOTS) if (want(s.id)) {
    const before = E.found.size; for (let t = s.start + .02; t < s.end; t += step) { await film.prepare(t); await E.look(() => film.renderAt(t, { samples: 1, frame: Math.round(t * 60), shutter: .5 / 60 }), t); n++; }
    await log(`${s.id}: ${E.found.size - before} new places, ${since()}`);
  }
  for (const k of ROOM) if (want('explore-' + k)) {
    const before = E.found.size, mod = await import(`../film/scenes/${k}.js`), sc = film.scenes[k] ||= await mod.default(E, {}), at = mod.atlas, c = at.camera || sc.cams.explore || sc.cams.wide;
    for (let q = 0; q <= 10; q++) { const st = q / 2, t = 2 + q * .37; await E.look(() => E.render({ t, samples: 1, frame: 120, shutter: 1 / 120, layersAt: x => { const p = at.params(st, x); sc.update(x, p); return [{ scene: sc, params: p, camera: typeof c === 'function' ? c(x, sc.live) : c }]; } }), `Explore, disease ${st}`); n++; }
    await log(`explore-${k}: ${E.found.size - before} new places, ${since()}`);
  }
  for (const f of E.found.values()) bad.push(`${f.site.label}, ${f.site.stage} shader, ${f.site.fn}(): ${f.site.what} has no defined result in ${f.site.text}   (first at ${f.t.toFixed ? f.t.toFixed(2) + ' s' : f.t}${f.site.stage === 'pixel' ? `, x ${f.at[0]} y ${f.at[1]}` : ''}, ${f.n} times)`);

  // 3. the text of every shader that was made on the way
  let texts = 0; const said = new Set();
  for (const [key, p] of E.programs) for (const [k, src] of key.split('\u0000').entries()) { if (said.has(src)) continue; said.add(src); texts++; for (const f of flow(src)) bad.push(`${p.label}, ${k ? 'pixel' : 'vertex'} shader, ${f.fn}(): ${f.kind}: ${f.text}`); }

  const all = [...new Set(bad)]; for (const b of all.slice(0, 80)) await log('FAIL ' + b); const e = E.gl.getError(); if (e) throw new Error('gl error ' + e);
  await log(`${n} pictures, ${E.sites.length} calculations watched, ${texts} shader texts read, ${all.length} faults, ${since()}`);
  if (all.length) throw new Error(`${all.length} calculations without a defined result. Repair them: abs(x) under an even power, max(x, 0.) or sat(x) under the others, ramp(b, a, x) for a falling smoothstep, derivatives and bump() before the if`);
};
