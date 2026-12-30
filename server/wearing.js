// A Wearable fitted to a model in Node, for a package that ships it (export/worn.js): the model loaded on a scene of its
// own, its maps decoded by sharp, the fit made on a worker thread so the server keeps answering.
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import sharp from 'sharp';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const read = (path) => new Uint8Array(readFileSync(join(PUBLIC, path)));
async function decode(bytes) {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), w: info.width, h: info.height };
}
export async function fitInNode(model, fitted, built) {
  const { offPageInput } = await import('../src/wearables/input.js');
  const input = await offPageInput(model, fitted, { read, decode, built });
  return new Promise((done, fail) => {
    const worker = new Worker(new URL('./wearing.worker.js', import.meta.url), { workerData: input });
    worker.once('message', ({ out, error }) => { worker.terminate(); error ? fail(new Error(error)) : done(out); });
    worker.once('error', fail);
  });
}
