// Training's host in Node (host.js): the datasets in data/mocap, the cache in data/cache, the exports in data/exports
// (EXPORTS; TRAINING_CACHE for another cache), workers on worker_threads and the model built by src/motion/build.mjs in a process of its own.
import { Worker, parentPort } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { mkdir, open, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { useHost } from './host.js';

const at = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
export const ROOT = at(''), DATA = at('data/mocap'), CACHE = process.env.TRAINING_CACHE ?? at('data/cache'), EXPORTS = process.env.EXPORTS ?? at('data/exports');
globalThis.location ??= { search: '', href: 'http://localhost/' };

export const folder = (root) => ({
  list: (dir) => readdir(join(root, dir)).catch(() => []),
  read: (path) => readFile(join(root, path)).then((b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength), () => null),
  async slice(path, offset, bytes) {
    const file = await open(join(root, path)), out = new Uint8Array(bytes);
    try { await file.read(out, 0, bytes, offset); return out; } finally { await file.close(); }
  },
  async write(path, bytes) { const file = join(root, path); await mkdir(dirname(file), { recursive: true }); await writeFile(`${file}.part`, bytes); await rename(`${file}.part`, file); },
  stat: (path) => stat(join(root, path)).then((s) => ({ size: s.size, time: s.mtimeMs }), () => null),
});
const port = (w) => ({ post: (m, transfer) => w.postMessage(m, transfer), on: (f) => w.on('message', f), off: (f) => w.off('message', f), onError: (f) => w.on('error', f), close: () => w.terminate?.() });

function buildModel(out, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [at('src/motion/build.mjs'), '--source', join(EXPORTS, `${out}-medium.bin`), '--out', join(EXPORTS, `model-${out}.bin`)], { signal, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = ''; child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject); child.on('close', (code) => (code ? reject(new Error(err.trim().split('\n').at(-1) || `the model build stopped (${code})`)) : resolve({ done: 1 })));
  });
}

useHost({
  data: folder(DATA), cache: folder(CACHE), exports: folder(EXPORTS), cores: cpus().length,
  worker: () => port(new Worker(new URL('./pipeline/worker.node.mjs', import.meta.url))),
  parent: parentPort && port(parentPort),
  feedback: async () => { const { readReviews, ratings } = await import('../../server/reviews.mjs'); return ratings(readReviews()); },
  buildModel,
});
