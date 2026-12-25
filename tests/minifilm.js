// Tiny film used to check the exporter end to end: a flash and a beep on every whole second.
import look from './look.js';
export async function createFilm(E) { const sc = await look(E); return { renderAt(t, o = {}) { E.render({ t, layersAt: q => { const a = q * 1.2; sc.env.flash = 0; return [{ scene: sc, camera: { eye: [9 * Math.sin(a * .2), 1, 9 * Math.cos(a * .2)], at: [0, 0, 0], fov: 38, aperture: .1 } }]; }, ...o }); if (t % 1 < 0.05) { const gl = E.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT); } } }; }
