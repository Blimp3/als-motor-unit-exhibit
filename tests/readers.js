// The encoder's own reader and fault() in tools/soma.py must agree on every file of frames: one that only the encoder refuses would never be drawn again. Part r of tests/export_test.py makes the files and compares.
//   args: list = a JSON file [{ dir, range, W, H, fps }], out = where the answers go: [null or why it was refused]
import { readFrames, helpers } from '../engine/export/film-export.js';
export default async ({ job: { args }, log, save }) => {
  const crew = helpers(1), out = []; for (const { dir, range, W, H, fps } of await (await fetch('/' + args.list)).json()) { let why = null, n = 0; try { for await (const x of readFrames({ dir, ranges: [range], W, H, fps }, crew)) n += x.data.length === W * H * 1.5 ? 1 : NaN; if (n !== range.b - range.a) why = n + ' frames came out'; } catch (e) { why = e.message; } out.push(why); }
  crew.end(); await save(args.out, new Blob([JSON.stringify(out)])); await log(`${out.length} files read, ${out.filter(x => x).length} refused`);
};
