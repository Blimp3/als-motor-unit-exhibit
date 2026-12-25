// The same page on a plain website, for example GitHub Pages. tools/soma.py only answers at 127.0.0.1 and localhost, so at any other address nothing can write to film/tweaks.json or make a video.
// There the changes from the Studio stay in this browser. They reach Film and Explore as usual, and can be downloaded as a tweaks.json. Add ?web to the address to see the page like that at home.
import { TWEAKS, PARTS, SCHEMA, loadTweaks, applyPalette } from '../film/tweaks.js';

export const WEB = !/^(127\.0\.0\.1|localhost)$/.test(location.hostname) || new URLSearchParams(location.search).has('web');
/** Where this page comes from: name.github.io/project/ is made of github.com/name/project. Empty at any other address. */
export const SOURCE = location.href.replace(/^https:\/\/([\w-]+)\.github\.io\/([\w.-]+)\/.*$|^.*$/s, (_, who, what) => what ? `https://github.com/${who}/${what}` : '');
/** All projects of one person share one address on GitHub Pages, and with it this memory. So the name of the folder is part of the key. */
const KEY = 'soma.tweaks ' + new URL('.', location.href).pathname, group = v => v?.constructor === Object;

/** The edits that came with the page, without those that only this browser has. */
export let published = {};
/** Put these edits in the place of the ones in use. */
export const use = edits => { for (const p of PARTS) TWEAKS[p] = structuredClone(edits[p] || {}); applyPalette(); };
/** Remember these edits in this browser, null: forget them. False: this browser remembers nothing. */
export const keep = edits => { try { edits ? localStorage.setItem(KEY, JSON.stringify(edits)) : localStorage.removeItem(KEY); return true; } catch { return false; } };
/** Once, before the first room opens. Damaged edits, or those of another format, are not used. */
export async function recall() { await loadTweaks(); published = structuredClone(TWEAKS); try { const e = JSON.parse(localStorage.getItem(KEY)); if (e?.schema === SCHEMA && PARTS.every(p => group(e[p]))) use(e); } catch { /* nothing there, or nothing that can be read */ } }
