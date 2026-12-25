// Compiles every shader of a scene at the same time. The engine compiles one and waits for it before it starts the next (11 s for this
// scene, with an empty browser cache); started all together they take 2 to 3 s. Use the returned `E` for building, then await done().
import { Program } from '../../../engine/gl.js';

export function parallel(E) {
  const gl = E.gl, jobs = new Map(), mats = [], shell = Object.create(E), ext = gl.getExtension('KHR_parallel_shader_compile');
  shell.program = (vs, fs, label) => {
    const key = vs + '\u0000' + fs; if (E.programs.has(key)) return E.programs.get(key);
    if (!jobs.has(key)) { const p = gl.createProgram(), sh = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => { const h = gl.createShader(type); gl.shaderSource(h, src); gl.compileShader(h); gl.attachShader(p, h); return h; }); gl.linkProgram(p); jobs.set(key, { p, sh, vs, fs, label }); }
    return key;                                                    // a placeholder, swapped for the real program in done()
  };
  shell.material = d => { const m = E.material.call(shell, d); mats.push(m); return m; };
  /** Waits without blocking the page, then hands the finished programs to the engine's own Program class. It sees a gl whose compile calls have already happened. */
  const done = async () => {
    for (const j of jobs.values()) while (ext && !gl.getProgramParameter(j.p, ext.COMPLETION_STATUS_KHR)) await new Promise(r => setTimeout(r, 4));
    for (const [key, j] of jobs) {
      const sh = j.sh.slice(), nop = () => {}, skip = { createShader: () => sh.shift(), createProgram: () => j.p, shaderSource: nop, compileShader: nop, attachShader: nop, linkProgram: nop };
      const seen = new Proxy(gl, { get: (o, k) => skip[k] || (typeof o[k] === 'function' ? o[k].bind(o) : o[k]) }), prog = new Program(seen, j.vs, j.fs, j.label); prog.gl = gl; E.programs.set(key, prog);
    }
    for (const m of mats) { if (typeof m.prog === 'string') m.prog = E.programs.get(m.prog); m.engine = E; }
  };
  return { E: shell, done };
}
