// Each Wearable worn on a model: derived data, kept in the project's derived area (store.js) by the name kept.js gives
// it, so it is made once (in a worker, worn.worker.js) on any device and read back after, and an export finds it there.
// `wornFor` gives it when ready, else starts it and gives PENDING; `ready` is called once it is.
import { derivedArea } from '../store/storage.js';
import { keptName, packed, unpacked } from './kept.js';

export const PENDING = { pending: true };
const made = new WeakMap();

// mesh: what it is kept by in memory; wearable: what of it the fit is made from (kept.js fittedOf); model: the model's
// key, with the `build` it has on (geometry/build.js); source: { input() (a promise of the worker's input: { body, bytes, wearable, images }) }
export function wornFor(mesh, wearable, model, source, ready, build = '') {
  const byKey = made.get(mesh) ?? made.set(mesh, new Map()).get(mesh), key = JSON.stringify(wearable) + build;
  if (!byKey.has(key)) {
    byKey.set(key, PENDING);
    kept(wearable, model, source).then((out) => ({ out }), (error) => ({ error: error.message })).then((got) => { byKey.set(key, got); ready(); });
  }
  return byKey.get(key);
}
async function kept(wearable, model, source) {
  const area = derivedArea(), name = await keptName(wearable, model);
  const found = await area?.read(name).then(unpacked).catch(() => null);
  if (found) return found;
  const out = await fitInWorker(await source.input());
  area?.write(name, packed(out)).catch(() => {});
  return out;
}
// the fit of a job's input (input.js), made in a worker
export async function fitInWorker(input) {
  const worker = new Worker(new URL('./worn.worker.js', import.meta.url), { type: 'module' });
  try {
    return await new Promise((done, fail) => {
      worker.onmessage = ({ data }) => (data.error ? fail(new Error(data.error)) : done(data.out));
      worker.onerror = (e) => fail(new Error(e.message));
      worker.postMessage(input);
    });
  } finally { worker.terminate(); }
}
