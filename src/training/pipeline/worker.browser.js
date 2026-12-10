// A training worker in a browser: the data folder it is given first (host.browser.js), then the worker's stages
// (worker.js). Tasks that come while the stages load are held for them, as worker_threads holds them in Node.
import { useBrowserHost } from '../host.browser.js';

const early = [], hold = ({ data }) => early.push(data);
const parent = {
  on(f) { removeEventListener('message', hold); for (const m of early.splice(0)) f(m); addEventListener('message', ({ data }) => f(data)); },
  post: (m, transfer) => postMessage(m, transfer),
};
addEventListener('message', ({ data }) => { addEventListener('message', hold); useBrowserHost(data.root, parent); import('./worker.js'); }, { once: true });
