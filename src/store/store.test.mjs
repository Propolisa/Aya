// node src/store/store.test.mjs: the store contract on each backend, two-way sync, conflicts never overwritten and a
// whole project's round trip. OPFS and folders on disk run on an in-memory directory handle (Node has neither).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashOf, projectOf } from './store.js';
import { devServerStore } from './dev-server-store.js';
import { localStore } from './local-store.js';
import { createSync } from './sync.js';
import { MemoryDirectory, writeOutside } from './memory-fs.mjs';
import { projectApi } from '../../server/project.js';
import { readProject, writeBlock } from '../../server/blocks.js';
import { z } from 'zod';
import { createDoc, defineType } from '../core/doc.js';
import { call } from '../core/commands.js';
import { defineLibrary } from '../core/library.js';
import '../core/builtins.js';

// the dev server's API on a scratch folder, its events on a channel as Vite's gives them to each window
const scratch = mkdtempSync(join(tmpdir(), 'aya-store-')), rootOf = (name) => join(scratch, name ?? 'working');
const hot = new EventEmitter(), send = (event) => hot.emit('aya:block', event);
const api = projectApi(send, rootOf), http = createServer((req, res) => { req.url = req.url.replace(/^\/api\/project/, ''); api(req, res); });
await new Promise((done) => http.listen(0, done));
const base = `http://localhost:${http.address().port}`, server = (project, window) => devServerStore({ project, window, hot, base });

// ---- the contract, on each backend
async function contract(name, store, outside) {
  assert.equal((await store.scan()).size, 0, `${name}: a new store is empty`);
  await store.write('actions/mantle', { clips: ['a'] });
  await store.write('reviews/100style/Aeroplane_FW.bvh', { rating: 1 });
  let scan = await store.scan();
  assert.deepEqual([...scan.keys()].sort(), ['actions/mantle', 'reviews/100style/Aeroplane_FW.bvh'], `${name}: ids with slashes are paths`);
  assert.deepEqual(scan.get('actions/mantle').block, { clips: ['a'] });
  assert.equal(scan.get('actions/mantle').hash, hashOf({ clips: ['a'] }));
  await store.write('actions/mantle', { clips: ['b'] });
  assert.equal((await store.scan()).get('actions/mantle').hash, hashOf({ clips: ['b'] }), `${name}: a write replaces`);
  await store.remove('actions/mantle');
  await store.remove('actions/never');
  assert.ok(!(await store.scan()).has('actions/mantle'), `${name}: a removal deletes, a missing one is no error`);
  let pinged = 0;
  const stop = store.watch?.(() => pinged++);
  await outside('actions/vault', { clips: ['v'] });
  scan = await store.scan();
  assert.deepEqual(scan.get('actions/vault').block, { clips: ['v'] }, `${name}: a change from outside is found`);
  assert.equal(scan.get('actions/vault').hash, hashOf({ clips: ['v'] }), `${name}: the hash is the content's, however the file is laid out`);
  stop?.();
  return pinged;
}

const other = server('contract', 'other-window');
assert.equal(await contract('dev server', server('contract', 'this-window'), (path, block) => other.write(path, block)), 1, 'the dev server tells a window of another\'s change');
const opfs = new MemoryDirectory('opfs');
await contract('browser storage', localStore(opfs), (path, block) => writeOutside(opfs, path, JSON.stringify(block)));
const disk = new MemoryDirectory('folder', 'prompt');
await contract('folder', localStore(disk), (path, block) => writeOutside(disk, path, JSON.stringify(block)));
await writeOutside(opfs, 'actions/broken', '{ "clips": [');
assert.match((await localStore(opfs).scan()).get('actions/broken').problem, /JSON/, 'an unreadable file is kept as a problem, not left out');

