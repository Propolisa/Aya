// The Backend contract (backend.js) on both backends, by the same steps: the dev server's (server/project.js on scratch
// folders) and this browser's (local-backend.js on an in-memory OPFS, the examples served as a static Aya serves them).
// node src/store/backend.test.mjs
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { areaApi, projectApi, projectsApi } from '../../server/project.js';
import { examplesHandler } from '../../server/static-examples.js';
import { devServerBackend } from './dev-server-backend.js';
import { holds } from './backend.js';
import { EXAMPLES_URL, localBackend } from './local-backend.js';
import { MemoryDirectory } from './memory-fs.mjs';
import { projectOf } from './store.js';

// ---- an example (a template, with a Script and its source) and the dev server's folders, all scratch
const scratch = mkdtempSync(join(tmpdir(), 'aya-backend-')), at = (...p) => join(scratch, ...p);
const put = (file, text) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, text); };
put(at('examples', 'ex', 'settings', 'project.json'), JSON.stringify({ id: 'project', name: 'project', title: 'Ex', template: true, uid: 'ex-uid' }));
put(at('examples', 'ex', 'actions', 'run.json'), JSON.stringify({ clips: ['run'] }));
put(at('examples', 'ex', 'scripts', 'hello.json'), JSON.stringify({ contract: 'module' }));
put(at('examples', 'ex', 'scripts', 'hello.js'), 'export const hello = 1;\n');
const rootOf = (name) => (!name ? at('working') : name === 'global' ? at('global') : name.startsWith('example:') ? at('examples', name.slice(8)) : at('users', name));
const routes = {
  '/api/projects': projectsApi({ working: at('working'), users: at('users'), examples: at('examples'), rootOf }),
  '/api/project': projectApi(() => {}, rootOf), '/api/revisions': areaApi('revisions', rootOf), [`/${EXAMPLES_URL}`]: examplesHandler(at('examples')),
};
const http = createServer((req, res) => {
  const route = Object.keys(routes).find((r) => req.url === r || req.url.startsWith(`${r}/`) || req.url.startsWith(`${r}?`));
  if (!route) { res.writeHead(404); res.end(); return; }
  req.url = req.url.slice(route.length) || '/';
  routes[route](req, res, () => { res.writeHead(404); res.end(); });
});
await new Promise((done) => http.listen(0, done));
const base = `http://localhost:${http.address().port}`;

// ---- the contract
async function contract(label, backend) {
  const listed = async () => (await backend.list(null)).projects;
  const scan = async (name) => projectOf(await (await backend.store(name)).scan());
  let projects = await listed();
  assert.ok(projects.some((p) => p.name === 'project' && !p.example), `${label}: the working project is listed`);
  assert.deepEqual(projects.filter((p) => p.example).map(({ name, title, template }) => ({ name, title, template })), [{ name: 'ex', title: 'Ex', template: true }], `${label}: the examples are listed, templates marked`);

  assert.ok(await holds(backend, null) && await holds(backend, 'example:ex'), `${label}: it holds the working project and the examples`);
  assert.ok(!await holds(backend, 'missing'), `${label}: not a project it was never given`);
  assert.equal(await backend.create('missing'), 'missing', `${label}: and asking makes none`);
  const fresh = await backend.create('untitled');
  assert.equal(fresh, 'untitled', `${label}: a new project takes the name asked`);
  assert.ok(!(await listed()).some((p) => p.name === fresh), `${label}: and is listed only once saved`);
  const store = await backend.store(fresh);
  await store.write('actions/run', { clips: ['mine'] });
  await store.revisions.write('logs/actions/run.json', new TextEncoder().encode('{"revisions":[]}'));
  assert.ok((await listed()).some((p) => p.name === fresh), `${label}: a saved project is listed`);
  assert.ok(await holds(backend, fresh), `${label}: and held`);
  assert.equal(await backend.create('untitled'), 'untitled-2', `${label}: a name taken gets -2`);

  const extended = await backend.copy({ from: 'ex', name: 'ex', example: true });
  const linked = await scan(extended);
  assert.deepEqual(linked.actions.run, { id: 'run', link: { library: 'project:example:ex', id: 'run' }, override: {} }, `${label}: a project made from an example links its datablocks`);
  assert.equal(linked.settings.project.title, 'Ex', `${label}: and keeps its settings`);
  assert.ok(!linked.settings.project.template && linked.settings.project.uid !== 'ex-uid', `${label}: as its own: no template, a uid of its own`);

  const cloned = await backend.copy({ from: 'ex', name: 'ex', example: true, clone: true });
  assert.equal(cloned, 'ex-2', `${label}: names stay free`);
  const whole = await scan(cloned);
  assert.deepEqual(whole.actions.run, { clips: ['run'] }, `${label}: a clone copies the datablocks`);
  assert.equal(whole.scripts.hello.sources.js, 'export const hello = 1;\n', `${label}: with their sources`);

  const copy = await backend.copy({ from: fresh, name: 'mine' });
  assert.deepEqual((await scan(copy)).actions.run, { clips: ['mine'] }, `${label}: a copy of a project of yours copies it`);
  assert.ok(await (await backend.store(copy)).revisions.read('logs/actions/run.json'), `${label}: with its revisions`);

  await assert.rejects((await backend.store('example:ex')).write('actions/new', {}), `${label}: an example is read only`);
  assert.deepEqual((await scan('example:ex')).actions.run, { clips: ['run'] }, `${label}: and read as it is`);
  await (await backend.store('global')).write('reviews/r', { ok: true });
  assert.deepEqual((await scan('global')).reviews.r, { ok: true }, `${label}: Global is a store of its own`);
}

try {
  await contract('dev server', devServerBackend({ base }));
  await contract('this browser', localBackend({ root: Promise.resolve(new MemoryDirectory('opfs')), base }));
  console.log('backend: the dev server and this browser keep projects alike');
} finally { http.close(); }
