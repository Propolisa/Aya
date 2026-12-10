// The corpus's routes on the dev server: the motion capture (read only), the reviews training reads, and the analysis
// caches and exports training writes and the app reads back.
//   GET  /data/<set>/              a set's files, as a JSON list
//   GET  /data/<set>/<file>        a motion file or its table (.bvh, .csv, .json, .txt) from data/mocap
//   GET  /feedback, /comments      the reviews' ratings and threads (reviews.mjs)
//   GET|POST /cache/<key>          a clip's kept analysis (data/cache), keyed by the code and mean that made it
//   GET|POST /pack/<key>           a corpus pack (binary): every clip's results for one analysis code and clip list
//   GET|POST /export/<quality>     an export (binary, data/exports): what Characters are built from
import { readFile, readdir, mkdir, writeFile, rm, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { DATA, CACHE, EXPORTS } from './paths.js';
import { readReviews, ratings, threads } from './reviews.mjs';

const MOCAP = join(DATA, 'mocap'), TYPES = { '.bvh': 'text/plain', '.csv': 'text/csv', '.json': 'application/json', '.txt': 'text/plain' };
// (another analysis code's results go once a week unused: checkouts share the cache)
const STALE = 7 * 24 * 3600e3;
const send = (res, status, body = '', type = 'application/json') => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
const bodyOf = async (req) => { const parts = []; for await (const d of req) parts.push(d); return Buffer.concat(parts); };

async function kept(req, res, file, type) {
  if (req.method === 'POST') { await mkdir(dirname(file), { recursive: true }); await writeFile(file, await bodyOf(req)); return send(res, 204); }
  try { send(res, 200, await readFile(file), type); } catch { send(res, 404); }
}
async function pruneStale(dir, code) {
  const now = Date.now();
  for (const f of await readdir(dir)) if (/^(pack|clip|rot)-/.test(f) && f.split('-')[1] !== code && now - (await stat(join(dir, f))).mtimeMs > STALE) await rm(join(dir, f));
}

const routes = [
  [/^\/data\/([\w-]+)\/$/, async (req, res, [, set]) => {
    try { send(res, 200, JSON.stringify((await readdir(join(MOCAP, set))).filter((n) => /\.(bvh|csv|json|txt)$/.test(n)))); } catch { send(res, 404, '[]'); }
  }],
  [/^\/data\/([\w-]+\/[\w.-]+)(\.(?:bvh|csv|json|txt))$/, async (req, res, [, file, ext]) => {
    try { send(res, 200, await readFile(join(MOCAP, file + ext)), TYPES[ext]); } catch { send(res, 404); }
  }],
  [/^\/feedback$/, (req, res) => send(res, 200, JSON.stringify(ratings(readReviews())))],
  [/^\/comments$/, (req, res) => send(res, 200, JSON.stringify(threads(readReviews())))],
  [/^\/cache\/([\w-]+)$/, (req, res, [, key]) => kept(req, res, join(CACHE, `${key}.json`))],
  [/^\/pack\/([\w-]+)$/, async (req, res, [, key]) => {
    await kept(req, res, join(CACHE, `${key}.bin`), 'application/octet-stream');
    if (req.method === 'POST') await pruneStale(CACHE, key.split('-')[1]);
  }],
  [/^\/export\/(low|medium|high)$/, (req, res, [, quality]) => kept(req, res, join(EXPORTS, `${quality}.bin`), 'application/octet-stream')],
];

export const corpusServer = () => ({
  name: 'aya-corpus',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      for (const [pattern, answer] of routes) {
        const match = url.match(pattern);
        if (match) return Promise.resolve().then(() => answer(req, res, match)).catch((e) => { console.warn(url, e.message); if (!res.headersSent) send(res, 500); else res.destroy(); });
      }
      next();
    });
  },
});
