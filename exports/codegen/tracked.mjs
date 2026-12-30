// The example projects kept in the repository (projects/), loaded as the app loads one: each datablock by its type, its
// defaults filled and its links read, so what the analysis plays and reads depends on tracked sources alone, never data/.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './host.node.mjs';
import { moduleOrder, rel } from './graph.mjs';

// the examples the packages are made from (equivalence/packages.js): Default's Character is the preset, with no Scripts
export const EXAMPLES = ['hello', 'action-pack', 'archer'];
// (the types of their datablocks, the libraries they link and the runtime's layer kinds, which name a layer's Clips)
export const TYPES = ['src/core/builtins.js', 'src/motion/characters.js', 'src/clips/clip.js', 'src/input/actions.js', 'src/input/maps.js', 'src/motion/stages.js',
  'src/store/saving.js', 'src/motion/skeleton.js', 'src/motion/preset-library.js', 'src/motion/game/character.js', 'src/core/doc.js', 'src/store/store.js'];

export const filesIn = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(join(dir, e.name)) : [join(dir, e.name)]));
const dirOf = (name) => {
  const dir = resolve(ROOT, 'projects', name);
  if (!existsSync(dir)) throw new Error(`no projects/${name}: the analysis is made from the tracked examples`);
  return dir;
};

// a hash of the examples' files, the modules given and every module they import, and the folders given
export function inputsHash(names, modules, folders = []) {
  const files = [...new Set([...names.flatMap((n) => filesIn(dirOf(n))), ...modules.flatMap((f) => moduleOrder(resolve(ROOT, f)).order), ...folders.flatMap((d) => filesIn(resolve(ROOT, d)))])].sort();
  const hash = createHash('sha256');
  for (const f of files) hash.update(rel(f)).update(readFileSync(f));
  return hash.digest('hex').slice(0, 16);
}

// an example's data as readers in the app see it
export async function trackedData(name) {
  const dir = dirOf(name), scan = new Map();
  for (const f of filesIn(dir)) {
    const path = rel(f).slice(`projects/${name}/`.length), at = path.lastIndexOf('.'), key = path.slice(0, at), ext = path.slice(at + 1);
    if (path.startsWith('.') || !key.includes('/')) continue;
    const { sourceExtOf } = await import('../../src/store/store.js'), block = scan.get(key)?.block ?? {};
    if (ext === 'json') scan.set(key, { block: { ...JSON.parse(readFileSync(f, 'utf8')), ...(block.sources && { sources: block.sources }) } });
    else if (sourceExtOf(path)) scan.set(key, { block: { ...block, sources: { ...block.sources, [ext]: readFileSync(f, 'utf8') } } });
  }
  for (const f of TYPES) await import(pathToFileURL(resolve(ROOT, f)).href);
  const { createDoc } = await import('../../src/core/doc.js'), { projectOf } = await import('../../src/store/store.js');
  const doc = createDoc();
  doc.load(projectOf(scan));
  return doc.data;
}
