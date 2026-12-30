// The project over HTTP for the app (the one an x-aya-project header names, else the working one): GET /api/project reads it all
// (?lazy=<{ collection: [path] } JSON>: those fields left out, blocks.js), GET /api/project/<collection>?times when each was last written, GET /api/project/<collection>/<id> one whole, PUT and DELETE write
// one datablock and tell every open window but the one that wrote it (x-aya-window), as the event aya:block. The project
// named global is Global (src/core/global.js), shared by every project. Reviews kept on the corpus server before are moved
// in once, when the server starts; reviews a project kept itself move into Global once, when it is first read.
import { cpSync, existsSync, readdirSync, readFileSync, watch, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve, sep } from 'node:path';
import { sourceExtOf } from '../src/store/store.js';
import { copiedProject, freeName as free, ownSettings } from '../src/store/copies.js';
import { EXAMPLE, EXAMPLES, NAME as PROJECT_NAME, PROJECT, USER_PROJECTS, fileOf, folderArea, projectRoot, readBlock, readProject, removeBlock, writeBlock, timesOf } from './blocks.js';
import { migrateReviews } from './migrate-reviews.js';
import { migrateToGlobal } from './migrate-global.js';
import { closing } from './closing.js';

const bytes = (req) => new Promise((done) => { const chunks = []; req.on('data', (d) => chunks.push(d)); req.on('end', () => done(Buffer.concat(chunks))); });
const body = async (req) => (await bytes(req)).toString();

// (a failed move leaves the project as it was, its reviews still its own)
const toGlobal = (root, name, global) => {
  try { const moved = migrateToGlobal({ project: root, name: name ?? 'project', global }); if (moved) console.log(`aya: ${moved.summary}`); } catch (e) { console.error(`aya: ${e.message}`); }
};
// a folder of sources made ready for an editor outside Aya: a jsconfig.json that types what a script sees (src/scripts/aya.d.ts)
const TYPES = fileURLToPath(new URL('../src/scripts/aya.d.ts', import.meta.url));
function editorConfig(root, collection) {
  const file = join(root, 'jsconfig.json');
  if (!existsSync(file)) writeFileSync(file, `${JSON.stringify({ compilerOptions: { checkJs: true, module: 'es2022', target: 'es2022' }, include: [`${collection}/**/*.js`, TYPES.split(sep).join('/')] }, null, 2)}\n`);
}
// the /api/project handler, its projects' folders by name (projectRoot) and send(event) telling the windows
export const projectApi = (send, rootOf = projectRoot) => {
  const read = new Set();
  return async (req, res) => {
    const project = req.headers['x-aya-project'] || null, root = rootOf(project);
    if (!root) { res.writeHead(400); res.end('a project name is letters, digits, _ and -'); return; }
    // (an example read as a library is read only: it changes in git)
    if (project?.startsWith(EXAMPLE) && req.method !== 'GET') { res.writeHead(403); res.end('an example is read only'); return; }
    const [collection, ...rest] = req.url.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
    if (!collection && project !== 'global' && !read.has(root)) { read.add(root); toGlobal(root, project, rootOf('global')); }
    const json = (value) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(value)); };
    if (!collection) { json(readProject(root, JSON.parse(new URLSearchParams(req.url.split('?')[1]).get('lazy') ?? '{}'))); return; }
    if (!rest.length && req.method === 'GET' && new URLSearchParams(req.url.split('?')[1]).has('times')) { json(timesOf(collection, root)); return; }
    const id = rest.join('/'), file = fileOf(root, collection, id);
    if (!file) { res.writeHead(400); res.end('a collection is letters, digits, _ and -; an id the same, with dots and slashes between'); return; }
    if (req.method === 'GET') { const whole = readBlock(root, collection, id); if (whole) json(whole); else { res.writeHead(404); res.end(); } return; }
    const block = req.method === 'PUT' ? JSON.parse(await body(req)) : null;
    // (one read without its lazy fields, written, would lose them)
    if (block?.$lazy) { res.writeHead(409); res.end(`${collection}/${id} was read without ${block.$lazy.join(', ')}: read it whole before writing it`); return; }
    if (block) { writeBlock(root, collection, id, block); if (block.sources) editorConfig(root, collection); }
    else if (req.method === 'DELETE') removeBlock(root, collection, id);
    if (block || req.method === 'DELETE') send({ project, collection, id, block, from: req.headers['x-aya-window'] ?? null });
    res.writeHead(204); res.end();
  };
};

// A project's areas (src/store/store.js) beside its files: GET /api/<area> lists its files with their sizes, GET, PUT and
// DELETE /api/<area>/<name> read, write and remove one. recovery: .recovery (src/store/recovery.js); revisions:
// .revisions (src/store/revisions.js), each datablock's log, the suggestions made to it and the blobs they name; derived:
// .derived, what is made from the project, each file named by the hash of what it is made from.
const AREAS = { recovery: /^(snapshots|blobs)\/[\w.-]+$|^state\.json$/, revisions: /^(logs|suggestions)(\/[\w-][\w.-]*)+\.json$|^blobs\/[\w.-]+$/, derived: /^[\w-]+\/[\w-]+\.bin$/ };
export const areaApi = (kind, rootOf = projectRoot) => async (req, res) => {
  const root = rootOf(req.headers['x-aya-project'] || null), name = decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '');
  if (!root || (name && !AREAS[kind].test(name))) { res.writeHead(400); res.end(`no such ${kind} file`); return; }
  if (req.headers['x-aya-project']?.startsWith(EXAMPLE) && req.method !== 'GET') { res.writeHead(403); res.end('an example is read only'); return; }
  const area = folderArea(join(root, `.${kind}`));
  if (!name) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(area.list())); return; }
  if (req.method === 'PUT') { area.write(name, await bytes(req)); res.writeHead(204); res.end(); return; }
  if (req.method === 'DELETE') { area.remove(name); res.writeHead(204); res.end(); return; }
  // (a file not there answers empty: a datablock with no history yet is a normal case, not a failed request)
  const found = area.read(name);
  if (!found) { res.writeHead(204); res.end(); return; }
  res.end(found);
};
export const recoveryApi = (rootOf) => areaApi('recovery', rootOf);

