// Aya as GitHub Pages serves it: `vite build` under /Aya/, static files only (no /api), in a real browser. Checks a new
// project saves to this browser and reads back, the page is cross-origin isolated by its service worker, an example opens with what it needs, exports for Godot as a .zip and saves as a project of your own.
// node scripts/pages-check.mjs [--no-build]. Exit 1 on a failed step; requests that failed are listed.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { importApi } from '../server/import.js';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { realBrowser } from './browser.mjs';

const SITE = join(tmpdir(), 'aya-pages'), APP = join(SITE, 'Aya');
if (!process.argv.includes('--no-build')) execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', APP, '--emptyOutDir', '--logLevel', 'error'], { stdio: 'inherit' });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png' };
const http = createServer((req, res) => {
  let file = normalize(join(SITE, decodeURIComponent(req.url.split('?')[0])));
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!file.startsWith(SITE) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((done) => http.listen(0, done));
const base = `http://localhost:${http.address().port}/Aya/`;

const { browser, page } = await realBrowser({ headless: true });
const failed = new Set(), errors = [];
page.on('response', (r) => { if (r.status() >= 400) failed.add(`${r.status()} ${new URL(r.url()).pathname}`); });
page.on('pageerror', (e) => errors.push(e.message));
const run = (name, input = {}) => page.evaluate(([n, i]) => globalThis.aya.run(n, i), [name, input]);
const opened = async (query = '') => { await page.goto(`${base}${query}`); await page.waitForFunction(() => globalThis.aya?.run, null, { timeout: 60000 }); await page.waitForTimeout(3000); };
// a file in this browser's storage (OPFS), null when missing
const stored = (path) => page.evaluate(async (parts) => {
  try { let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('aya'); for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p); return await (await (await dir.getFileHandle(parts.at(-1))).getFile()).text(); } catch { return null; }
}, path.split('/'));
const projectNames = () => page.evaluate(async () => { const out = []; try { for await (const [n] of (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('aya')).getDirectoryHandle('data')).getDirectoryHandle('projects')).entries()) out.push(n); } catch {} return out; });
let ok = true;
const check = (label, pass) => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${label}`); ok &&= !!pass; };

try {
  // (a first visit: isolation-sw.js takes the page and it loads again before the app does)
  const documents = [], bundles = [];
  page.on('request', (r) => { if (r.resourceType() === 'document') documents.push(Date.now()); });
  // (the first load's requests for the app are aborted as it stops: the app is downloaded once)
  page.on('requestfinished', (r) => { if (/\/assets\/main-[\w-]+\.js$/.test(r.url())) bundles.push(r.url()); });
  await opened();
  check(`the first visit is isolated after one extra load of ${documents.length > 1 ? documents[1] - documents[0] : '?'} ms`, documents.length === 2 && await page.evaluate(() => crossOriginIsolated));
  check('and downloads the app once', bundles.length === 1);
  await run('wm.project_set', { values: { title: 'Pages Check' } });
  await run('wm.save_mainfile');
  await page.waitForTimeout(1000);
  check('a new project saves to this browser', JSON.parse(await stored('data/project/settings/project.json') ?? '{}').title === 'Pages Check');
  await opened();
  check('and reads back after a reload', await page.evaluate(() => document.title.includes('Pages Check') || document.body.innerText.includes('Pages Check')));

  await opened('?project=example:action-pack');
  check('an example opens', !errors.length);
  await run('screen.workspace_set', { workspace: 'play' });
  await page.mouse.click(640, 360);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2000);
  const at = () => page.evaluate(() => JSON.stringify(globalThis.aya.cast?.() ?? []));
  const before = await at();
  await page.keyboard.down('w'); await page.waitForTimeout(2000); await page.keyboard.up('w');
  await page.screenshot({ path: join(SITE, 'action-pack.png') });
  check('a player joins and walks', before !== '[]' && before !== await at());
  await run('wm.save_example_as', { name: 'mine' });
  await page.waitForTimeout(3000);
  check('and saves as a project of your own', (await projectNames()).includes('mine') && !!await stored('data/projects/mine/settings/project.json'));
  errors.length = 0;
  await opened('?project=example:archer');
  await run('screen.workspace_set', { workspace: 'play' });
  await page.mouse.click(640, 360);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: join(SITE, 'archer.png') });
  check('the Archer opens and plays with its Script', !errors.length && await at() !== '[]');
  // (File > Export with no server: the runtime generated as C# in a worker, the engine's code from the build)
  const [exported] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), run('export.engine', { engine: 'godot', to: 'zip' })]);
  const godot = join(SITE, 'archer-godot.zip'); await exported.saveAs(godot);
  const { unzipSync } = await import('fflate'), inZip = Object.keys(unzipSync(new Uint8Array(readFileSync(godot))));
  check(`the Archer exports for Godot as a .zip (${inZip.length} files)`, ['addons/aya/AyaCharacter3D.cs', 'addons/aya/Runtime/support/R.cs', 'aya/archer/model.bin', 'Directory.Build.props'].every((f) => inZip.includes(f)) && inZip.some((f) => f.startsWith('addons/aya/Runtime/gen/M_')));
  // (training's workers load in the static build: with no clip sets in the Aya folder the pipeline itself says so)
  const trained = await page.evaluate(() => globalThis.aya.run('training.run', { export: 'pages-check', sets: ['dijon'] }).then(() => 'trained', (e) => e.message));
  check(`training starts in this browser (${trained})`, /no clips of/.test(trained));
  const found = await page.evaluate(() => globalThis.aya.run('docs.search', { query: 'aya folder' }).then((hits) => hits[0]?.path));
  await page.goto(`${base}docs.html#docs/manual/examples.md`); await page.waitForSelector('#doc-body .doc-term', { timeout: 30000 });
  check(`the Manual opens with its terms linked, and the assistant's search finds pages (${found})`, /storage\.md|aya-folder\.md/.test(found) && await page.locator('#doc-body img').first().evaluate((img) => img.complete && img.naturalWidth > 0));
  // (this browser's work moved into an Aya run from a checkout: exported, imported by the dev server's code into a
  // scratch data folder, then cleared here only with the import's receipt)
  await opened();
  check(`this window says where it keeps work (${await page.locator('[data-kept-by]').getAttribute('aria-label')})`, await page.locator('[data-kept-by]').getAttribute('aria-label') === 'Kept by This Browser');
  await page.evaluate(() => { delete globalThis.showSaveFilePicker; });
  const [download] = await Promise.all([page.waitForEvent('download'), run('storage.export_aya_folder')]);
  const zip = join(SITE, 'aya-folder.zip'), checkout = join(SITE, 'checkout'); await download.saveAs(zip);
  rmSync(checkout, { recursive: true, force: true }); mkdirSync(join(checkout, 'data'), { recursive: true });
  const importer = createServer(importApi({ data: join(checkout, 'data') })); await new Promise((done) => importer.listen(0, done));
  const ask = async (path, body, type) => (await fetch(`http://localhost:${importer.address().port}${path}`, { method: 'POST', headers: { 'content-type': type }, body })).json();
  const staged = await ask('/', readFileSync(zip), 'application/zip'), imported = staged.items && await ask(`/${staged.id}/apply`, '{}', 'application/json');
  importer.close();
  check(`and exports it, every file arriving whole (${staged.error ?? `${staged.items.length} items`})`, !!imported?.done && existsSync(join(checkout, 'data/projects/browser-project/settings/project.json')));
  const refused = await run('storage.clear_browser_data', { receipt: '0000000000' }).then(() => 'cleared', (e) => e.message);
  check('a wrong receipt clears nothing', /not the receipt/.test(refused) && !!await stored('data/project/settings/project.json'));
  await Promise.all([page.waitForEvent('load'), run('storage.clear_browser_data', { receipt: staged.receipt }).catch(() => {})]);
  await page.waitForFunction(() => globalThis.aya?.run, null, { timeout: 60000 });
  check('the import\'s receipt clears this browser\'s copy', !await stored('data/projects/mine/settings/project.json'));
  console.log(`requests that failed: ${[...failed].join(', ') || 'none'}`);
  if (errors.length) console.log(`page errors: ${errors.slice(0, 5).join(' | ')}`);
  console.log(`pictures: ${join(SITE, 'action-pack.png')}, ${join(SITE, 'archer.png')}`);
} finally { await browser.close(); http.close(); }
process.exitCode = ok ? 0 : 1;
