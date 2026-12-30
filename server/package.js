// Characters packaged for games as files (src/motion/game/package.js), the change feed an engine's file watcher reads:
// data/exports/packages/<project>/<character>/ holds character.json, model.bin, CREDITS.txt, prompts/ (the Kenney
// pictures and glyphs its controls overlay draws), face/ (GNM's head, where its face cage plays) and manifest.json, written last. A model trained on a clip set a game may not ship (src/corpus/licences.js) is refused.
// PUT /api/package/<project>/<character> with the Character's data (characterData) writes them; its model is the
// pipeline's model file at the Character's detail, cut again whenever that file is built anew. GET answers a file.
// Each page the dev server serves is told of every package written (aya:package, with its manifest).
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, watch, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { closing } from './closing.js';
import { folderArea, projectRoot } from './blocks.js';
import { fitInNode } from './wearing.js';

const EXPORTS = process.env.EXPORTS ?? fileURLToPath(new URL('../data/exports/', import.meta.url)), PACKAGES = join(EXPORTS, 'packages'), NAME = /^[\w-]+$/;
const body = (req) => new Promise((done) => { let s = ''; req.on('data', (d) => { s += d; }); req.on('end', () => done(s)); });
const game = () => import('../src/motion/game/package.js'), exporting = () => import('../src/export/package.js'), wearing = () => import('../src/export/worn.js');
const NO_AREA = { read: () => null, write: () => {} };

// a file replaced whole, so a watcher never reads half of one
const writeWhole = (file, bytes) => { writeFileSync(`${file}.part`, bytes); renameSync(`${file}.part`, file); };
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
const readLicence = (name) => readFileSync(fileURLToPath(new URL(`../src/corpus/licences/${name}`, import.meta.url)), 'utf8');
// a prop's model file as the app serves it (public/), or null
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const readProp = (asset) => { const file = join(PUBLIC, asset); return file.startsWith(PUBLIC) && existsSync(file) ? new Uint8Array(readFileSync(file)) : null; };
const readPrompt = (name) => readFileSync(fileURLToPath(new URL(`../src/input/prompts/${name}.svg`, import.meta.url)), 'utf8');

// its model's marks (warp.js): those this writer made for it, else the file it holds where they are still the model's and
// the code's, else made anew
async function marksFor(dir, model, fresh, was) {
  const { FILES } = await game(), { marksFile } = await exporting(), file = join(dir, FILES.marks);
  if (!fresh && was?.marks?.[FILES.marks]) return was.marks;
  if (!fresh && existsSync(file)) {
    const [{ loadModel }, { useMarks }] = await Promise.all([import('../src/motion/model.js'), import('../src/motion/methods/warp.js')]), bytes = new Uint8Array(readFileSync(file));
    if (!useMarks(loadModel(model), bytes)) return { [FILES.marks]: bytes };
  }
  return marksFile(model);
}