// ---- two-way sync
const project = new MemoryDirectory('project'), folder = new MemoryDirectory('folder');
const primary = localStore(project), target = localStore(folder);
const got = [], warned = [], read = async (store) => projectOf(await store.scan());
const hooks = { received: (path, block) => got.push([path, block]), warn: (id, path, problem) => warned.push([id, path, problem]) };
let sync = createSync(primary, hooks);
await primary.write('actions/mantle', { clips: ['a'] });
await sync.load();
await sync.add('folder', target);
assert.deepEqual(await read(target), { actions: { mantle: { clips: ['a'] } } }, 'a new target gets the project');
await sync.save('actions/vault', { clips: ['v'] });
await sync.sync();
assert.deepEqual((await read(target)).actions.vault, { clips: ['v'] }, 'what Aya saves reaches the target');
await writeOutside(folder, 'actions/mantle', JSON.stringify({ clips: ['edited'] }));
await sync.sync();
assert.deepEqual((await read(primary)).actions.mantle, { clips: ['edited'] }, 'a change in the target reaches the project');
assert.deepEqual(got.at(-1), ['actions/mantle', { clips: ['edited'] }], 'and is handed to Aya');
await (await folder.getDirectoryHandle('actions')).removeEntry('vault.json');
await sync.sync();
assert.ok(!(await read(primary)).actions.vault, 'a deletion in the target reaches the project');
assert.deepEqual(got.at(-1), ['actions/vault', null]);
await writeOutside(project, 'actions/climb', JSON.stringify({ clips: ['c'] }));
await sync.sync();
assert.deepEqual(got.at(-1), ['actions/climb', { clips: ['c'] }], 'another window\'s save to the project store is handed to Aya');
assert.deepEqual((await read(target)).actions.climb, { clips: ['c'] }, 'and reaches the target');
assert.deepEqual(warned, [], 'no conflicts so far');

// the base outlives the window: changes made while Aya was closed are one-sided, not conflicts
const kept = sync.base('folder');
sync.stop();
await writeOutside(folder, 'actions/climb', JSON.stringify({ clips: ['c2'] }));
sync = createSync(primary, hooks);
await sync.load();
await sync.add('folder', target, kept);
assert.deepEqual((await read(primary)).actions.climb, { clips: ['c2'] }, 'a change made while closed syncs on the next open');
assert.deepEqual(warned, []);

// ---- conflicts: never overwritten, reported once, ended by a command's choice
await writeOutside(project, 'actions/mantle', JSON.stringify({ clips: ['ours'] }));
await writeOutside(folder, 'actions/mantle', JSON.stringify({ clips: ['theirs'] }));
const handed = got.length;
await sync.sync();
assert.deepEqual((await read(primary)).actions.mantle, { clips: ['ours'] }, 'a conflict leaves the project as it is');
assert.deepEqual((await read(target)).actions.mantle, { clips: ['theirs'] }, 'and the target as it is');
assert.deepEqual(warned.map(([id, path]) => [id, path]), [['folder', 'actions/mantle']], 'and is reported');
assert.deepEqual(sync.status().targets[0].conflicts, ['actions/mantle']);
await sync.sync();
assert.equal(warned.length, 1, 'once');
assert.deepEqual(got.slice(handed).map(([p]) => p), ['actions/mantle'], 'Aya is handed the project store\'s own change only');
await sync.resolve('folder', 'actions/mantle', 'target');
assert.deepEqual((await read(primary)).actions.mantle, { clips: ['theirs'] }, 'keeping the target\'s version copies it to the project');
assert.deepEqual(got.at(-1), ['actions/mantle', { clips: ['theirs'] }]);
assert.deepEqual(sync.status().targets[0].conflicts, []);
await sync.sync();
assert.equal(warned.length, 1, 'a resolved conflict stays resolved');

const elsewhere = new MemoryDirectory('elsewhere');
await writeOutside(elsewhere, 'actions/mantle', JSON.stringify({ clips: ['elsewhere'] }));
await sync.add('elsewhere', localStore(elsewhere));
assert.deepEqual((await read(localStore(elsewhere))).actions.mantle, { clips: ['elsewhere'] }, 'a new target holding another version is not overwritten');
assert.deepEqual(sync.status().targets[1].conflicts, ['actions/mantle']);
assert.deepEqual((await read(localStore(elsewhere))).actions.climb, { clips: ['c2'] }, 'while the rest syncs');
await sync.resolve('elsewhere', 'actions/mantle', 'project');
assert.deepEqual((await read(localStore(elsewhere))).actions.mantle, { clips: ['theirs'] }, 'keeping the project\'s version copies it to the target');

// a target changed while the project store was away reaches it first, so one still holding the old state is not reverted
const away = new MemoryDirectory('away'), changedThere = new MemoryDirectory('browser'), followed = new MemoryDirectory('folder');
await writeOutside(away, 'actions/run', JSON.stringify({ v: 'old' }));
for (const dir of [changedThere, followed]) await writeOutside(dir, 'actions/run', JSON.stringify({ v: 'new' }));
const follower = localStore(followed), write = follower.write;
let rewrites = 0;
follower.write = (...a) => { rewrites++; return write(...a); };
const back = createSync(localStore(away));
await back.load();
back.add('folder', follower, { 'actions/run': hashOf({ v: 'new' }) });
await back.add('browser', localStore(changedThere), { 'actions/run': hashOf({ v: 'old' }) });
assert.deepEqual((await read(localStore(away))).actions.run, { v: 'new' }, 'the change made elsewhere reaches the project store');
assert.equal(rewrites, 0, 'and the target that already had it is not written back and forth');
assert.deepEqual(back.status().targets.flatMap((t) => t.conflicts), []);
back.stop();

