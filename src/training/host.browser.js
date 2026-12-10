// Training's host in a browser (host.js): the Aya folder the user picks, laid out as a checkout (the datasets
// in data/mocap, training's cache in data/cache, its exports and models in data/exports), read and written through the File System
// Access API; workers are Web Workers. The model is built in the worker that trains (build.js), from the medium export.
import { useHost } from './host.js';
import { buildModelFile } from '../motion/build.js';
import { CHARACTER_PRESETS } from '../motion/traversal/presets.js';
import { ratings, reviewsOf } from './feedback.js';

const parts = (path) => path.split('/').filter(Boolean);
async function dirOf(root, names, create = false) { let dir = root; for (const n of names) dir = await dir.getDirectoryHandle(n, { create }); return dir; }
async function fileOf(root, path, create = false) { const p = parts(path); return (await dirOf(root, p.slice(0, -1), create)).getFileHandle(p.at(-1), { create }); }
const fileAt = (root, path) => fileOf(root, path).then((h) => h.getFile());
// a collection's datablocks by id, its folders and all (reviews' ids are clip keys: 100style/Aeroplane_FW.bvh)
async function collection(root, path) {
  const out = {};
  const walk = async (dir, prefix) => {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'directory') await walk(h, `${prefix}${name}/`);
      else if (name.endsWith('.json')) out[`${prefix}${name.slice(0, -5)}`] = JSON.parse(await (await h.getFile()).text());
    }
  };
  await walk(await dirOf(root, parts(path)).catch(() => null) ?? { entries: async function* () {} }, '');
  return out;
}

// a folder under the picked one (FileSystemDirectoryHandle), its files by path
export const handleFolder = (root, under) => {
  const at = (path) => `${under}/${path}`;
  return {
    async list(dir) { try { const out = []; for await (const name of (await dirOf(root, parts(at(dir)))).keys()) out.push(name); return out; } catch { return []; } },
    read: (path) => fileAt(root, at(path)).then((f) => f.arrayBuffer()).then((b) => new Uint8Array(b), () => null),
    slice: async (path, offset, bytes) => new Uint8Array(await (await fileAt(root, at(path))).slice(offset, offset + bytes).arrayBuffer()),
    async write(path, bytes) { const out = await (await fileOf(root, at(path), true)).createWritable(); await out.write(bytes); await out.close(); },
    stat: (path) => fileAt(root, at(path)).then((f) => ({ size: f.size, time: f.lastModified }), () => null),
  };
};
const port = (w) => {
  const listeners = new Map(), wrap = (f) => listeners.get(f) ?? listeners.set(f, ({ data }) => f(data)).get(f);
  return {
    post: (m, transfer) => w.postMessage(m, transfer), on: (f) => w.addEventListener('message', wrap(f)), off: (f) => w.removeEventListener('message', wrap(f)),
    onError: (f) => w.addEventListener('error', (e) => f(e.error ?? new Error(e.message))), close: async () => w.terminate?.(),
  };
};

// the host for the Aya folder (root); parent: a training worker's port to the run, { on, post }
export function useBrowserHost(root, parent) {
  const exports = handleFolder(root, 'data/exports');
  useHost({
    data: handleFolder(root, 'data/mocap'), cache: handleFolder(root, 'data/cache'), exports, cores: navigator.hardwareConcurrency || 4,
    worker() { const w = new Worker(new URL('./pipeline/worker.browser.js', import.meta.url), { type: 'module' }); w.postMessage({ root }); return port(w); },
    parent,
    feedback: async () => ratings(reviewsOf(await collection(root, 'data/project/reviews'), await collection(root, 'data/global/reviews'))),
    async buildModel(out) {
      const pipeline = { id: 'default', stages: CHARACTER_PRESETS.default.stages }, gzipped = await exports.read(`${out}-medium.bin`);
      const { bytes, report } = await buildModelFile(pipeline, gzipped, { labels: await exports.read('move-labels.json') });
      await exports.write(`model-${out}.bin`, bytes); await exports.write(`model-${out}.json`, JSON.stringify(report, null, 1));
      return { done: 1 };
    },
  });
}
