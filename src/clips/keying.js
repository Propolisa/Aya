// A Clip kept another way, keyed ahead: as it opens in the Clip editor or enters Pose mode, the reducer runs as a pure
// job in a worker (in the page where there is none), so the first edit finds it kept as keys (curves.commands.js
// keysToEdit). Each result is kept by the data it keyed, its kind and the tolerance.
import { toRaw } from 'vue';
import { formatOf, keyedWithin } from './formats.js';

const jobs = new WeakMap(), waiting = new Map();
let worker = null, next = 0;
function inWorker(data, kind, tolerance) {
  if (typeof Worker === 'undefined') return Promise.resolve().then(() => keyedWithin(data, kind, tolerance));
  worker ??= Object.assign(new Worker(new URL('./keying.worker.js', import.meta.url), { type: 'module' }), {
    onmessage: ({ data: { id, error, ...made } }) => { const [done, fail] = waiting.get(id); waiting.delete(id); if (error) fail(new Error(error)); else done(made); },
  });
  const id = next++;
  worker.postMessage({ id, data: JSON.parse(JSON.stringify(data)), kind, tolerance });
  return new Promise((done, fail) => waiting.set(id, [done, fail]));
}
const jobOf = (data, kind, tolerance) => jobs.get(toRaw(data))?.get(`${kind} ${JSON.stringify(tolerance)}`);
// the job keying data of a kind within a tolerance, started when none is
export function keyAhead(data, kind, tolerance) {
  const raw = toRaw(data), all = jobs.get(raw) ?? jobs.set(raw, new Map()).get(raw), key = `${kind} ${JSON.stringify(tolerance)}`;
  if (!all.has(key)) {
    const job = { made: null, done: null };
    job.done = inWorker(raw, kind, tolerance).then((made) => (job.made = made), () => all.delete(key));
    all.set(key, job);
  }
  return all.get(key);
}
// what a job keyed, { keyed, worst }, once it has
export const keyedAhead = (data, kind, tolerance) => jobOf(data, kind, tolerance)?.made ?? null;
// a promise that data kept another way has been keyed, the cursor waiting meanwhile; at once when it has, or is keys
export async function keyedFirst(data, kind, tolerance) {
  if (!data || formatOf(data)?.id === 'keys') return;
  const job = keyAhead(data, kind, tolerance);
  if (job.made) return;
  document.documentElement.style.cursor = 'progress';
  try { await job.done; } finally { document.documentElement.style.cursor = ''; }
}