export function packageWriter(send, root = PACKAGES) {
  // per package: the data it was written from and the model file it was cut from ({ file, mtime, detail })
  const written = new Map();
  async function write(project, id, data, sent = null) {
    const { FILES, modeFile, modelFor } = await game(), { packageOf } = await exporting(), { learns } = await import('../src/motion/model.js'), dir = join(root, project, id), key = `${project}/${id}`;
    // (a pipeline that learns nothing ships no model file: the game makes its control model from the Skeleton)
    const learned = (d) => learns(d.pipeline), was = written.get(key), source = (d) => { const file = join(EXPORTS, `model-${d.character.pipeline}.bin`); if (!existsSync(file)) throw new Error(`no model built for pipeline ${d.character.pipeline}`); return { file, mtime: statSync(file).mtimeMs, detail: d.character.detail }; };
    // (its own, then those of the Characters it goes on as; each cut again only where its file is another)
    const all = [[FILES.model, data], ...Object.values(data.modes ?? {}).map((m) => [modeFile(m.id), m])].filter(([, d]) => learned(d)).map(([name, d]) => ({ name, from: source(d) }));
    for (const m of all) { m.fresh = JSON.stringify(was?.from?.[m.name]) !== JSON.stringify(m.from) || !existsSync(join(dir, m.name)); m.bytes = new Uint8Array(m.fresh ? modelFor(new Uint8Array(readFileSync(m.from.file)), m.from.detail) : readFileSync(join(dir, m.name))); }
    const from = Object.fromEntries(all.map((m) => [m.name, m.from])), kept = new Set(all.filter((m) => !m.fresh).map((m) => m.name)), own = all.find((m) => m.name === FILES.model), model = own?.bytes ?? null, modes = Object.fromEntries(all.filter((m) => m !== own).map((m) => [m.name, m.bytes]));
    // (its Wearables as the app fitted them, kept in the project's derived area, else fitted here and kept there)
    const home = projectRoot(project), worn = await (await wearing()).wornFiles(data, home && existsSync(home) ? folderArea(join(home, '.derived')) : NO_AREA, fitInNode);
    const { propFiles, faceFiles } = await exporting(), { builtFiles } = await import('../src/export/built-model.js'), props = { ...await propFiles(data, readProp), ...await faceFiles(data, readProp), ...await builtFiles(data, readProp) }, marks = model ? await marksFor(dir, model, own.fresh, was) : {};
    const before = readJson(join(dir, FILES.manifest)), { files, manifest } = packageOf(project, data, model, { licence: readLicence, prompt: readPrompt }, before, { ...worn, ...marks, ...props, ...modes });
    for (const sub of ['prompts', 'worn', 'props', 'modes', 'face']) mkdirSync(join(dir, sub), { recursive: true });
    for (const [name, bytes] of Object.entries(files)) if (!kept.has(name) && (name !== FILES.marks || marks !== was?.marks)) writeWhole(join(dir, name), bytes);
    written.set(key, { data, from, marks });
    if (manifest !== before) { writeWhole(join(dir, FILES.manifest), JSON.stringify(manifest, null, 1)); send({ project, id, manifest, sent }); }
    return manifest;
  }
  // packages whose model file was built anew, cut again
  const rebuilt = (pipeline) => Promise.all([...written].map(([key, w]) => [key, w, Object.values(w.from).find((f) => f.file === join(EXPORTS, `model-${pipeline}.bin`))]).filter(([, , f]) => f).map(([key, w, f]) => write(...key.split('/'), w.data, statSync(f.file).mtimeMs)));
  return { write, rebuilt, dir: (project, id) => join(root, project, id) };
}

export const packageServer = () => ({
  name: 'aya-package',
  configureServer(server) {
    const writer = packageWriter((event) => server.ws.send('aya:package', event));
    // (a model file is written in pieces: it is cut once it has been still for SETTLE ms)
    const SETTLE = 150, settling = new Map();
    if (existsSync(EXPORTS)) closing(server, watch(EXPORTS, (_, name) => {
      const m = /^model-([\w-]+)\.bin$/.exec(name ?? ''); if (!m) return;
      clearTimeout(settling.get(m[1])); settling.set(m[1], setTimeout(() => writer.rebuilt(m[1]).catch((e) => console.warn(`aya package: ${e.message}`)), SETTLE));
    }));
    server.middlewares.use('/api/package', async (req, res) => {
      const [project, id, file] = req.url.split('?')[0].split('/').filter(Boolean);
      if (![project, id].every((n) => NAME.test(n ?? ''))) { res.writeHead(400); res.end('/api/package/<project>/<character>[/<file>]'); return; }
      if (req.method === 'PUT') {
        try { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(await writer.write(project, id, JSON.parse(await body(req)), Number(req.headers['x-aya-sent']) || null))); }
        catch (e) { res.writeHead(500); res.end(e.message); }
        return;
      }
      const { FILES } = await game(), path = Object.values(FILES).includes(file) && join(writer.dir(project, id), file);
      if (!path || !existsSync(path)) { res.writeHead(404); res.end(`no ${file} in package ${project}/${id}`); return; }
      res.setHeader('content-type', file.endsWith('.json') ? 'application/json' : file.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'application/octet-stream'); res.setHeader('cache-control', 'no-store');
      res.end(readFileSync(path));
    });
  },
});
