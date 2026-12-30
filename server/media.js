// Media kept by the dev server (src/store/media.js): data/media/<hash>.<ext>, each file named by the hash of its bytes,
// so a name is written once and never changes. GET, PUT and DELETE /api/media/<name>.
import { createReadStream, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA } from './paths.js';

const NAME = /^[0-9a-f]{32}\.\w+$/;
export const mediaApi = ({ data = DATA } = {}) => async (req, res) => {
  const name = decodeURIComponent(req.url.split('?')[0].slice(1)), file = join(data, 'media', name);
  if (!NAME.test(name)) { res.writeHead(400); res.end('a media name is its hash and extension'); return; }
  if (req.method === 'GET') { if (existsSync(file)) createReadStream(file).pipe(res); else { res.writeHead(404); res.end(); } return; }
  if (req.method === 'DELETE') { rmSync(file, { force: true }); res.writeHead(204); res.end(); return; }
  if (req.method !== 'PUT') { res.writeHead(405); res.end(); return; }
  const chunks = []; for await (const c of req) chunks.push(c);
  if (!existsSync(file)) { mkdirSync(join(data, 'media'), { recursive: true }); writeFileSync(file, Buffer.concat(chunks)); }
  res.writeHead(204); res.end();
};
export const mediaServer = () => ({ name: 'aya-media', configureServer(server) { server.middlewares.use('/api/media', mediaApi()); } });
