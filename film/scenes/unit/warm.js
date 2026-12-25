// Compiles all shaders of the scene side by side. One after another they take several seconds the first time a machine sees them.
// While `build` runs, materials only note their shader source. Then the driver gets all of them at once and works on many threads;
// when they are done, the engine asks for the same programs as usual and finds them ready. (Better placed in the engine one day.)
const PATIENCE = 20000;                 // ms to wait at most; after that the engine simply compiles what is missing

export async function compileTogether(E, build) {
  const gl = E.gl, ext = gl.getExtension('KHR_parallel_shader_compile'); if (!ext) return build();
  const program = E.program, material = E.material, own = ['program', 'material'].map(k => Object.hasOwn(E, k)), jobs = new Map(), mats = []; let out;
  E.program = (vs, fs, label) => { if (/^bake/.test(label)) return program.call(E, vs, fs, label); const j = { vs, fs, label }; jobs.set(vs + fs, j); return j; };          // bakes are needed at once
  E.material = d => { const m = material.call(E, d); mats.push(m); return m; };
  try { out = build(); } finally { own[0] ? E.program = program : delete E.program; own[1] ? E.material = material : delete E.material; }
  const L = [...jobs.values()].filter(j => !E.programs.has(j.vs + '\u0000' + j.fs)).map(j => {
    const p = gl.createProgram(), S = [[gl.VERTEX_SHADER, j.vs], [gl.FRAGMENT_SHADER, j.fs]].map(([type, src]) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s; }); gl.linkProgram(p); return { p, S }; });
  const t0 = performance.now(), done = () => L.every(({ p }) => gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR));
  while (!done() && performance.now() - t0 < PATIENCE) await new Promise(r => setTimeout(r, 6));
  for (const m of mats) m.prog = E.program(m.prog.vs, m.prog.fs, m.prog.label);          // a broken shader still reports its error here
  for (const { p, S } of L) { S.forEach(s => gl.deleteShader(s)); gl.deleteProgram(p); } return out;
}