await writeOutside(folder, 'actions/climb', '{ "clips": [');
await sync.sync();
assert.deepEqual((await read(primary)).actions.climb, { clips: ['c2'] }, 'an unreadable file is not taken for a deletion');
assert.match(warned.at(-1)[2], /JSON/, 'it is reported');
sync.stop();

// ---- a whole project's round trip: the parkour project from the dev server, through browser storage and a folder on
// disk, into a new dev server project; a linked datablock goes as it is stored, its link and override
cpSync(fileURLToPath(new URL('../../projects/parkour', import.meta.url)), rootOf('parkour'), { recursive: true });
const linked = { link: { library: 'presets', id: 'default' }, override: { 'layers["gait"].weight': 0.5 } };
writeBlock(rootOf('parkour'), 'characters', 'linked', linked);
const browser = new MemoryDirectory('opfs'), picked = new MemoryDirectory('folder');
const legs = [[server('parkour'), localStore(browser)], [localStore(browser), localStore(picked)], [localStore(picked), server('copy')]];
for (const [from, to] of legs) { const s = createSync(from); await s.load(); await s.add('to', to); s.stop(); }
const source = readProject(rootOf('parkour'));
assert.ok(Object.keys(source).length > 3, 'the parkour project has several collections');
assert.deepEqual(readProject(rootOf('copy')), source, 'a whole project comes back as it was');
assert.deepEqual(readProject(rootOf('copy')).characters.linked, linked, 'a linked datablock stays a link with its override');

// ---- a linked datablock as Aya keeps it: loaded, edited and saved as its link and override, through every backend
defineType({ name: 'Walker', collection: 'walkers', describe: 'A test datablock', schema: z.object({ speed: z.number().default(1), skeleton: z.string().default('') }) });
defineLibrary({ name: 'shelf', label: 'Shelf', block: (c, id) => (c === 'walkers' && id === 'hiker' ? { speed: 1.4 } : undefined), ids: () => ['hiker'] });
const hiker = { id: 'hiker', link: { library: 'shelf', id: 'hiker' }, override: {} }, home = new MemoryDirectory('home'), mirror = new MemoryDirectory('mirror');
await localStore(home).write('walkers/hiker', hiker);
const doc = createDoc(), linkedSync = createSync(localStore(home));
assert.deepEqual(doc.load(projectOf(await linkedSync.load())), []);
assert.equal(doc.get(['walkers', 'hiker', 'speed']), 1.4, 'it reads as its library');
call({ doc, selection: [] }, 'data.set', { path: 'walkers["hiker"].skeleton', value: 'xbot' });
await linkedSync.save('walkers/hiker', doc.stored.walkers.hiker);
await linkedSync.add('browser', localStore(mirror));
await linkedSync.add('server', server('linked'));
// (a link stored before it took its library's values in takes them in with its first edit)
const edited = { ...hiker, link: { ...hiker.link, base: { speed: 1.4 } }, override: { skeleton: 'xbot' } };
assert.deepEqual((await read(localStore(home))).walkers.hiker, edited, 'its store keeps the link, the values it took in and the override only');
assert.deepEqual((await read(localStore(mirror))).walkers.hiker, edited, 'so does a synced target');
assert.deepEqual(readProject(rootOf('linked')).walkers.hiker, edited, 'and the dev server');
linkedSync.stop();

// ---- a Script's sources are files beside its JSON, in a folder on disk and in a directory store alike
const script = { id: 'tools/rope', name: 'rope', interface: { inputs: [] }, sources: { js: 'export function step() {}' } };
writeBlock(rootOf('sources'), 'scripts', 'tools/rope', script);
assert.deepEqual(readProject(rootOf('sources')).scripts['tools/rope'], script, 'the dev server keeps a source as scripts/tools/rope.js beside its JSON');
const coded = new MemoryDirectory('coded'), codedStore = localStore(coded);
await codedStore.write('scripts/tools/rope', script);
assert.deepEqual(projectOf(await codedStore.scan()).scripts['tools/rope'], script, 'and a folder store too');
await codedStore.remove('scripts/tools/rope');
assert.equal(projectOf(await codedStore.scan()).scripts?.['tools/rope'], undefined, 'removed with its sources');

http.close();
rmSync(scratch, { recursive: true, force: true });
console.log('store: ok');
