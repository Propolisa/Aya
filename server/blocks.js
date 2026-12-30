// The project on disk: one JSON file per datablock, project/<collection>/<id>.json, so git shows each change on its own;
// a Script's sources beside it, <id>.js.
// An id with slashes (a review's clip key, 100style/Aeroplane_FW.bvh) is a path of folders.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { SOURCE_FILES, sourceExtOf, splitSources, validPath } from '../src/store/store.js';
import { EXAMPLE } from '../src/store/copies.js';

export const PROJECT = fileURLToPath(new URL('../data/project/', import.meta.url));
// your projects (data/projects/<name>) and the examples kept in git (projects/<name>)
export const USER_PROJECTS = fileURLToPath(new URL('../data/projects/', import.meta.url)), EXAMPLES = fileURLToPath(new URL('../projects/', import.meta.url));
// Global (src/core/global.js), shared by every project: data/global, or the folder AYA_GLOBAL names
export const GLOBAL = process.env.AYA_GLOBAL ? resolve(process.env.AYA_GLOBAL) : fileURLToPath(new URL('../data/global/', import.meta.url));
export const NAME = /^[\w-]+$/;
// a project's folder: global is Global's, example:<name> that example's, a named one yours (data/projects) or else the
// example of that name, else the working one
export { EXAMPLE };
export const projectRoot = (name) => (!name ? PROJECT : name === 'global' ? GLOBAL : name.startsWith(EXAMPLE) && NAME.test(name.slice(EXAMPLE.length)) ? join(EXAMPLES, name.slice(EXAMPLE.length)) : !NAME.test(name) ? null
  : existsSync(join(USER_PROJECTS, name)) || !existsSync(join(EXAMPLES, name)) ? join(USER_PROJECTS, name) : join(EXAMPLES, name));

// a datablock's file, or null when the collection or id would leave the project
export const fileOf = (root, collection, id) => (validPath(collection, id) ? join(root, collection, `${id}.json`) : null);

const filesIn = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true, recursive: true }) : []).filter((d) => d.isFile()).map((d) => join(d.parentPath, d.name));
// A datablock without its lazy fields (paths, as 'frames.poses', its type marks lazy: src/core/doc.js lazyPaths), those it
// had named in $lazy; the app reads it whole when it needs them. Kept by file, read again only when its size or time
// changes.
const heads = new Map();
function headOf(block, paths) {
  const left = paths.filter((path) => path.split('.').reduce((v, k) => v?.[k], block) !== undefined);
  if (!left.length) return block;
  const out = structuredClone(block);
  for (const path of left) { const keys = path.split('.'), last = keys.pop(); delete keys.reduce((v, k) => v[k], out)[last]; }
  return { ...out, $lazy: left };
}
function jsonOf(file, lazy) {
  if (!lazy?.length) return JSON.parse(readFileSync(file, 'utf8'));
  const { size, mtimeMs } = statSync(file), kept = heads.get(file), key = lazy.join();
  if (kept?.size === size && kept.mtimeMs === mtimeMs && kept.key === key) return kept.head;
  const head = headOf(JSON.parse(readFileSync(file, 'utf8')), lazy);
  heads.set(file, { size, mtimeMs, key, head }); return head;
}
// a collection's datablocks by id, each with its sources (a Script's code, <id>.js) read from the files beside it,
// without the `lazy` fields
export const readCollection = (collection, root = PROJECT, lazy = null) => {
  const dir = join(root, collection), blocks = {};
  for (const file of filesIn(dir)) {
    const ext = file.endsWith('.json') ? 'json' : sourceExtOf(file); if (!ext) continue;
    const id = relative(dir, file).slice(0, -ext.length - 1).split(sep).join('/');
    if (ext === 'json') blocks[id] = { ...jsonOf(file, lazy), ...blocks[id] }; else ((blocks[id] ??= {}).sources ??= {})[ext] = readFileSync(file, 'utf8');
  }
  return blocks;
};
// one datablock as readCollection reads it, or null when it has no files
export const readBlock = (root, collection, id) => {
  const file = fileOf(root, collection, id); if (!file) return null;
  const base = file.slice(0, -'.json'.length), found = SOURCE_FILES.filter((ext) => existsSync(`${base}.${ext}`));
  const json = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  return json || found.length ? { ...json, ...(found.length && { sources: Object.fromEntries(found.map((ext) => [ext, readFileSync(`${base}.${ext}`, 'utf8')])) }) } : null;
};
// lazy: each collection's lazy fields, left out; a folder of no datablocks (an example's models) is none
// when each of a collection's datablocks was last written: { id: ms }
export const timesOf = (collection, root = PROJECT) => {
  const dir = join(root, collection);
  return Object.fromEntries(filesIn(dir).filter((f) => f.endsWith('.json')).map((f) => [relative(dir, f).slice(0, -'.json'.length).split(sep).join('/'), statSync(f).mtimeMs]));
};
export const readProject = (root = PROJECT, lazy = {}) => Object.fromEntries((existsSync(root) ? readdirSync(root, { withFileTypes: true }) : [])
  .filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => [d.name, readCollection(d.name, root, lazy[d.name])])
  .filter(([, blocks]) => Object.keys(blocks).length));

export function writeBlock(root, collection, id, block) {
  const file = fileOf(root, collection, id), [json, sources] = splitSources(block), base = file.slice(0, -'.json'.length);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);
  if (sources) for (const ext of SOURCE_FILES) if (typeof sources[ext] === 'string') writeFileSync(`${base}.${ext}`, sources[ext]); else rmSync(`${base}.${ext}`, { force: true });
}
// one datablock's files removed, its sources with it
export const removeBlock = (root, collection, id) => { const base = fileOf(root, collection, id).slice(0, -'.json'.length); for (const ext of ['json', ...SOURCE_FILES]) rmSync(`${base}.${ext}`, { force: true }); };

// A folder as a store area (src/store/store.js): files by name, / between folders, as bytes, each listed with its size
const gone = (read, otherwise) => { try { return read(); } catch (e) { if (e.code === 'ENOENT') return otherwise; throw e; } };
export const folderArea = (dir) => ({
  // (a folder or file removed while it is listed is left out)
  list: () => gone(() => readdirSync(dir, { withFileTypes: true, recursive: true }), []).filter((d) => d.isFile())
    .flatMap((d) => { const file = join(d.parentPath, d.name), size = gone(() => statSync(file).size, null); return size === null ? [] : [{ name: relative(dir, file).split(sep).join('/'), size }]; }),
  read: (name) => (existsSync(join(dir, name)) ? new Uint8Array(readFileSync(join(dir, name))) : null),
  write: (name, bytes) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), bytes); },
  remove: (name) => rmSync(join(dir, name), { force: true }),
});
