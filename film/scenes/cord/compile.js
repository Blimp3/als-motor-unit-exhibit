// Start all shader programs side by side instead of one after another: they are only started while the shapes are being built and collected at the end.
// The engine asks for the result of each program straight away, which costs 0.3 to 0.7 s per material. (Same trick as film/scenes/neuron/compile.js.)
import { Program } from '../../../engine/gl.js';

/** Run build() with deferred shader compilation, then wait for all programs. Returns what build() returns. */
export function sideBySide(E, build) {
  const gl = E.gl, jobs = [], own = Object.prototype.hasOwnProperty.call(E, 'program'), before = E.program; gl.getExtension('KHR_parallel_shader_compile');
  const start = (vs, fs, label) => {
    const key = vs + '\u0000' + fs; if (E.programs.has(key)) return E.programs.get(key);
    const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }, p = gl.createProgram(), job = Object.assign(Object.create(Program.prototype), { gl, label, u: {}, p, src: [vs, fs] });
    gl.attachShader(p, make(gl.VERTEX_SHADER, vs)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); E.programs.set(key, job); jobs.push(job); return job;
  };
  let out; E.program = start; try { out = build(); } finally { if (own) E.program = before; else delete E.program; }
  for (const j of jobs) {
    if (!gl.getProgramParameter(j.p, gl.LINK_STATUS)) new Program(gl, ...j.src, j.label);   // compile again the slow way: it throws with the source lines
    for (const s of gl.getAttachedShaders(j.p)) gl.deleteShader(s);
    let unit = 0; for (let i = 0, n = gl.getProgramParameter(j.p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(j.p, i), tex = [gl.SAMPLER_2D, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_3D, gl.SAMPLER_CUBE].includes(a.type); j.u[a.name.replace(/\[0\]$/, '')] = { loc: gl.getUniformLocation(j.p, a.name), type: a.type, size: a.size, unit: tex ? unit++ : -1 }; }
    delete j.src;
  }
  return out;
}
