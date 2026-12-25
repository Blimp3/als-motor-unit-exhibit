// Soma engine: thin WebGL2 layer. Programs, vertex arrays, render targets. No scene knowledge here.

export function createGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl) throw cannot('WebGL 2 is missing or switched off');
  here(gl); if (!gl.getExtension('EXT_color_buffer_float')) throw cannot('it cannot draw into float pictures, EXT_color_buffer_float');
  gl.getExtension('OES_texture_float_linear'); gl.getExtension('EXT_float_blend'); tryout(gl);
  return gl;
}
/** The error for a graphics chip that can never draw the film. `chip` tells the app that trying again does not help. */
const cannot = why => Object.assign(new Error(`This browser or graphics chip cannot draw Soma's pictures (WebGL: ${why}). Update the graphics driver, or open Soma in a current Edge or Chrome on a computer with its own graphics card. A finished video plays without it.`), { chip: true });
/** A card that the browser has just lost has no extensions and reads back zeros. That says nothing about what it can do, so it is not called unsuitable and the app still offers another try. */
const here = gl => { if (gl.isContextLost()) throw new Error('[graphics card] the browser lost the card before the engine could start. The card itself may be fine, so try again'); };
/** The names of the two extensions are only a promise. Every frame is a sum of float pictures that is then read between its pixels, so do exactly that once, with two pixels, and look at the numbers. */
function tryout(gl) {
  const p = new Program(gl, '#version 300 es\nout vec2 uv;void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}', '#version 300 es\nprecision highp float;in vec2 uv;out vec4 o;uniform sampler2D uSrc;void main(){o=texture(uSrc,uv);}', 'try-out');
  const F = { internal: gl.RGBA32F, type: gl.FLOAT }, src = texture(gl, 2, 1, { ...F, filter: gl.NEAREST, data: new Float32Array([1, 2, 3, 4, 3, 4, 5, 6]) }), sum = new Target(gl, [texture(gl, 2, 1, F)]), mid = new Target(gl, [texture(gl, 1, 1, F)]), vao = gl.createVertexArray();
  const draw = (tex, to) => { to.bind(); p.use().set('uSrc', tex); gl.drawArrays(gl.TRIANGLES, 0, 3); }, off = (t, ...want) => { t.bind(); const got = new Float32Array(t.w * 4); gl.readPixels(0, 0, t.w, 1, gl.RGBA, gl.FLOAT, got); return want.some((v, i) => Math.abs(got[i] - v) > .01); };
  gl.bindVertexArray(vao); gl.clearColor(0, 0, 0, 0); sum.bind(); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); draw(src, sum); draw(src, sum); gl.disable(gl.BLEND); const adds = !off(sum, 2, 4, 6, 8, 6, 8, 10, 12); draw(sum.colors[0], mid); const between = !off(mid, 4, 6, 8, 10), e = gl.getError();
  gl.bindVertexArray(null); gl.deleteVertexArray(vao); gl.deleteTexture(src.tex); sum.dispose(); mid.dispose(); gl.deleteProgram(p.p); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  here(gl);
  if (!adds) throw cannot('it does not add up float pictures, EXT_float_blend'); if (!between) throw cannot('it does not read between the pixels of float pictures, OES_texture_float_linear'); if (e) throw cannot('error 0x' + e.toString(16) + ' while adding up float pictures');
}

/** Does the program already hold this value? A program keeps its uniforms, so sending the same light and matrices again for every object is wasted work.
 *  Keeps a copy, because arrays are often changed in place. Long arrays (bones) are always sent. */
const held = (u, v) => {
  if (typeof v !== 'object') { if (Object.is(u.v, v)) return true; u.v = v; return false; }
  const n = v.length; if (!(n <= 64)) { u.v = null; return false; } const k = u.v?.length === n ? u.v : null; if (k) { let i = 0; while (i < n && Object.is(k[i], +v[i])) i++; if (i === n) return true; }
  if (k) k.set(v); else u.v = Float64Array.from(v); return false;
};

const numbered = src => src.split('\n').map((l, i) => String(i + 1).padStart(4) + '| ' + l).join('\n');

export class Program {
  constructor(gl, vs, fs, label = 'program') {
    this.gl = gl; this.label = label; this.u = {};
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return [s, src]; };
    const [v, vsrc] = sh(gl.VERTEX_SHADER, vs), [f, fsrc] = sh(gl.FRAGMENT_SHADER, fs), p = this.p = gl.createProgram();
    gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      if (gl.isContextLost()) throw new Error(`[graphics card] the browser lost the card while it built "${label}". This is not a mistake in the shader`);
      const why = [gl.getShaderInfoLog(v), gl.getShaderInfoLog(f), gl.getProgramInfoLog(p)].filter(Boolean).join('\n');
      const bad = gl.getShaderParameter(v, gl.COMPILE_STATUS) ? fsrc : vsrc, ln = +(/ERROR: \d+:(\d+)/.exec(why)?.[1] || 0);
      const near = numbered(bad).split('\n').slice(Math.max(0, ln - 6), ln + 4).join('\n');
      throw new Error(`[shader ${label}] ${why}\n${near}`);
    }
    for (const s of [v, f]) gl.deleteShader(s);      // linked: the program has its own copy, and the source goes when the program goes
    let unit = 0; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i), name = info.name.replace(/\[0\]$/, ''), tex = [gl.SAMPLER_2D, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_3D, gl.SAMPLER_CUBE].includes(info.type);
      this.u[name] = { loc: gl.getUniformLocation(p, info.name), type: info.type, size: info.size, unit: tex ? unit : -1 }; if (tex) unit += 1;
    }
  }
  use() { this.gl.useProgram(this.p); return this; }
  has(k) { return k in this.u; }
  /** Set one uniform. The GLSL type decides how the value is uploaded; unknown names are ignored. */
  set(name, v) {
    const u = this.u[name]; if (!u || v === undefined || v === null) return this; const gl = this.gl; if (u.unit < 0 && held(u, v)) return this;
    switch (u.type) {
      case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break; case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break; case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
      case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, v); break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break; case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
      default: gl.activeTexture(gl.TEXTURE0 + u.unit); gl.bindTexture(gl.TEXTURE_2D, v.tex || v); gl.uniform1i(u.loc, u.unit);
    }
    return this;
  }
  setAll(o) { for (const k in o) this.set(k, o[k]); return this; }
}

