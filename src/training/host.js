// Where training runs: the one seam between Node and the browser. Training reads the datasets, keeps its cache, writes
// its exports and starts its workers only through the host an entry point installs: host.node.mjs (data/ on disk,
// worker_threads) or host.browser.js (a data folder the user picks, the cache and exports in this browser, Web Workers).
// The corpus modules read the datasets as the dev server answers them (/data/<set>/ listings and files): the host
// answers those routes in place of the network.
/** @typedef {{ list(dir: string): Promise<string[]>, read(path: string): Promise<Uint8Array|null>,
 *   slice(path: string, offset: number, bytes: number): Promise<Uint8Array>, write(path: string, bytes: Uint8Array|string): Promise<void>,
 *   stat(path: string): Promise<{ size: number, time: number }|null> }} Folder */
/** @typedef {{ post(message: object, transfer?: Transferable[]): void, on(listener: (message: object) => void): void,
 *   off(listener: (message: object) => void): void, onError(listener: (e: Error) => void): void, close(): Promise<unknown> }} Port */
/** @typedef {{ data: Folder, cache: Folder, exports: Folder, cores: number, worker(): Port, parent?: Port,
 *   feedback(): Promise<object>, buildModel(out: string, signal?: AbortSignal): Promise<unknown> }} Host */
let current = null;

const MOTION = /\.(bvh|csv|json|txt)$/;
async function answer(url) {
  if (url === '/feedback') return JSON.stringify(await current.feedback());
  const listing = url.match(/^\/data\/([\w-]+)\/$/);
  if (listing) return JSON.stringify((await current.data.list(listing[1])).filter((n) => MOTION.test(n)));
  const file = url.match(/^\/data\/([\w-]+\/[\w.-]+)$/), bytes = file && await current.data.read(file[1]);
  if (bytes) return bytes;
  throw new Error(`no route for ${url}`);
}

/** @param {Host} next */
export function useHost(next) {
  if (!current) {
    const web = globalThis.fetch;
    globalThis.fetch = async (url, options) => (String(url).startsWith('/')
      ? answer(decodeURIComponent(String(url).split('?')[0])).then((b) => new Response(b), () => new Response('', { status: 404 })) : web(url, options));
  }
  current = next;
}
/** @returns {Host} */
export function host() {
  if (!current) throw new Error('no training host: import src/training/host.node.mjs or host.browser.js first');
  return current;
}

// a JSON file in a folder, or fallback when it is missing or unreadable
export const readJson = async (folder, path, fallback) => { try { return JSON.parse(new TextDecoder().decode(await folder.read(path))); } catch { return fallback; } };
