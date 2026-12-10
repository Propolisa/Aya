// Dev-server tool only: semantic search over the library (Motion Patches, CC BY-NC 4.0; see semantic/motionpatches.py).
// Its files stay in data/cache/semantic and never reach an export or a build.
//   GET  /api/semantic/<file>  index.json, index.i8, tags.json, text16.onnx, vocab.txt
//   POST /api/semantic/text    a query (JSON string) as its text embedding, from the Python encoder (the page's
//                              fallback where WebGPU is missing)
import { spawn } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.SEMANTIC_CACHE ?? at('../data/cache/semantic'), PYTHON = process.env.SEMANTIC_PYTHON ?? at('../.venv-semantic/Scripts/python.exe');
const FILES = { 'index.json': 'application/json', 'index.i8': 'application/octet-stream', 'tags.json': 'application/json', 'text16.onnx': 'application/octet-stream', 'vocab.txt': 'text/plain' };
const body = (req) => new Promise((done) => { let s = ''; req.on('data', (d) => { s += d; }); req.on('end', () => done(s)); });

// one encoder process, answering queries in turn
function encoder() {
  const child = spawn(PYTHON, [at('./semantic/motionpatches.py'), 'serve'], { env: { ...process.env, SEMANTIC_CACHE: CACHE }, stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: child.stdout }), waiting = [];
  lines.on('line', (line) => waiting.shift()?.resolve(line));
  const fail = (e) => { for (const w of waiting.splice(0)) w.reject(e); };
  child.on('error', (e) => { child.exitCode ??= -1; fail(new Error(`the semantic encoder could not start: ${e.code}`)); });
  child.on('exit', () => fail(new Error('the semantic encoder stopped')));
  child.stdin.on('error', () => {});
  return { child, embed: (q) => new Promise((resolve, reject) => { waiting.push({ resolve, reject }); child.stdin.write(`${JSON.stringify(q)}\n`); }) };
}

export const semanticServer = () => ({
  name: 'aya-semantic',
  configureServer(server) {
    let text = null;
    server.httpServer?.on('close', () => text?.child.kill());
    server.middlewares.use('/api/semantic', async (req, res) => {
      const name = req.url.split('?')[0].slice(1);
      if (name === 'text' && req.method === 'POST') {
        if (!existsSync(PYTHON)) { res.writeHead(503); res.end(`no Python encoder at ${PYTHON}: set up .venv-semantic (see semantic/motionpatches.py) or use WebGPU`); return; }
        try { if (!text || text.child.exitCode !== null) text = encoder(); res.setHeader('content-type', 'application/json'); res.end(await text.embed(JSON.parse(await body(req)))); }
        catch (e) { res.writeHead(500); res.end(e.message); }
        return;
      }
      const file = join(name === 'vocab.txt' ? join(CACHE, 'distilbert') : CACHE, name);
      if (!FILES[name] || !existsSync(file)) { res.writeHead(404); res.end(`no ${name}: run server/semantic/motionpatches.py embed`); return; }
      res.writeHead(200, { 'content-type': FILES[name] }); createReadStream(file).pipe(res);
    });
  },
});
