// Soma engine: materials, meshes, scenes and the frame loop.
//
// The one big idea: a finished frame is the average of N complete sub-frames. Each sub-frame gets its own instant inside
// the shutter, point on the lens, sub-pixel offset, light position and dissolve threshold. Averaging them gives real motion
// blur, real depth of field, antialiasing, soft shadows and clean cross-fades from one mechanism. Live playback uses a few
// sub-frames, a paused frame keeps adding more, and a film render uses as many as asked for.
import { sample } from './samples.js';
import { createGL, Program, Target, VertexArray, texture, depthTexture } from './gl.js';
import * as S from './shaders.js';
import { rgb, mat4, sub, norm, cross, mad, len, dist, add, mul, lerp, mix3 } from './math.js';

const MAX_BONES = 52;
const col = (v, d) => rgb(v ?? d);

export class Material {
  /** See docs/ENGINE.md for every field. Colours accept '#hex' or linear arrays. */
  constructor(engine, d = {}) {
    this.engine = engine; this.d = d; this.name = d.name || 'material'; this.blend = d.blend || 'opaque'; this.side = d.side || (this.blend === 'opaque' ? 'front' : 'double');
    this.base = {
      uColor: col(d.color, '#cccccc'), uSssCol: col(d.sssColor ?? d.color, '#ff8866'), uRimCol: col(d.rimColor, '#ffffff'), uEmis: col(d.emissive ?? [0, 0, 0]),
      uMat: [d.rough ?? 0.45, d.spec ?? 0.5, d.sss ?? 0.4, d.metal ?? 0], uMat2: [d.rim ?? 0.25, d.rimPow ?? 3, d.alpha ?? 1, d.trans ?? 0], uAoAmt: d.ao ?? 1,
      ...(d.uniforms || {}),
    };
    let defs = ''; if (d.vert) defs += /void\s+deform\s*\(/.test(d.vert) ? '#define DEFORM\n' : ''; if (d.vert && /void\s+deformWorld\s*\(/.test(d.vert)) defs += '#define DEFORM_WORLD\n';
    if (d.surf) defs += '#define SURF\n'; if (d.skin) defs += `#define SKIN\n#define MAX_BONES ${MAX_BONES}\n`; if (d.vertexColor) defs += '#define VCOL\n'; if (d.instanceColor) defs += '#define ICOL\n';
    if (this.blend !== 'opaque') defs += '#define BLEND\n'; if (this.blend === 'add') defs += '#define ADDITIVE\n';
    const decl = Object.entries(d.uniforms || {}).map(([k, v]) => `uniform ${typeof v === 'number' ? 'float' : v.length > 4 ? `float ${k}[${v.length}]` : 'vec' + v.length}${typeof v !== 'number' && v.length > 4 ? '' : ' ' + k};`).join('\n');
    this.prog = engine.program(S.VERT(defs, (d.vert ? decl + '\n' + d.vert : '')), S.FRAG(defs, d.surf, decl), this.name);
  }
}

export class Node {
  constructor(o = {}) { this.pos = o.pos || [0, 0, 0]; this.rot = o.rot || [0, 0, 0, 1]; this.scale = o.scale ?? 1; this.parent = o.parent || null; this.visible = o.visible ?? true; this.matrix = o.matrix || null; this.name = o.name || ''; }
  world() { const m = this.matrix || mat4.trs(this.pos, this.rot, this.scale); return this.parent ? mat4.mul(this.parent.world(), m) : m; }
  shown() { return this.visible && (!this.parent || this.parent.shown()); }
}
export class Mesh extends Node {
  constructor(engine, geo, mat, o = {}) {
    super(o); this.mat = mat; this.geo = geo; this.vao = new VertexArray(engine.gl, geo, o.instances || null); this.u = { ...(o.uniforms || {}) }; this.fade = o.fade ?? 1; this.order = o.order ?? 0; this.shadow = o.shadow ?? mat.blend === 'opaque'; this.bones = o.bones || null; this.center = o.center || null; this.dissolve = o.dissolve || '';
  }
  /** Per-mesh overrides: raw uniforms (uFoo) or the shorthand color / emissive / alpha / rim. */
  set(o) { for (const k in o) { const v = o[k]; if (k === 'color') this.u.uColor = rgb(v); else if (k === 'emissive') this.u.uEmis = rgb(v); else if (k === 'sssColor') this.u.uSssCol = rgb(v); else if (k === 'rimColor') this.u.uRimCol = rgb(v); else this.u[k] = v; } return this; }
  stream(I) { this.vao.stream(I); return this; }
}

const ENV0 = {
  bgTop: '#1b2a6b', bgMid: '#7a2f8f', bgBot: '#ff7a59', bgGlow: '#ffd29a', bgGlowDir: [0.4, 0.3, -1], bgGlowSize: 6, bgGlowAmt: 0.5, bgClouds: 0.25, bgCloudScale: 2.2, bgHook: null,
  fogColor: '#7a2f8f', fogDensity: 0.03, fogStart: 4, fogMax: 0.95, fogToBg: 0.85,
  keyDir: [0.5, 0.8, 0.45], keyColor: '#fff0dc', key: 2.6, rimADir: [-0.8, 0.25, -0.6], rimAColor: '#4fd8ff', rimA: 2.2, rimBDir: [0.75, -0.15, -0.65], rimBColor: '#ff5fa8', rimB: 1.6,
  sky: '#8fb7ff', ground: '#ff8a6b', ambient: 0.55, softbox: 0.8, shadow: 0.85, shadowSoft: 0.05, shadowBias: 0.01, shadowCenter: [0, 0, 0], shadowRadius: 6,
  points: [], aoRadius: 0.35, ao: 1, aoTint: '#5a2a5a', shafts: 0, shaftRange: 14, shaftNoise: 0.7, shaftAniso: 0.55,
  exposure: 1, bloom: 0.55, bloomThreshold: 1.1, saturation: 1.08, contrast: 1.04, tint: [1, 1, 1], lift: [0, 0, 0], vignette: 0.35, chroma: 0.35, grain: 0.012, flash: 0,
};
const POST = ['exposure', 'bloom', 'bloomThreshold', 'saturation', 'contrast', 'vignette', 'chroma', 'grain', 'flash'];

export class Scene {
  /** nodes: Mesh/Node list. env: overrides of ENV0. update(t, params): pure function of its arguments. */
  constructor(o = {}) { this.name = o.name || 'scene'; this.nodes = o.nodes || []; this.env = { ...ENV0, ...(o.env || {}) }; this.params = o.params || {}; this._update = o.update || (() => {}); this.anchors = o.anchors || {}; this.cams = o.cams || {}; this.live = null; this.moves = this.asked = 0; this.turns = new Map(); }
  add(...n) { this.nodes.push(...n.flat()); return n[0]; }
  update(t, params) { this.moves++; this.live = { ...this.params, ...(params || {}) }; this._update(t, this.live, this); }
  /** Bring the scene to where a layer needs it at time t. If the film has just done exactly that and nobody has moved the scene since (layer.posed, see look() in film/film.js), there is nothing to do. */
  pose(t, layer) { const p = layer.posed; if (!p || p.t !== t || p.moves !== this.moves) this.update(t, layer.params); }
  /** In which rhythm a thing dissolves: [number, side]. Whatever has the same material keeps time together, everything else has its own. `dissolve: 'name'` on a mesh or material joins several into one
   *  (they go as if they were one thing), and '!name' takes exactly the places that the others leave free: one thing turns into another without a hole.
   *  The numbers follow the order of the nodes, so give the name when the thing is made and not in update(). */
  turn(m) { const name = n => n.dissolve || n.mat.d.dissolve || n.mat.name, bare = k => k.replace(/^!/, ''), T = this.turns; if (!T.has(bare(name(m)))) for (const n of this.nodes) if (n.mat && !T.has(bare(name(n)))) T.set(bare(name(n)), T.size); const k = name(m); return [T.get(bare(k)), k[0] === '!' ? -1 : 1]; }
  /** World position of a named anchor at the last update. */
  anchor(name) { this.asked++; const a = this.anchors[name]; if (!a) throw new Error(`Scene ${this.name} has no anchor "${name}"`); return typeof a === 'function' ? a(this.live) : a; }
}

export class Engine {
  constructor(canvas, { width = 1280, height = 720, shadowSize = 2048 } = {}) {
    this.canvas = canvas; const gl = this.gl = createGL(canvas); this.programs = new Map(); this.stats = { draws: 0, tris: 0 };
    this.quad = gl.createVertexArray(); this.shTex = depthTexture(gl, shadowSize, shadowSize, true); this.sh = new Target(gl, [], this.shTex); this.shNone = depthTexture(gl, 1, 1, true); /* bound while the shadow map itself is being drawn */ this.white = texture(gl, 1, 1, { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, data: new Uint8Array([255, 255, 255, 255]) });
    this.over = { tex: gl.createTexture() }; gl.bindTexture(gl.TEXTURE_2D, this.over.tex); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    const P = (fs, n) => this.program(S.QUAD_VS, fs, n); this.p = { ao: P(S.AO_FS, 'ao'), combine: P(S.COMBINE_FS, 'combine'), dof: P(S.DOF_FS, 'dof'), acc: P(S.ACC_FS, 'accumulate'), down: P(S.DOWN_FS, 'bloom-down'), up: P(S.UP_FS, 'bloom-up'), final: P(S.FINAL_FS, 'final') };
    this.resize(width, height);
  }
  program(vs, fs, label) { const k = vs + '\u0000' + fs; if (!this.programs.has(k)) this.programs.set(k, new Program(this.gl, vs, fs, label)); return this.programs.get(k); }
  /** A world was built again: give back the programs of the old one that no material of the living scenes uses. Without this every colour tried in the Studio stays on the graphics card. */
  release(old, living) {
    const of = S => new Set(S.flatMap(s => s.nodes.map(n => n.mat?.prog))), keep = of(living), gone = of([old]);
    for (const [k, p] of this.programs) if (gone.has(p) && !keep.has(p)) { this.gl.deleteProgram(p.p); this.programs.delete(k); }
  }
  material(d) { return new Material(this, d); }
  mesh(geo, mat, o) { return new Mesh(this, geo, mat, o); }
  group(o) { return new Node(o); }
  scene(o) { return new Scene(o); }

  resize(w, h) {
    if (this.w === w && this.h === h) return; const gl = this.gl; this.w = w; this.h = h; this.canvas.width = w; this.canvas.height = h; this.T?.all.forEach(t => t.dispose());
    const c = texture(gl, w, h), nd = texture(gl, w, h, { type: gl.FLOAT, internal: gl.RGBA32F, filter: gl.NEAREST }), d = depthTexture(gl, w, h), T = this.T = { all: [] }, mk = (...a) => { const t = new Target(gl, ...a); T.all.push(t); return t; };
    T.main = mk([c, nd], d); T.ao = mk([texture(gl, w, h, { internal: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE })]); T.lit = mk([texture(gl, w, h)], d); T.dof = mk([texture(gl, w, h)]); T.acc = mk([texture(gl, w, h, { internal: gl.RGBA32F, type: gl.FLOAT })]);
    T.bloom = []; let bw = w >> 1, bh = h >> 1; for (let i = 0; i < 7 && bw > 6 && bh > 6; i++) { T.bloom.push(mk([texture(gl, bw, bh)])); bw >>= 1; bh >>= 1; }
    this.bg = null; this.samplesDone = 0;
  }
  _quad(p, target) { const gl = this.gl; if (target) target.bind(); else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.w, this.h); } gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  // ---- one sub-frame of one scene ------------------------------------------------------------
  _camera(c, j) {
    const near = c.near ?? 0.05, far = c.far ?? 200, eye = c.eye, at = c.at, fwd = norm(sub(at, eye)); let up = c.up || [0, 1, 0];
    if (c.roll) { const r = norm(cross(fwd, up)), u = cross(r, fwd); up = add(mul(u, Math.cos(c.roll)), mul(r, Math.sin(c.roll))); }
    const V = mat4.look(eye, at, up), P = mat4.persp((c.fov ?? 35) * Math.PI / 180, this.w / this.h, near, far), F = Array.isArray(c.focus) ? Math.max(near, -mat4.point(V, c.focus)[2]) : c.focus ?? dist(eye, at), ap = c.aperture ?? 0;
    const clean = mat4.mul(P, V); const L = mat4.id(); if (ap > 0) { L[12] = -j.lx * ap; L[13] = -j.ly * ap; L[8] = -j.lx * ap / F; L[9] = -j.ly * ap / F; }
    const VL = mat4.mul(L, V), PJ = P.slice(); PJ[8] += (j.ax * 2) / this.w; PJ[9] += (j.ay * 2) / this.h; const VP = mat4.mul(PJ, VL);
    const right = [V[0], V[4], V[8]], upv = [V[1], V[5], V[9]], e2 = mad(mad(eye, right, j.lx * ap), upv, j.ly * ap);
    return { V: VL, P: PJ, VP, inv: mat4.inv(VP), eye: e2, fwd, F, clean, cocPx: ap * P[5] * this.h * 0.5 / F, ap };
  }
  _env(e, j) {
    const kd = norm(e.keyDir), t1 = norm(cross(kd, Math.abs(kd[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), t2 = cross(kd, t1), jd = norm(mad(mad(kd, t1, j.sx * e.shadowSoft), t2, j.sy * e.shadowSoft)), R = e.shadowRadius, C = e.shadowCenter;
    const SM = mat4.mul(mat4.ortho(-R, R, -R, R, 0.01, R * 4), mat4.look(mad(C, jd, R * 2), C, Math.abs(jd[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0]));
    const pts = (e.points || []).filter(p => (p.power ?? 1) > 1e-4).slice(0, 8), pp = new Float32Array(32), pc = new Float32Array(24); pts.forEach((p, i) => { pp.set([...p.pos, p.radius ?? 3], i * 4); pc.set(rgb(p.color, p.power ?? 1), i * 3); });
    return { SM, u: {
      uBgTop: rgb(e.bgTop), uBgMid: rgb(e.bgMid), uBgBot: rgb(e.bgBot), uBgGlow: rgb(e.bgGlow), uBgGlowDir: e.bgGlowDir, uBgP: [e.bgGlowSize, e.bgGlowAmt, e.bgClouds, e.bgCloudScale], uFog: [e.fogDensity, e.fogStart, e.fogMax, e.fogToBg], uFogCol: rgb(e.fogColor),
      uKeyDir: kd, uKeyCol: rgb(e.keyColor, e.key), uRimADir: norm(e.rimADir), uRimACol: rgb(e.rimAColor, e.rimA), uRimBDir: norm(e.rimBDir), uRimBCol: rgb(e.rimBColor, e.rimB), uSky: rgb(e.sky), uGround: rgb(e.ground), uAmb: [e.ambient, e.softbox, e.shadow, e.shadowBias],
      uPtP: pp, uPtC: pc, uPtN: pts.length, uShadow: this.shTex, uShTexel: 1 / this.sh.w, uShadowM: SM } };
  }
  _draw(m, cam, env, t, pass, j) {
    const gl = this.gl, mat = m.mat, p = mat.prog.use(), W = m._w; p.setAll(env.u);
    p.setAll({ uModel: W, uView: cam.V, uProj: cam.P, uEye: cam.eye, uTime: t, uPass: pass, uFade: m.fade, uStoch: j.st, uOwn: m._own, uRes: [this.w, this.h] }); p.setAll(mat.base); p.setAll(m.u);
    if (!m._n) { const i = mat4.inv(W); m._n = new Float32Array([i[0], i[4], i[8], i[1], i[5], i[9], i[2], i[6], i[10]]); } p.set('uNrm', m._n); if (m.bones) p.set('uBones', m.bones);
    const flip = (W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5])) < 0; gl.frontFace(flip ? gl.CW : gl.CCW);
    if (mat.blend !== 'opaque' && mat.side === 'double' && !pass) { gl.enable(gl.CULL_FACE); if (mat.d.backfaces !== false) { gl.cullFace(gl.FRONT); m.vao.draw(); } gl.cullFace(gl.BACK); m.vao.draw(); }
    else { mat.side === 'double' ? gl.disable(gl.CULL_FACE) : gl.enable(gl.CULL_FACE); gl.cullFace(mat.side === 'back' ? gl.FRONT : gl.BACK); m.vao.draw(); }
    this.stats.draws++; this.stats.tris += m.vao.count / 3 * (m.vao.instanced ? m.vao.icount : 1);
  }
  _sub(scene, camera, t, j) {
    const gl = this.gl, T = this.T, e = scene.env, cam = this._camera(camera, j), env = this._env(e, j), list = scene.nodes.filter(n => n.vao && n.shown() && n.fade > 0.002); for (const m of list) { m._w = m.world(); m._n = null; if (m.mat.blend === 'opaque') { const [q, side] = scene.turn(m); m._own = [j.own(q), q * 57, side]; } }
    const solid = list.filter(m => m.mat.blend === 'opaque'), soft = list.filter(m => m.mat.blend !== 'opaque');
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.clearDepth(1);
    if (e.shadow > 0 || e.shafts > 0) { /* the light beams read the map too, even when nothing else throws a shadow */ this.sh.bind(); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3); const sc = { V: mat4.id(), P: env.SM, eye: cam.eye }, u = { ...env, u: { ...env.u, uShadow: this.shNone } }; for (const m of solid) if (m.shadow) this._draw(m, sc, u, t, 1, j); gl.disable(gl.POLYGON_OFFSET_FILL); }
    T.main.bind(); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.CULL_FACE);
    const bk = e.bgHook || '', bg = this.program(S.QUAD_VS, S.BG_FS(bk ? '#define HOOK\n' + bk : ''), 'backdrop').use(); bg.setAll(env.u).setAll({ uInvVP: cam.inv, uEye: cam.eye, uTime: t, uRes: [this.w, this.h] }).setAll(e.bgUniforms || {}); gl.depthMask(false); this._quad(bg, T.main); gl.depthMask(true);
    for (const m of solid.sort((a, b) => a.order - b.order)) this._draw(m, cam, env, t, 0, j);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    if (e.ao > 0) { this.p.ao.use().setAll({ uNd: T.main.colors[1], uProj: cam.P, uRad: e.aoRadius, uSeed: j.i, uRes: [this.w, this.h] }); this._quad(this.p.ao, T.ao); } else { T.ao.bind(); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.lit.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, null, 0);
    this.p.combine.use().setAll({ uCol: T.main.colors[0], uNd: T.main.colors[1], uAo: T.ao.colors[0], uShadow: this.shTex, uInvVP: cam.inv, uShadowM: env.SM, uEye: cam.eye, uKeyCol: env.u.uKeyCol, uKeyDir: env.u.uKeyDir, uAoTint: rgb(e.aoTint).map(v => v * 0.6), uShaft: [e.shafts, e.shaftRange, e.shaftNoise, e.shaftAniso], uSeed: j.i, uTime: t }); this._quad(this.p.combine, T.lit);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, T.lit.depth.tex, 0);
    if (soft.length) {
      gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const z = m => { const c = mat4.point(m._w, m.center || [0, 0, 0]), q = sub(c, cam.eye); return q[0] * cam.fwd[0] + q[1] * cam.fwd[1] + q[2] * cam.fwd[2]; };
      for (const m of soft.map(m => [m, z(m)]).sort((a, b) => a[0].order - b[0].order || b[1] - a[1])) this._draw(m[0], cam, env, t, 0, j);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.CULL_FACE);
    }
    gl.frontFace(gl.CCW);
    if (cam.ap > 0) { const fill = Math.min(1, 1.35 / Math.sqrt(j.n)); this.p.dof.use().setAll({ uCol: T.lit.colors[0], uNd: T.main.colors[1], uRes: [this.w, this.h], uLens: [cam.cocPx, cam.F, fill, this.h * 0.05], uSeed: j.i }); this._quad(this.p.dof, T.dof); return T.dof.colors[0]; }
    return T.lit.colors[0];
  }

  /** Render one finished frame. layersAt(time) returns [{scene, params, camera, mask:{type:'fade'|'iris',p,soft,center,noise,invert}}].
   *  Every sub-frame looks at its own moment within the shutter time, which lies evenly around t (engine/samples.js). The final colours (exposure, bloom, tint...) are those of t itself.
   *  keep: continue accumulating on top of the previous call (progressive refine), of: how many it will be in the end. */
  render({ t, layersAt, samples = 8, shutter = 0, frame = 0, overlay = null, keep = 0, of = 0 }) {
    const gl = this.gl, T = this.T, total = of || samples; this.stats.draws = this.stats.tris = 0; let post = null;
    const look = ts => { const L = layersAt(ts).filter(l => l && (!l.mask || l.mask.type !== 'fade' || (l.mask.invert ? l.mask.p < 1 : l.mask.p > 0))), w = L.map(l => !l.mask ? 1 : l.mask.invert ? 1 - l.mask.p : l.mask.p), sw = w.reduce((a, b) => a + b, 0) || 1; return L.map((l, q) => [l, w[q] / sw]); };
    const grade = (e, wt) => { const pv = { ...Object.fromEntries(POST.map(n => [n, e[n]])), tint: e.tint, lift: e.lift }; if (!post) { post = {}; for (const n of POST) post[n] = 0; post.tint = [0, 0, 0]; post.lift = [0, 0, 0]; } for (const n of POST) post[n] += pv[n] * wt; post.tint = mad(post.tint, pv.tint, wt); post.lift = mad(post.lift, pv.lift, wt); };
    if (!keep) { T.acc.bind(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); this.samplesDone = 0; }
    for (let k = 0; k < samples; k++) {
      const j = sample(keep + k, total, frame), ts = t + shutter * j.time, now = ts === t && !post;
      look(ts).forEach(([l, wt]) => {
        l.scene.pose(ts, l); const tex = this._sub(l.scene, l.camera, ts, j); if (now) grade(l.scene.env, wt);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); const m = l.mask || { type: 'none', p: 1 }, ty = m.type === 'fade' ? 1 : m.type === 'iris' ? 2 : 0;
        this.p.acc.use().setAll({ uCol: tex, uW: 1, uClamp: 60, uMask: [ty, m.p, m.soft ?? 0.2, m.invert ? 1 : 0], uMaskC: [m.center?.[0] ?? 0.5, m.center?.[1] ?? 0.5, this.w / this.h, m.noise ?? 0.25] }); this._quad(this.p.acc, T.acc); gl.disable(gl.BLEND);
      });
    }
    this.samplesDone = keep + samples; if (!post) for (const [l, wt] of look(t)) { l.scene.pose(t, l); grade(l.scene.env, wt); } post ||= { ...Object.fromEntries(POST.map(n => [n, ENV0[n]])), tint: [1, 1, 1], lift: [0, 0, 0] }; /* nothing on screen yet: a plain black frame */ const inv = 1 / this.samplesDone, B = T.bloom;
    if (post.bloom > 0) {
      this.p.down.use(); for (let i = 0; i < B.length; i++) { const src = i ? B[i - 1] : T.acc; this.p.down.setAll({ uCol: src.colors[0], uPx: [1 / src.w, 1 / src.h], uFirst: i ? 0 : 1, uScale: i ? 1 : inv, uThresh: post.bloomThreshold }); this._quad(this.p.down, B[i]); }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); this.p.up.use(); for (let i = B.length - 1; i > 0; i--) { this.p.up.setAll({ uCol: B[i].colors[0], uPx: [1 / B[i].w, 1 / B[i].h], uGain: 0.85 }); this._quad(this.p.up, B[i - 1]); } gl.disable(gl.BLEND);
    }
    if (overlay) { gl.bindTexture(gl.TEXTURE_2D, this.over.tex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, overlay); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }
    this.p.final.use().setAll({ uAcc: T.acc.colors[0], uBloom: B[0]?.colors[0] || this.white, uOver: overlay ? this.over : this.white, uHasOver: overlay ? 1 : 0, uInv: inv, uBloomAmt: post.bloom * 0.16, uGrain: post.grain, uVig: post.vignette, uChroma: post.chroma * 0.02, uSeed: frame % 1024, uExposure: post.exposure, uSatu: post.saturation, uContrast: post.contrast, uTint: post.tint, uLift: post.lift, uFlash: post.flash, uRes: [this.w, this.h] }); this._quad(this.p.final, null);
  }
  /** Screen position (0..1, y down) and depth of a world point for a camera, without jitter. */
  toScreen(camera, p) { const c = this._camera(camera, { lx: 0, ly: 0, ax: 0, ay: 0 }), q = mat4.project(c.clean, p); return { x: q[0] * 0.5 + 0.5, y: 0.5 - q[1] * 0.5, z: q[3], visible: q[3] > 0 }; }
}
