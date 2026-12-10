// The Atlas's data: the high export (every clip's cycles and moves, data/exports) summarized once (atlasOf) and
// kept while the dev server runs. GET /api/atlas answers it; ?fresh makes it again from the export as it is now.
import { gunzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { EXPORTS } from './paths.js';
import { unpack } from '../src/training/pack.js';
import { atlasOf } from '../src/atlas/summary.js';

async function summarize() {
  const zipped = gunzipSync(await readFile(join(EXPORTS, 'high.bin')).catch(() => { throw new Error('no high export yet: train one in the Training workspace'); }));
  return JSON.stringify(atlasOf(unpack(zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength))));
}

export const atlasServer = () => ({
  name: 'aya-atlas',
  configureServer(server) {
    let made = null;
    server.middlewares.use('/api/atlas', async (req, res) => {
      if (!made || req.url.includes('fresh')) made = summarize();
      try { res.setHeader('content-type', 'application/json'); res.end(await made); }
      catch (e) { made = null; res.writeHead(502); res.end(e.message); }
    });
  },
});
