// Characters packaged for games as files (src/motion/game/package.js), the change feed an engine's file watcher reads:
// data/exports/packages/<project>/<character>/ holds character.json, model.bin, CREDITS.txt, prompts/ (the Kenney
// pictures and glyphs its controls overlay draws) and manifest.json, written last. A model trained on a clip set a game may not ship (src/corpus/licences.js) is refused.
// PUT /api/package/<project>/<character> with the Character's data (characterData) writes them; its model is the
// pipeline's model file at the Character's detail, cut again whenever that file is built anew. GET answers a file.
// Each page the dev server serves is told of every package written (aya:package, with its manifest).
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, watch, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { closing } from './closing.js';
import { readModel, SOURCE_FIELDS } from '../src/motion/model.js';
import { creditsOf, LICENCES, setOfName, shippable } from '../src/corpus/licences.js';

const EXPORTS = process.env.EXPORTS ?? fileURLToPath(new URL('../data/exports/', import.meta.url)), PACKAGES = join(EXPORTS, 'packages'), NAME = /^[\w-]+$/;
const body = (req) => new Promise((done) => { let s = ''; req.on('data', (d) => { s += d; }); req.on('end', () => done(s)); });
const game = () => import('../src/motion/game/package.js');

// a file replaced whole, so a watcher never reads half of one
const writeWhole = (file, bytes) => { writeFileSync(`${file}.part`, bytes); renameSync(`${file}.part`, file); };
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
const readLicence = (name) => readFileSync(fileURLToPath(new URL(`../src/corpus/licences/${name}`, import.meta.url)), 'utf8');

// the Kenney pictures and glyphs the controls overlay draws for the Character's pad of either layout (src/input/prompts,
// CC0), by their file in the package
async function promptsOf(data) {
  const { pictureOf, promptFiles } = await import('../src/input/device-pictures.js');
  const names = [...new Set(['xbox', 'playstation'].flatMap((layout) => promptFiles(pictureOf(data, 'gamepad', layout))))];
  return Object.fromEntries(names.map((n) => [`prompts/${n}.svg`, readFileSync(fileURLToPath(new URL(`../src/input/prompts/${n}.svg`, import.meta.url)))]));
}
const PROMPTS_CREDIT = "\nController pictures and button glyphs (prompts/): Kenney's Input Prompts, www.kenney.nl, CC0 1.0.\n";

// the clip sets a model file's atoms come from, sorted
export function setsOf(bytes) {
  const { header, arrays } = readModel(bytes), sources = header.sources;
  if (!sources) throw new Error('the model keeps no clip sources: build it again to package it');
  const from = arrays[sources.buffer], setOf = (c) => sources.sets?.[c] ?? setOfName(sources.clips[c]);
  return [...new Set(Array.from({ length: from.length / SOURCE_FIELDS }, (_, a) => setOf(from[SOURCE_FIELDS * a])))].sort();
}

export function packageWriter(send, root = PACKAGES) {
  // per package: the data it was written from and the model file it was cut from ({ file, mtime, detail })
  const written = new Map();
  async function write(project, id, data, sent = null) {
    const { FILES, modelFor, manifestOf } = await game(), { learns } = await import('../src/motion/model.js'), dir = join(root, project, id), key = `${project}/${id}`;
    // (a pipeline that learns nothing ships no model file: the game makes its control model from the Skeleton)
    const learned = learns(data.pipeline), source = join(EXPORTS, `model-${data.character.pipeline}.bin`);
    if (learned && !existsSync(source)) throw new Error(`no model built for pipeline ${data.character.pipeline}`);
    const from = learned ? { file: source, mtime: statSync(source).mtimeMs, detail: data.character.detail } : null, was = written.get(key);
    const modelFile = join(dir, FILES.model), json = Buffer.from(JSON.stringify(data));
    const fresh = learned && (JSON.stringify(was?.from) !== JSON.stringify(from) || !existsSync(modelFile));
    const model = !learned ? null : fresh ? modelFor(new Uint8Array(readFileSync(source)), data.character.detail) : readFileSync(modelFile), sets = model ? setsOf(model) : [];
    shippable(sets);
    const prompts = await promptsOf(data), credits = Buffer.from(creditsOf(sets, readLicence) + (Object.keys(prompts).length ? PROMPTS_CREDIT : ''));
    mkdirSync(join(dir, 'prompts'), { recursive: true });
    for (const [name, bytes] of Object.entries(prompts)) writeWhole(join(dir, name), bytes);
    if (fresh) writeWhole(modelFile, model);
    writeWhole(join(dir, FILES.data), json);
    writeWhole(join(dir, FILES.credits), credits);
    const about = { project, id, sets: Object.fromEntries(sets.map((s) => [s, LICENCES[s].licence])) };
    const before = readJson(join(dir, FILES.manifest)), manifest = manifestOf({ [FILES.data]: json, ...(model && { [FILES.model]: model }), [FILES.credits]: credits, ...prompts }, about, before);
    written.set(key, { data, from });
    if (manifest !== before) { writeWhole(join(dir, FILES.manifest), JSON.stringify(manifest, null, 1)); send({ project, id, manifest, sent }); }
    return manifest;
  }
  // packages whose model file was built anew, cut again
  const rebuilt = (pipeline) => Promise.all([...written].filter(([, w]) => w.from && w.data.character.pipeline === pipeline).map(([key, w]) => write(...key.split('/'), w.data, statSync(w.from.file).mtimeMs)));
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
