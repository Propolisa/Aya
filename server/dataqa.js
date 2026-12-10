// The clip-checks index the Data workspace reads (scripts/clip-checks.mjs writes data/cache/quality-index-<version>.json):
// GET /api/data/index answers the newest, gzipped where the browser takes it; 404 until a run has written one. GET
// /api/data/obstacles answers the clips' obstacle labels (src/corpus/obstacles/run.mjs writes data/exports/obstacles.json).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CACHE = process.env.QUALITY_CACHE ?? fileURLToPath(new URL('../data/cache/', import.meta.url));
const OBSTACLES = process.env.OBSTACLES_INDEX ?? fileURLToPath(new URL('../data/exports/obstacles.json', import.meta.url));
const newest = () => readdirSync(CACHE).filter((n) => /^quality-index-\w+\.json$/.test(n)).map((n) => ({ file: join(CACHE, n), at: statSync(join(CACHE, n)).mtimeMs })).sort((a, b) => b.at - a.at)[0];

// a route answering a JSON file, read again when it changes, gzipped where the browser takes it
function jsonRoute(server, route, find, missing) {
  let kept = null;
  server.middlewares.use(route, (req, res) => {
    const found = find();
    if (!found) { res.writeHead(404); res.end(missing); return; }
    if (kept?.file !== found.file || kept.at !== found.at) { const raw = readFileSync(found.file); kept = { ...found, raw, gz: gzipSync(raw) }; }
    const gz = /gzip/.test(req.headers['accept-encoding'] ?? '');
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(gz && { 'content-encoding': 'gzip' }) });
    res.end(gz ? kept.gz : kept.raw);
  });
}
const exists = (file) => { try { return { file, at: statSync(file).mtimeMs }; } catch { return null; } };

export const dataServer = () => ({
  name: 'aya-data',
  configureServer(server) {
    jsonRoute(server, '/api/data/index', newest, 'no clip-checks index yet: node scripts/clip-checks.mjs');
    jsonRoute(server, '/api/data/obstacles', () => exists(OBSTACLES), 'no obstacle labels yet: node src/corpus/obstacles/run.mjs');
  },
});