export function texture(gl, w, h, { internal = gl.RGBA16F, format = gl.RGBA, type = gl.HALF_FLOAT, filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE, data = null, compare = false } = {}) {
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (compare) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); }
  return { tex, w, h };
}
export const depthTexture = (gl, w, h, compare = false) => texture(gl, w, h, { internal: gl.DEPTH_COMPONENT32F, format: gl.DEPTH_COMPONENT, type: gl.FLOAT, filter: compare ? gl.LINEAR : gl.NEAREST, compare });

export class Target {
  constructor(gl, colors, depth = null) {
    this.gl = gl; this.colors = colors; this.depth = depth; this.fbo = gl.createFramebuffer(); const ref = colors[0] || depth; this.w = ref.w; this.h = ref.h;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    colors.forEach((c, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, c.tex, 0));
    if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth.tex, 0);
    gl.drawBuffers(colors.length ? colors.map((_, i) => gl.COLOR_ATTACHMENT0 + i) : [gl.NONE]); if (!colors.length) gl.readBuffer(gl.NONE);
    const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER); if (s !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer incomplete: 0x' + s.toString(16));
  }
  bind() { this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.fbo); this.gl.viewport(0, 0, this.w, this.h); return this; }
  dispose(keep = []) { for (const c of [...this.colors, this.depth]) if (c && !keep.includes(c)) this.gl.deleteTexture(c.tex); this.gl.deleteFramebuffer(this.fbo); }
}

// Fixed attribute slots shared by every material.
export const ATTR = { aPos: [0, 3], aNrm: [1, 3], aUV: [2, 2], aCol: [3, 4], aSkI: [4, 4], aSkW: [5, 4], iPos: [6, 4], iRot: [7, 4], iCol: [8, 4], iDat: [9, 4], iScl: [10, 3] };
const DEFAULTS = { aUV: [0, 0, 0, 0], aCol: [1, 1, 1, 1], aSkI: [0, 0, 0, 0], aSkW: [1, 0, 0, 0], iPos: [0, 0, 0, 1], iRot: [0, 0, 0, 1], iCol: [1, 1, 1, 1], iDat: [0, 0, 0, 0], iScl: [1, 1, 1, 1] };

/** GPU copy of a geometry plus optional per-instance streams. */
export class VertexArray {
  constructor(gl, geo, instances = null) {
    this.gl = gl; this.vao = gl.createVertexArray(); this.bufs = {}; this.count = geo.idx.length; this.icount = 0; this.missing = [];
    gl.bindVertexArray(this.vao);
    const st = { aPos: geo.pos, aNrm: geo.nrm, aUV: geo.uv, aCol: geo.col, aSkI: geo.skI, aSkW: geo.skW };
    for (const k in st) if (st[k]) this._attr(k, st[k], 0, gl.STATIC_DRAW); else this.missing.push(k);
    this.instanced = !!instances;
    if (instances) this.stream(instances, true); else this.missing.push('iPos', 'iRot', 'iCol', 'iDat', 'iScl');
    this.ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }
  _attr(k, data, div, usage) { const gl = this.gl, [loc, n] = ATTR[k], b = this.bufs[k] = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0); if (div) gl.vertexAttribDivisor(loc, div); }
  /** Upload instance streams: {count, pos(4n: xyz+scale), rot(4n), col(4n), dat(4n), scl(3n)}. Only the arrays given are touched. */
  stream(I, first = false) {
    const gl = this.gl; if (!first) gl.bindVertexArray(this.vao);
    const map = { iPos: I.pos, iRot: I.rot, iCol: I.col, iDat: I.dat, iScl: I.scl };
    for (const k in map) { if (!map[k]) { if (first) this.missing.push(k); continue; } if (this.bufs[k]) { gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[k]); gl.bufferData(gl.ARRAY_BUFFER, map[k], gl.DYNAMIC_DRAW); } else { this._attr(k, map[k], 1, gl.DYNAMIC_DRAW); this.missing = this.missing.filter(m => m !== k); } }
    this.icount = I.count ?? (I.pos.length / 4); if (!first) gl.bindVertexArray(null);
  }
  /** Give the graphics memory back. The object must not be drawn afterwards. */
  dispose() { const gl = this.gl; for (const k in this.bufs) gl.deleteBuffer(this.bufs[k]); gl.deleteBuffer(this.ib); gl.deleteVertexArray(this.vao); this.bufs = {}; }
  draw() {
    const gl = this.gl; gl.bindVertexArray(this.vao);
    for (const k of this.missing) gl.vertexAttrib4f(ATTR[k][0], ...DEFAULTS[k]);
    this.instanced ? this.icount > 0 && gl.drawElementsInstanced(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0, this.icount) : gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
  }
}
