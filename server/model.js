// The motion models on disk: a Pipeline's model file, built by src/motion/build.mjs in a process of its own (it reads
// the 25 MB export) into data/exports/model-<id>.bin, and served to the runtime in the page.
// POST /api/model/<id> with the Pipeline datablock builds it (its training events beside it) and answers the build's
// report; GET answers the file.
import { spawn } from 'node:child_process';
import { readFile, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const BUILDER = fileURLToPath(new URL('../src/motion/build.mjs', import.meta.url)), EXPORTS = process.env.EXPORTS ?? fileURLToPath(new URL('../data/exports/', import.meta.url)), NAME = /^[\w-]+$/;
export const modelPath = (id) => join(EXPORTS, `model-${id}.bin`);
const body = (req) => new Promise((done) => { let s = ''; req.on('data', (d) => { s += d; }); req.on('end', () => done(s)); });

const build = (id, pipeline) => new Promise((done, fail) => {
  const file = join(EXPORTS, `pipeline-${id}.json`); writeFileSync(file, JSON.stringify({ ...pipeline, id }));
  const child = spawn(process.execPath, [BUILDER, '--pipeline', file, '--events', join(EXPORTS, `model-${id}.events.ndjson`)]); let err = '';
  child.stdout.on('data', (d) => process.stdout.write(`model: ${d}`)); child.stderr.on('data', (d) => { err += d; });
  child.on('close', (code) => (code ? fail(new Error(err.trim().split('\n').at(-1) || `the build stopped (${code})`)) : readFile(join(EXPORTS, `model-${id}.json`), 'utf8', (e, report) => (e ? fail(e) : done(report)))));
});

export const modelServer = () => ({
  name: 'aya-model',
  configureServer(server) {
    server.middlewares.use('/api/model', async (req, res) => {
      const id = req.url.split('?')[0].split('/').filter(Boolean)[0];
      if (!NAME.test(id ?? '')) { res.writeHead(400); res.end('a pipeline id is letters, digits, _ and -'); return; }
      if (req.method === 'POST') {
        try { const report = await build(id, JSON.parse(await body(req))); res.setHeader('content-type', 'application/json'); res.end(report); }
        catch (e) { res.writeHead(500); res.end(e.message); }
        return;
      }
      readFile(modelPath(id), (e, data) => { if (e) { res.writeHead(404); res.end(`no model built for ${id}`); return; } res.setHeader('content-type', 'application/octet-stream'); res.end(data); });
    });
  },
});
