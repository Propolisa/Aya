// The corpus labelled by the action taxonomy (src/corpus/taxonomy/run.mjs writes data/exports/taxonomy.json):
// GET /api/taxonomy answers it, 404 until a run has written it.
import { readFile } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const EXPORTS = process.env.EXPORTS ?? fileURLToPath(new URL('../data/exports/', import.meta.url));
export const taxonomyServer = () => ({
  name: 'aya-taxonomy',
  configureServer(server) {
    server.middlewares.use('/api/taxonomy', (req, res) => readFile(join(EXPORTS, 'taxonomy.json'), (e, data) => {
      if (e) { res.writeHead(404); res.end('no taxonomy yet: node src/corpus/taxonomy/run.mjs'); return; }
      res.setHeader('content-type', 'application/json'); res.end(data);
    }));
  },
});
