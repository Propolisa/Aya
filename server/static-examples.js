// The examples (projects/) for a static Aya, read through staticStore by local-backend.js: EXAMPLES_URL/index.json
// lists each one ({ name: { title, template, files } }) and each file is at EXAMPLES_URL/<name>/<path>. `vite build`
// writes them beside the app; the dev server answers them too, for ?backend=local.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { EXAMPLES } from './blocks.js';
import { EXAMPLES_URL } from '../src/store/local-backend.js';
import { MODELS_URL } from '../src/core/dev-server.js';
import { sourceExtOf } from '../src/store/store.js';

const filesOf = (dir) => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((d) => d.isFile())
  .map((d) => relative(dir, join(d.parentPath, d.name)).split(sep).join('/')).filter((f) => f.endsWith('.json') || sourceExtOf(f));
const settingsOf = (dir) => { try { return JSON.parse(readFileSync(join(dir, 'settings', 'project.json'), 'utf8')); } catch { return {}; } };

export function examplesIndex(examples = EXAMPLES) {
  return Object.fromEntries(readdirSync(examples, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
    const dir = join(examples, d.name), settings = settingsOf(dir);
    return [d.name, { title: settings.title ?? '', template: settings.template ?? false, files: filesOf(dir) }];
  }));
}

// the examples in a folder answered as a static Aya serves them, under EXAMPLES_URL
export const examplesHandler = (examples = EXAMPLES) => (req, res, next) => {
  const path = decodeURIComponent(req.url.split('?')[0]).replace(/^\//, ''), index = examplesIndex(examples);
  if (path === 'index.json') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(index)); return; }
  const [name, ...rest] = path.split('/');
  if (!index[name]?.files.includes(rest.join('/'))) { next(); return; }
  res.end(readFileSync(join(examples, name, ...rest)));
};

// the models the examples ship with (scripts/example-models.mjs), by pipeline: { id: file }
const shippedModels = (examples = EXAMPLES) => Object.fromEntries(readdirSync(examples, { withFileTypes: true }).filter((d) => d.isDirectory())
  .flatMap((d) => { const dir = join(examples, d.name, 'models'); return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.bin')).map((f) => [f.slice(0, -4), join(dir, f)]) : []; }));

export const staticExamples = () => ({
  name: 'aya-static-examples',
  configureServer(server) {
    server.middlewares.use(`/${EXAMPLES_URL}`, examplesHandler());
    server.middlewares.use(`/${MODELS_URL}`, (req, res, next) => { const file = shippedModels()[req.url.slice(1).replace(/\.bin(\?.*)?$/, '')]; if (file) res.end(readFileSync(file)); else next(); });
  },
  generateBundle() {
    const index = examplesIndex();
    this.emitFile({ type: 'asset', fileName: `${EXAMPLES_URL}/index.json`, source: JSON.stringify(index) });
    for (const [name, { files }] of Object.entries(index)) for (const f of files) this.emitFile({ type: 'asset', fileName: `${EXAMPLES_URL}/${name}/${f}`, source: readFileSync(join(EXAMPLES, name, f)) });
    for (const [id, file] of Object.entries(shippedModels())) this.emitFile({ type: 'asset', fileName: `${MODELS_URL}/${id}.bin`, source: readFileSync(file) });
  },
});
