// Soma engine: the review reel. Only the changes from one scene to the next, one short clip each, with a small slate in the corner.
// clips() says which film frames to draw. slate() writes which change it is on top of a finished picture. Both are pure: same input, same result.
import { drawText, measureText, strokeOf } from '../type.js';
import { STYLE } from '../overlay.js';

/** One clip for every change of shot: `half` seconds before and after the middle of the change.
 *  id = b = the shot we go INTO, the same key as in SHOTS and HANDOFF (film/timing.js). mid = seconds, from = first film frame, count = frames. */
export function clips(SHOTS, { half = 1, fps = 60 } = {}) {
  const list = SHOTS.slice(1), count = Math.round(2 * half * fps), end = SHOTS[SHOTS.length - 1]?.end, last = Number.isFinite(end) ? Math.round(end * fps) - count : Infinity;
  return list.map((s, k) => { const mid = s.start + (s.in?.dur || 0) / 2; return { i: k + 1, n: list.length, id: s.id, a: SHOTS[k].id, b: s.id, mid, from: Math.max(0, Math.min(last, Math.round((mid - half) * fps))), count }; });
}

// Sizes in design pixels, as in engine/overlay.js: the short side of the frame is always 1080 of them.
export const SLATE = { size: 27, weight: 620, small: 23, smallWeight: 520, row: 37, pad: 16, x: 56, bottom: 50, arrow: 34, gap: 12, plate: 'rgba(5,8,22,.66)', ink: '#ffffff', warm: '#ffd166', soft: 'rgba(255,255,255,.84)' };
const name = { size: SLATE.size, weight: SLATE.weight }, note = { size: SLATE.small, weight: SLATE.smallWeight }, wide = (s, o) => measureText(s, o).width;
/** Numbers whose digits all take the same room, so a running time does not tremble. */
const steady = (g, s, x, y, o) => { const slot = wide('0', o) * 1.06; for (const ch of s) { const w = wide(ch, o), z = /\d/.test(ch) ? slot : w + 2; if (g) drawText(g, ch, x + (z - w) / 2, y, o); x += z; } return x; };

/** Box of the slate in frame pixels. The place is the lower left corner: labels end above the captions, captions are centred and at most
 *  STYLE.caption.maxWidth wide, time notes stand upper right and section titles upper left. Upright video has captions from edge to edge, so there it goes below them. */
export function slateBox({ W, H }, clip, t) {
  const k = Math.min(W, H) / 1080, vw = W / k, vh = H / k, L = SLATE, w = 2 * L.pad + Math.max(wide(clip.a, name) + 2 * L.gap + L.arrow + wide(clip.b, name), steady(null, t.toFixed(3), wide(`${clip.i}/${clip.n}`, note) + 22 + wide('t ', note) + 4, 0, note) + 8 + wide('s', note)), h = 2 * L.pad + L.row + L.size * .72;
  const captions = Math.min(STYLE.caption.maxWidth, vw - 2 * STYLE.safe.wide.x) / 2 + 26, y = H > W ? vh - STYLE.safe.tall.bottom + 34 : vw / 2 - captions > L.x + w ? vh - L.bottom - h : L.bottom;      // a nearly square picture has no free lower corner: upper left
  return { x0: L.x * k, y0: y * k, x1: (L.x + w) * k, y1: (y + h) * k, k };
}

/** The slate for film second t: which change, from where to where, and the time. Sets its own transform and puts the canvas state back. */
export function slate(ctx, { W, H }, clip, t) {
  const g = ctx, L = SLATE, b = slateBox({ W, H }, clip, t), k = b.k, x = b.x0 / k + L.pad, y1 = b.y0 / k + L.pad + L.small * .72, y2 = y1 + L.row;
  g.save(); g.setTransform(k, 0, 0, k, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.shadowColor = 'transparent'; g.lineCap = g.lineJoin = 'round';
  g.fillStyle = L.plate; g.beginPath(); g.roundRect(b.x0 / k, b.y0 / k, (b.x1 - b.x0) / k, (b.y1 - b.y0) / k, 13); g.fill();
  let q = x + drawText(g, `${clip.i}/${clip.n}`, x, y1, { ...note, weight: 700, color: L.warm }) + 22; q += drawText(g, 't ', q, y1, { ...note, color: L.soft }) + 4; q = steady(g, t.toFixed(3), q, y1, { ...note, color: L.soft }) + 8; drawText(g, 's', q, y1, { ...note, color: L.soft });
  q = x + drawText(g, clip.a, x, y2, { ...name, color: L.ink }) + L.gap; const m = y2 - L.size * .27, e = q + L.arrow;                                      // the arrow: a line and a head, as thick as the letters
  g.strokeStyle = L.warm; g.lineWidth = strokeOf(L.weight, L.size) * L.size / 1000; g.beginPath(); g.moveTo(q + 2, m); g.lineTo(e - 2, m); g.moveTo(e - 11, m - 8); g.lineTo(e - 2, m); g.lineTo(e - 11, m + 8); g.stroke();
  drawText(g, clip.b, e + L.gap, y2, { ...name, color: L.ink }); g.restore();
}
