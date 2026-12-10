// The clip sets training reads, as an Aya folder holds them (data/mocap/<set>): each set's files there, its licence,
// where to get it and the converter that writes it as the corpus reads it (tools/datasets/<set>_bvh.py). Training runs
// on the sets present, on the dev server or in a browser over the same folder.
// node scripts/datasets.mjs [Aya folder, this checkout by default]
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LICENCES } from '../src/corpus/licences.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), folder = resolve(process.argv[2] ?? ROOT), mocap = join(folder, 'data/mocap');
const count = (set) => (existsSync(join(mocap, set)) ? readdirSync(join(mocap, set)).filter((f) => /\.(bvh|csv)$/.test(f)).length : 0);
console.log(`clip sets in ${mocap}\n`);
for (const [set, l] of Object.entries(LICENCES)) {
  const n = count(set), converter = existsSync(join(ROOT, `tools/datasets/${set}_bvh.py`)) && `tools/datasets/${set}_bvh.py`;
  console.log(`${n ? `${String(n).padStart(6)} files` : '     missing'}  ${set.padEnd(10)} ${l.name}, ${l.licence}${l.commercial ? '' : ' (not for games)'}`);
  if (!n) console.log(`${' '.repeat(19)}get it: ${l.source ?? l.url}${converter ? `, then ${converter}` : ''}`);
}
