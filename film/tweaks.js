// Edits made in the Studio room. They live in film/tweaks.json and apply everywhere: live film, explorer and final render.
//   palette: { signal:'#ffcc00' }                    replaces colours in film/palette.js before any scene is built
//   scenes:   { neuron:{ env:{ exposure:1.1 }, materials:{ soma:{ rough:.3 } }, params:{ glia:.2 } } }
//   shots:    { cord:{ camera:{ yaw:4, dolly:1.1 } } }      moves on top of a shot's own camera (film/camera.js, NEUTRAL)
//   handoffs: { neuron:{ melt:.02 } }                      how the change INTO a shot is joined (film/camera.js, JOIN)
//   meta:     { savedAt, note }                            who changed what and when; never read by the picture
// Scene, shot and palette files are never written to. Older files without `schema` still load.
// To make an edit permanent, copy the value into the scene file and remove it from tweaks.json.
import { C } from './palette.js';
import { rgb } from '../engine/math.js';

export const SCHEMA = 'soma.tweaks/2';
export const TWEAKS = { schema: SCHEMA, palette: {}, scenes: {}, shots: {}, handoffs: {}, meta: {} };
/** The sections that change the picture, in a fixed order: what Save compares and what the exporter records. */
export const PARTS = ['palette', 'scenes', 'shots', 'handoffs'];
export const PALETTE0 = { ...C };
let loaded = null;
/** Set when film/tweaks.json is there but could not be read. The app shows it, and the film render stops instead of drawing an hour without the edits. */
export const TROUBLE = { edits: null };
/** The text of film/tweaks.json as it was read. null: there was no file, undefined: it could not be read, or not all of it. The Studio replaces another text only after a question. */
export const FILE = { text: undefined };
export const loadTweaks = () => loaded ||= (async () => {
  for (let k = 1; k <= 3; k++) try {
    const r = await fetch(new URL('./tweaks.json', import.meta.url), { cache: 'no-store' }); if (!r.ok && r.status !== 404) throw new Error('HTTP ' + r.status);
    const text = r.ok ? await r.text() : null; let whole = true; if (r.ok) { const j = JSON.parse(text); if (j.schema && j.schema !== SCHEMA) console.warn(`film/tweaks.json is ${j.schema}, this engine writes ${SCHEMA}; known parts are used`); for (const p of [...PARTS, 'meta']) Object.assign(TWEAKS[p], j[p]);
      for (const k in j) if (!Object.hasOwn(TWEAKS, k)) TWEAKS[k] = j[k];      // what this engine does not know is kept, so a save from the Studio writes it back
      whole = !text.includes('\uFFFD') && [j, j.meta, ...PARTS.map(p => j[p])].every(v => v == null || v.constructor === Object); }      // a letter that is not UTF-8, or text where a group belongs, would not survive a save
    FILE.text = whole ? text : undefined; TROUBLE.edits = null; break;
  } catch (e) { TROUBLE.edits = e.message; if (k < 3) await new Promise(go => setTimeout(go, 150 * k)); else console.warn('film/tweaks.json was not used:', e.message); }
  applyPalette();
})();
export const applyPalette = () => Object.assign(C, PALETTE0, TWEAKS.palette);

/** Where each material field lives in the shader uniforms: [uniform, index]. Colours have no index. */
export const FIELDS = { color: ['uColor'], sssColor: ['uSssCol'], rimColor: ['uRimCol'], emissive: ['uEmis'], rough: ['uMat', 0], spec: ['uMat', 1], sss: ['uMat', 2], metal: ['uMat', 3], rim: ['uMat2', 0], rimPow: ['uMat2', 1], alpha: ['uMat2', 2], trans: ['uMat2', 3] };
const put = (mat, f, v) => { const [u, i] = FIELDS[f] || []; if (!u) return; if (i === undefined) mat.base[u] = rgb(v); else { mat.base[u] = [...mat.base[u]]; mat.base[u][i] = v; } };

/** Bring a built scene in line with TWEAKS. Safe to call again after every edit. */
export function applyScene(scene) {
  const T = () => TWEAKS.scenes[scene.name] || {};
  if (!scene._plain) {
    scene._plain = { env: { ...scene.env }, params: { ...scene.params }, update: scene._update, mats: new Map() }; for (const n of scene.nodes) if (n.mat && !scene._plain.mats.has(n.mat)) scene._plain.mats.set(n.mat, { ...n.mat.base });
    scene._update = (t, p, s) => { scene._plain.update(t, p, s); if (T().env) Object.assign(s.env, T().env); };
  }
  for (const k in scene._plain.env) if (!(k in (T().env || {}))) scene.env[k] = scene._plain.env[k];
  Object.assign(scene.params, scene._plain.params, T().params);
  for (const [m, base] of scene._plain.mats) { Object.assign(m.base, base); const e = T().materials?.[m.name]; for (const f in e) put(m, f, e[f]); }
  return scene;
}
