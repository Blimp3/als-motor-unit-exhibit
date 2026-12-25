// Soma engine: what a sound file was made from. Every command that makes a layer of sound writes it into made.json next to the files. Whoever uses a layer later compares that with what is there now.
// File times play no part: a file that was copied or touched stays valid, one with other content does not.
//   made.json   { layer: { files: { name: id }, from: { files: { path: id }, settings: { name: value } } }, ... }
//               files: what was written, next to made.json. from.files: what it was made of, paths from the project folder; for a mix just the names of its parts. from.settings: the numbers and texts that shaped it, as they were.
//   id          the first 20 digits of the SHA-256 of the bytes, the same number as sha() in tools/soma.py
// The same sources always give the same made.json: there is no date in it, and the names are in order.
const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))), plain = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
/** The number of some bytes (ArrayBuffer or Blob). */
export async function idOf(data) { const h = await crypto.subtle.digest('SHA-256', data instanceof Blob ? await data.arrayBuffer() : data); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 20); }
/** The number of a file of the project, or null when it is not there. */
export async function idAt(path) { const r = await fetch('/' + path, { cache: 'no-store' }); if (r.status === 404) return null; if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return idOf(await r.arrayBuffer()); }
/** { path: id } of several files. */
export async function idsAt(paths) { return Object.fromEntries(await Promise.all([...new Set(paths)].sort().map(async p => [p, await idAt(p)]))); }
/** made.json of a folder. {} when there is none. */
export async function readMade(dir) { const r = await fetch(`/${dir}/made.json`, { cache: 'no-store' }); if (r.status === 404) return {}; if (!r.ok) throw new Error(`${dir}/made.json: HTTP ${r.status}`); try { return await r.json(); } catch { throw new Error(`${dir}/made.json cannot be read. Delete it and make the sound again`); } }
/** Writes the entries of new layers ({ layer: { files: { name: Blob or id }, from } }) and keeps the others. Call it last: until then the old entry does not fit the new files, and check() says so. */
export async function writeMade(save, dir, layers) {
  const M = await readMade(dir); for (const [k, { files, ...rest }] of Object.entries(layers)) { M[k] = { files: {}, ...plain(rest) }; for (const [n, f] of Object.entries(files)) M[k].files[n] = typeof f === 'string' ? f : await idOf(f); }
  for (const e of Object.values(M)) { e.files = sorted(e.files); if (e.from?.files) e.from.files = sorted(e.from.files); }
  await save(`${dir}/made.json`, new Blob([JSON.stringify(sorted(M), null, 1).replace(/[[{][^[\]{}]*[\]}]/g, s => s.replace(/\s*\n\s*/g, ' '))], { type: 'application/json' })); // the innermost lists on one line each
}

const show = v => { const s = JSON.stringify(v) ?? 'nothing'; return s.length > 70 ? s.slice(0, 67) + '...' : s; };
/** Every place where two values differ, in words: 'ride 31: [154,21] → [154,20]'. */
export function differ(a, b, name = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  const list = v => v && typeof v === 'object', flat = v => Array.isArray(v) && !v.some(list); if (!list(a) || !list(b) || Array.isArray(a) !== Array.isArray(b) || (flat(a) && flat(b))) return [`${name}: ${show(a)} → ${show(b)}`.trim()];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => differ(a[k], b[k], `${name} ${k}`.trim())); // the order of the names in an object does not matter
}
/** What does not fit in one layer: [{ layer, kind, what }], empty when all is well.
 *  kind: 'changed' = made from something else than what is there now, or not the file that was made. 'gone' = a source is not there, so nobody can tell. 'unknown' = there is no note about it.
 *  entry: made.json's entry. files: { name: id } as they are now, or null = not looked at. now: { files, settings } that the layer would be made from today, or null = not looked at. told: own words for the difference of a setting, { name: (then, now) => [text] }. */
export function compare(layer, entry, { files = null, now = null, told = {} } = {}) {
  if (!entry?.files || !entry.from) return [{ layer, kind: 'unknown', what: `made.json does not say what ${layer} was made from` }];
  const out = [], add = (kind, what) => out.push({ layer, kind, what }); if (files) for (const [n, id] of Object.entries(entry.files)) if (files[n] == null) add('gone', `${n} is not there`); else if (files[n] !== id) add('changed', `${n} is not the file that was made`);
  if (entry.draft?.length) add('changed', `it is a draft (${entry.draft.join('; ')})`);
  if (now) {
    const A = entry.from.files || {}, B = now.files || {}, S = entry.from.settings || {}, T = plain(now.settings || {});
    for (const p of new Set([...Object.keys(A), ...Object.keys(B)])) if (!(p in B)) add('changed', `${p} is no longer used`); else if (B[p] === null) { if (p in A) add('gone', `${p} is not there`); } else if (!(p in A)) add('changed', `${p} is new`); else if (A[p] !== B[p]) add('changed', `${p} has changed`);
    for (const k of new Set([...Object.keys(S), ...Object.keys(T)])) if (JSON.stringify(S[k]) !== JSON.stringify(T[k])) for (const t of told[k] ? told[k](S[k] ?? [], T[k] ?? []) : differ(S[k], T[k], k)) add('changed', t);
  }
  return out;
}
/** compare() with the files of a folder as they are now. */
export async function check(dir, layer, { now = null, told, made = null } = {}) {
  const e = (made || await readMade(dir))[layer], files = e?.files ? Object.fromEntries(await Promise.all(Object.keys(e.files).map(async n => [n, await idAt(`${dir}/${n}`)]))) : null; return compare(layer, e, { files, now, told });
}
/** One line for people: the first few things and how many more. */
export const inWords = (P, most = 4) => P.slice(0, most).map(p => p.what).join('; ') + (P.length > most ? `; and ${P.length - most} more` : '');