// Your projects as Aya lists, makes and copies them: GET /api/projects lists them ({ name, title, path, example, template }, the
// working one named project) with the one this window has open; POST /api/projects/new { name } names a new one (its
// folder made when it is first saved),
// /copy { from, name, example, clone } a copy of one (of an example: linked to it, unless a clone); each answers { name, path }. A name taken
// gets -2, -3...
const listed = (dir, example) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && PROJECT_NAME.test(d.name) && saved(join(dir, d.name)))
  .map((d) => ({ name: d.name, title: titleOf(join(dir, d.name)), path: join(dir, d.name), example, template: example && (settingsOf(join(dir, d.name)).template ?? false) })) : []);
// (a project's settings, its title among them)
const settingsOf = (dir) => { try { return JSON.parse(readFileSync(join(dir, 'settings', 'project.json'), 'utf8')); } catch { return {}; } };
const titleOf = (dir) => settingsOf(dir).title ?? '';
// (a copy is a project of its own: src/store/copies.js ownSettings)
const untemplated = (dir) => writeBlock(dir, 'settings', 'project', ownSettings(settingsOf(dir)));
// (a project is listed once it has been saved: a folder holding only its recovery snapshots or revisions is not one yet)
const saved = (dir) => readdirSync(dir).some((f) => !f.startsWith('.'));
const reply = (res, status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
// (folders: the working project, yours and the examples, data/project, data/projects and projects/ by default; a request
// that fails answers its error and the dev server stays up)
export function projectsApi({ working = PROJECT, users = USER_PROJECTS, examples = EXAMPLES, rootOf = projectRoot } = {}) {
  const made = (name) => ({ name, path: join(users, name) });
  return (req, res) => answer(req, res).catch((e) => reply(res, 500, { error: e.message }));
  async function answer(req, res) {
    const action = req.url.split('?')[0].replace(/^\//, '');
    if (req.method === 'GET' && !action) {
      const current = req.headers['x-aya-project'] || null;
      return reply(res, 200, { current: { name: current ?? 'project', path: rootOf(current) }, projects: [{ name: 'project', title: titleOf(working), path: working, example: false }, ...listed(users, false), ...listed(examples, true)] });
    }
    const { from = null, name = 'untitled', example = false, clone = false } = req.method === 'POST' ? JSON.parse((await body(req)) || '{}') : {};
    if (!PROJECT_NAME.test(name) || (from && from !== 'project' && !PROJECT_NAME.test(from))) return reply(res, 400, { error: 'a project name is letters, digits, _ and -' });
    const source = from === 'project' ? working : example ? join(examples, from) : rootOf(from), target = free(name, (n) => existsSync(join(users, n))), into = join(users, target);
    if (action === 'new') return reply(res, 200, made(target));
    if (action === 'copy' && existsSync(source) && example && !clone) {
      // (a project made from an example extends it: its datablocks linked to the example's)
      for (const [collection, blocks] of Object.entries(copiedProject(readProject(source), { example: from }))) for (const [id, block] of Object.entries(blocks)) writeBlock(into, collection, id, block);
      return reply(res, 200, made(target));
    }
    if (action === 'copy' && existsSync(source)) { cpSync(source, into, { recursive: true, filter: (f) => !f.includes(`${sep}.recovery`) }); untemplated(into); return reply(res, 200, made(target)); }
    reply(res, 400, { error: `cannot ${action || req.method} ${from ?? ''}` });
  }
}

// A Script's source edited outside Aya (VS Code), told to the windows as its datablock changed: each project folder
// watched for source files (<collection>/<id>.js), the datablock read again a moment after the last change
export function watchSources(send) {
  const timers = new Map(), roots = [[PROJECT, false], [USER_PROJECTS, true], [EXAMPLES, true]], watchers = [];
  for (const [dir, named] of roots) {
    if (!existsSync(dir)) continue;
    watchers.push(watch(dir, { recursive: true }, (_, file) => {
      if (!file || !sourceExtOf(file) || file.split(sep).some((p) => p.startsWith('.'))) return;
      const parts = file.split(sep), project = named ? parts.shift() : null, root = projectRoot(project);
      if (!root || resolve(root) !== resolve(named ? join(dir, project) : dir) || parts.length < 2) return;
      const collection = parts.shift(), id = parts.join('/').replace(/\.[^.]+$/, ''), key = `${project}/${collection}/${id}`;
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(() => { timers.delete(key); try { send({ project, collection, id, block: readBlock(root, collection, id), from: null }); } catch {} }, 80));
    }));
  }
  return () => { watchers.forEach((w) => w.close()); timers.forEach(clearTimeout); };
}

export const projectServer = () => ({
  name: 'aya-project',
  configureServer(server) {
    const migrated = migrateReviews();
    if (migrated) console.log(`aya: ${migrated.summary}`);
    server.middlewares.use('/api/projects', projectsApi());
    server.middlewares.use('/api/project', projectApi((event) => server.ws.send('aya:block', event)));
    closing(server, watchSources((event) => server.ws.send('aya:block', event)));
    server.middlewares.use('/api/recovery', recoveryApi());
    server.middlewares.use('/api/revisions', areaApi('revisions'));
    server.middlewares.use('/api/derived', areaApi('derived'));
  },
});
