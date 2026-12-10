// Training on the dev server: one run at a time of src/training/pipeline/run.mjs in a process of its own, its training
// events (src/training/events.js) kept, saved beside the exports and streamed.
//   POST   /api/train          { export, sets?, model? } starts a run (409 while one runs); answers its id
//   GET    /api/train          the run's status: { running, id, export, last (its latest stage or done event), events }
//   DELETE /api/train          cancels the run
//   GET    /api/train/events   Server-Sent Events: the run's events so far, then each as it comes (?from=n skips n)
//   GET    /api/train/drift    ?export=: what changed since that export was trained (versions.js driftOf), with an estimate
import { spawn } from 'node:child_process';
import { createWriteStream, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { driftReport } from '../src/training/versions.js';

const RUNNER = fileURLToPath(new URL('../src/training/pipeline/run.mjs', import.meta.url)), EXPORTS = process.env.EXPORTS ?? fileURLToPath(new URL('../data/exports/', import.meta.url));
const STOP = 15000, NAME = /^[\w-]+$/, PROTECTED = new Set(['low', 'medium', 'high']);
const body = (req) => new Promise((done) => { let s = ''; req.on('data', (d) => { s += d; }); req.on('end', () => done(s)); });
const json = (res, value, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

let run = null; // { id, export, child, events: [], listeners: Set, last }
function start({ export: out = 'fast', sets, model = true }) {
  const args = [RUNNER, '--out', out, '--events', '-', ...(sets?.length ? ['--sets', sets.join(',')] : []), ...(model ? [] : ['--no-model'])];
  const child = spawn(process.execPath, args, { env: { ...process.env, EXPORTS } }), saved = createWriteStream(join(EXPORTS, `${out}.events.ndjson`));
  const current = run = { id: Date.now().toString(36), export: out, child, events: [], listeners: new Set(), last: null };
  let rest = '';
  const take = (line) => {
    if (!line.trim()) return; saved.write(`${line}\n`);
    const e = JSON.parse(line), i = current.events.push(e) - 1; if (e.kind === 'stage' || e.kind === 'done' || e.kind === 'clip') current.last = e;
    for (const send of current.listeners) send(e, i);
  };
  child.stdout.on('data', (d) => { const lines = (rest + d).split('\n'); rest = lines.pop(); lines.forEach(take); });
  let err = ''; child.stderr.on('data', (d) => { err += d; });
  child.on('close', (code) => {
    take(rest); saved.end();
    if (current.last?.kind !== 'done') take(JSON.stringify({ kind: 'done', t: current.events.at(-1)?.t ?? 0, ok: false, export: out, cancelled: current.cancelled ?? false, error: current.cancelled ? 'cancelled' : err.trim().split('\n').at(-1) || `the run stopped (${code})` }));
    current.child = null;
  });
  return current;
}
const status = () => run && { running: !!run.child, id: run.id, export: run.export, last: run.last, events: run.events.length };

const drift = (out) => driftReport(out, readJson(join(EXPORTS, `${out}.run.json`)));

export const trainServer = () => ({
  name: 'aya-train',
  configureServer(server) {
    server.middlewares.use('/api/train', async (req, res) => {
      const path = req.url.split('?')[0], query = new URL(req.url, 'http://aya').searchParams;
      if (path === '/events') {
        // (each event carries its index as its id, so a reconnecting EventSource resumes after the last it had; 204 tells it
        // the run has nothing more)
        const current = run, from = req.headers['last-event-id'] !== undefined ? +req.headers['last-event-id'] + 1 : +query.get('from') || 0;
        if (!current || (!current.child && from >= current.events.length)) { res.writeHead(204); res.end(); return; }
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        const send = (e, i) => res.write(`id: ${i}\ndata: ${JSON.stringify(e)}\n\n`);
        for (let i = from; i < current.events.length; i++) send(current.events[i], i);
        if (!current.child) { res.end(); return; }
        current.listeners.add(send); req.on('close', () => current.listeners.delete(send));
        return;
      }
      if (path === '/drift') {
        const out = query.get('export') ?? 'fast';
        if (!NAME.test(out)) { res.writeHead(400); res.end(); return; }
        json(res, drift(out)); return;
      }
      if (req.method === 'POST') {
        if (run?.child) { json(res, { error: 'a training run is going', ...status() }, 409); return; }
        const input = JSON.parse((await body(req)) || '{}');
        if (!NAME.test(input.export ?? 'fast') || PROTECTED.has(input.export)) { json(res, { error: 'an export is letters, digits, _ and -, and not low, medium or high (the trained exports the runtime reads)' }, 400); return; }
        json(res, { id: start(input).id }); return;
      }
      // (asked to stop, the run keeps what it finished; one that does not stop within STOP ms is ended)
      if (req.method === 'DELETE') { const { child } = run ?? {}; if (child) { run.cancelled = true; child.stdin.write('cancel\n'); setTimeout(() => child.exitCode ?? child.kill(), STOP); } json(res, status() ?? {}); return; }
      json(res, status() ?? { running: false });
    });
  },
});
