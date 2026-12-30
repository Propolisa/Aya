// Aya's capture backend (docs/mocap-engines.md), at the config's mocap.backend: `node backend/server.mjs`.
//   GET /api/engines          { engines: [{ engine, models, delegate, renderer }] }, what it runs
//   WS  /api/engines/<engine> the engine's messages, as its Worker takes them in the browser
import { createServer } from 'node:http';
import { readConfig } from '../server/config.js';
import { upgrade } from './ws.mjs';
import * as gnm from './gnm.mjs';
import * as gemx from './gemx.mjs';

const ENGINES = { gnm, gemx }, url = new URL(readConfig().mocap.backend);

const server = createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  if (req.url !== '/api/engines') { res.writeHead(404); return res.end(); }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ engines: Object.values(ENGINES).map((e) => e.describe()).filter((e) => e.models.length) }));
});
server.on('upgrade', (req, socket) => {
  const engine = ENGINES[req.url.match(/^\/api\/engines\/(\w+)$/)?.[1]];
  if (!engine || req.headers.upgrade?.toLowerCase() !== 'websocket') return socket.destroy();
  engine.connect(upgrade(req, socket));
});
server.listen(+url.port || 80, url.hostname.replace(/^\[|\]$/g, ''), () => console.log(`Capture backend at ${url.origin}`));
