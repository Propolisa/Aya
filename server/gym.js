// The Gym's server: a run plays a gym's tapes in scripts/gym.mjs (a browser of its own on this dev server) and answers
// its results; what the run wrote for the editor (the poses of its contact sheet) is served from data/gym.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const RUNNER = fileURLToPath(new URL('../scripts/gym.mjs', import.meta.url)), OUT = fileURLToPath(new URL('../data/gym/', import.meta.url)), NAME = /^[\w.-]+$/;
const body = (req) => new Promise((done) => { let s = ''; req.on('data', (d) => { s += d; }); req.on('end', () => done(s)); });

// the runner's last line is its result; the lines before are progress, shown in the dev server's console
const runGym = (input, aya) => new Promise((done, fail) => {
  const child = spawn(process.execPath, [RUNNER, '-'], { env: { ...process.env, AYA: aya } }); let out = '', err = '';
  child.stdout.on('data', (d) => { out += d; process.stdout.write(`gym: ${d}`); });
  child.stderr.on('data', (d) => { err += d; });
  child.on('close', (code) => (code ? fail(new Error(err.trim().split('\n').at(-1) || `the runner stopped (${code})`)) : done(out.trim().split('\n').at(-1))));
  child.stdin.end(JSON.stringify(input));
});

export const gymServer = () => ({
  name: 'aya-gym',
  configureServer(server) {
    server.middlewares.use('/api/gym/run', async (req, res) => {
      if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
      try { const aya = `http://localhost:${server.config.server.port}`; res.setHeader('content-type', 'application/json'); res.end(await runGym(JSON.parse(await body(req)), aya)); }
      catch (e) { res.writeHead(500); res.end(e.message); }
    });
    server.middlewares.use('/api/gym/out', (req, res) => {
      const [gym, file] = req.url.split('?')[0].split('/').filter(Boolean);
      if (!NAME.test(gym ?? '') || !NAME.test(file ?? '')) { res.writeHead(400); res.end(); return; }
      readFile(join(OUT, gym, file), (e, data) => { if (e) { res.writeHead(404); res.end(); return; } res.setHeader('content-type', file.endsWith('.png') ? 'image/png' : 'application/json'); res.end(data); });
    });
  },
});
