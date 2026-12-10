// The saved training runs (src/training/events.js): every <name>.events.ndjson beside the exports, a model build's, a
// learned network's or an export training's, listed with the model each trained.
//   GET /api/runs          [{ file, id, trains, size, at }], newest first
//   GET /api/runs/<file>   the run's events
import { readdirSync, readFileSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const EXPORTS = process.env.EXPORTS ?? fileURLToPath(new URL('../data/exports/', import.meta.url)), RUN = /^[\w.-]+\.events\.ndjson$/;
// a run's first event, read from the head of its file (a run can be long)
function firstEvent(file) {
  const fd = openSync(file, 'r'), head = Buffer.alloc(65536), n = readSync(fd, head, 0, head.length, 0); closeSync(fd);
  try { return JSON.parse(head.subarray(0, n).toString().split('\n')[0]); } catch { return {}; }
}
const list = () => readdirSync(EXPORTS).filter((f) => RUN.test(f)).map((file) => {
  const path = join(EXPORTS, file), first = firstEvent(path), { size, mtimeMs } = statSync(path);
  return { file, id: first.id ?? file, trains: first.trains ?? 'export', size, at: mtimeMs };
}).sort((a, b) => b.at - a.at);

export const runsServer = () => ({
  name: 'aya-runs',
  configureServer(server) {
    server.middlewares.use('/api/runs', (req, res) => {
      const file = decodeURIComponent(req.url.split('?')[0].replace(/^\//, ''));
      if (!file) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(list())); return; }
      if (!RUN.test(file)) { res.writeHead(400); res.end('a run is a <name>.events.ndjson file'); return; }
      try { res.setHeader('content-type', 'application/x-ndjson'); res.end(readFileSync(join(EXPORTS, file))); }
      catch { res.writeHead(404); res.end(`no run ${file}`); }
    });
  },
});
