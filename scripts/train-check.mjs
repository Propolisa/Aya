// Training in a browser equals training in Node: two small sets (dijon and generated, and a 100STYLE file for the
// skeleton) trained by src/training/pipeline/run.mjs into a scratch folder, then in a real browser on the test server
// over an Aya folder in the browser's storage (OPFS, the same handles as a folder the user picks) filled from the
// server's /data routes, with the owner's reviews of those clips. Each export and the model must hold the same values:
// the same structure, every number within the exports' own quantising tolerance (the browser's engine may round a last
// bit differently, and a quantised value then fall a step apart); the model against Node's build of the browser's own
// medium export, its `built`, a hash of its source's bytes, aside.
// node scripts/train-check.mjs [--sets dijon,generated]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { realBrowser, ayaUrl } from './browser.mjs';
import { unpack } from '../src/training/pack.js';
import { readModel } from '../src/motion/model.js';

const args = process.argv.slice(2), sets = (args.includes('--sets') ? args[args.indexOf('--sets') + 1] : 'dijon,generated').split(',');
const SCRATCH = join(tmpdir(), 'aya-train-check'), OUT = 'check', QUALITIES = ['low', 'medium', 'high'], TOLERANCE = 2.5e-4;
const files = [...QUALITIES.map((q) => `${OUT}-${q}.bin`), `model-${OUT}.bin`];
rmSync(SCRATCH, { recursive: true, force: true }); mkdirSync(join(SCRATCH, 'exports'), { recursive: true });

// the largest difference between two values of the same structure (relative above 1, absolute below), and where
// it is; Infinity where the structure differs
let where = '';
function apart(a, b, path = '') {
  const worst = (m, d, p) => { if (d > m) where = p; return Math.max(m, d); };
  if (typeof a === 'number' && typeof b === 'number') return a === b || (Number.isNaN(a) && Number.isNaN(b)) ? 0 : Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1);
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) { if (a.length !== b.length) { where = `${path} (length)`; return Infinity; } let m = 0; for (let i = 0; i < a.length; i++) m = worst(m, apart(a[i], b[i]), `${path}[${i}]`); return m; }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = Object.keys(a).filter((k) => k !== 'built'); if (keys.length !== Object.keys(b).filter((k) => k !== 'built').length) { where = `${path} (keys)`; return Infinity; }
    let m = 0; for (const k of keys) { const d = apart(a[k], b[k], `${path}.${k}`); if (d > m) { m = d; if (d === Infinity) return d; } } return m;
  }
  if (a === b) return 0;
  where = `${path}: ${JSON.stringify(a)?.slice(0, 60)} / ${JSON.stringify(b)?.slice(0, 60)}`; return Infinity;
}
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const valueOf = (file, bytes) => (file.startsWith('model-') ? readModel(new Uint8Array(bytes)) : unpack(ab(gunzipSync(bytes))));

let t = performance.now();
execFileSync(process.execPath, ['src/training/pipeline/run.mjs', '--out', OUT, '--sets', sets.join(',')], { env: { ...process.env, EXPORTS: join(SCRATCH, 'exports'), TRAINING_CACHE: join(SCRATCH, 'cache') }, stdio: ['ignore', 'ignore', 'inherit'] });
console.log(`node: ${Math.round(performance.now() - t)} ms`);

const { browser, page } = await realBrowser({ headless: true });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
let ok = true;
try {
  await page.goto(`${ayaUrl()}/?view=playground`);
  t = performance.now();
  const result = await page.evaluate(async ({ sets, OUT, files }) => {
    const opfs = await navigator.storage.getDirectory();
    await opfs.removeEntry('train-check', { recursive: true }).catch(() => {});
    const root = await opfs.getDirectoryHandle('train-check', { create: true });
    const put = async (path, bytes) => { const p = path.split('/'); let d = root; for (const n of p.slice(0, -1)) d = await d.getDirectoryHandle(n, { create: true }); const w = await (await d.getFileHandle(p.at(-1), { create: true })).createWritable(); await w.write(bytes); await w.close(); };
    const listing = async (set) => (await fetch(`/data/${set}/`)).json(), first = (await listing('100style')).find((f) => f.endsWith('.bvh'));
    await put(`data/mocap/100style/${first}`, await (await fetch(`/data/100style/${first}`)).arrayBuffer());
    for (const set of sets) for (const f of await listing(set)) await put(`data/mocap/${set}/${f}`, await (await fetch(`/data/${set}/${f}`)).arrayBuffer());
    // (the owner's reviews of these sets' clips, as Global keeps them: training leaves out or trims what they decide)
    for (const [key, r] of Object.entries(await (await fetch('/feedback')).json())) if (sets.includes(key.split('/')[0])) await put(`data/global/reviews/${key}.json`, JSON.stringify({ rating: r.rating, note: r.comment, at: r.at, decision: r.decision }));
    const worker = new Worker('/src/training/train.worker.js', { type: 'module' }), events = [];
    const done = await new Promise((resolve) => { worker.onmessage = ({ data }) => { events.push(data); if (data.kind === 'done') resolve(data); }; worker.onerror = (e) => resolve({ ok: false, error: e.message }); worker.postMessage({ root, input: { export: OUT, sets } }); });
    worker.terminate();
    const stages = events.filter((e) => e.kind === 'stage' && e.state === 'end').map((e) => `${e.stage} ${e.ms} ms`);
    if (!done.ok) return { done, stages };
    const read = async (name) => new Uint8Array(await (await (await (await (await root.getDirectoryHandle('data')).getDirectoryHandle('exports')).getFileHandle(name)).getFile()).arrayBuffer());
    const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
    return { done, stages, files: Object.fromEntries(await Promise.all(files.map(async (f) => [f, b64(await read(f))]))) };
  }, { sets, OUT, files });
  console.log(`browser: ${Math.round(performance.now() - t)} ms (${result.stages.join(', ')})`);
  if (!result.done.ok) { console.log(`FAIL the browser run: ${result.done.error}`); ok = false; }
  else for (const f of files) {
    const browserFile = join(SCRATCH, `browser-${f}`), model = f.startsWith('model-');
    writeFileSync(browserFile, Buffer.from(result.files[f], 'base64'));
    // (a model from Node's builder over the browser's medium export: a last bit apart in the export can turn a latent axis)
    if (model) execFileSync(process.execPath, ['src/motion/build.mjs', '--source', join(SCRATCH, `browser-${OUT}-medium.bin`), '--out', join(SCRATCH, 'node-model.bin')], { env: { ...process.env, EXPORTS: join(SCRATCH, 'exports') }, stdio: 'ignore' });
    const d = apart(valueOf(f, readFileSync(model ? join(SCRATCH, 'node-model.bin') : join(SCRATCH, 'exports', f))), valueOf(f, readFileSync(browserFile))), same = d <= TOLERANCE;
    ok &&= same; console.log(`${same ? 'ok  ' : 'FAIL'} ${f}: ${d === Infinity ? 'its structure differs from Node\'s' : `within ${d.toExponential(1)} of Node's`} (${where})`);
  }
  if (errors.length) console.log(`page errors: ${errors.slice(0, 5).join(' | ')}`);
} finally { await browser.close(); }
process.exitCode = ok ? 0 : 1;
