// node server/import.test.mjs: an Aya folder imported into a scratch checkout's data/. The plan sorts each item; applied
// with its defaults it brings in what is new, makes the browser's project a project of its own and leaves what differs
// as it was; Replace moves the old aside first; a .zip whose files do not match its manifest, or that reaches outside
// data/, is refused before anything is written.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { importApi } from './import.js';
import { receiptOf } from '../src/store/transfer.js';

const scratch = mkdtempSync(join(tmpdir(), 'aya-import-')), data = join(scratch, 'data'), browser = join(scratch, 'browser');
const write = (root, files) => { for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); } };
const read = (path) => readFileSync(join(data, path), 'utf8');
write(data, { 'project/settings/project.json': '{"title":"Mine"}', 'projects/shared/characters/a.json': '{"v":1}', 'global/reviews/cmu/01.json': '{"rating":1}', 'mocap/dijon/a.bvh': 'A' });
const theirs = { 'project/settings/project.json': '{"title":"From the browser"}', 'projects/shared/characters/a.json': '{"v":2}', 'projects/fresh/characters/b.json': '{}',
  'global/reviews/cmu/01.json': '{"rating":5}', 'global/reviews/cmu/02.json': '{"rating":4}', 'mocap/dijon/a.bvh': 'A', 'mocap/dijon/b.bvh': 'B', 'media/take.mp4': 'video', 'cache/x.bin': 'skip me' };
write(join(browser, 'data'), theirs);

const server = createServer(importApi({ data }));
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}`;
const post = async (path, body, type = 'application/json') => (await fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': type }, body })).json();
try {
  // a folder on this machine, planned
  const planned = await post('/', JSON.stringify({ path: browser }));
  const item = (id) => planned.items.find((i) => i.id === id);
  assert.deepEqual([item('project').status, item('project').choice, item('project').as], ['differs', 'copy', 'browser-project']);
  assert.deepEqual([item('projects/shared').status, item('projects/shared').choice], ['differs', 'skip']);
  assert.deepEqual([item('projects/fresh').status, item('projects/fresh').choice], ['new', 'import']);
  assert.deepEqual([item('global/reviews/cmu/01.json').choice, item('global/reviews/cmu/02.json').choice], ['skip', 'import']);
  assert.deepEqual([item('mocap/dijon').status, item('mocap/dijon').choice], ['adds', 'add']);
  assert.ok(!planned.items.some((i) => i.id.startsWith('cache')), 'the cache never moves');
  assert.equal(read('global/reviews/cmu/01.json'), '{"rating":1}', 'planning writes nothing');

  // applied: what differs stays, unless replaced; the old moved aside
  const done = await post(`/${planned.id}/apply`, JSON.stringify({ choices: { 'global/reviews/cmu/01.json': 'replace' } }));
  assert.equal(read('project/settings/project.json'), '{"title":"Mine"}', 'the working project is never written over');
  assert.equal(read('projects/browser-project/settings/project.json'), '{"title":"From the browser"}');
  assert.equal(read('projects/shared/characters/a.json'), '{"v":1}', 'a project that differs stays as it was');
  assert.equal(read('projects/fresh/characters/b.json'), '{}');
  assert.equal(read('global/reviews/cmu/01.json'), '{"rating":5}');
  assert.equal(readFileSync(join(done.done.aside, 'global/reviews/cmu/01.json'), 'utf8'), '{"rating":1}', 'what Replace replaced is kept');
  assert.deepEqual([read('mocap/dijon/b.bvh'), read('media/take.mp4')], ['B', 'video']);
  assert.ok(!existsSync(join(data, 'cache/x.bin')));
  assert.equal((await post(`/${planned.id}/apply`, '{}')).error, 'this import is done: import again to bring in more');

  // a .zip: checked against its manifest; its receipt the browser's
  const files = Object.entries(theirs).filter(([p]) => !p.startsWith('cache')).map(([path, text]) => ({ path, size: Buffer.byteLength(text), sha1: createHash('sha1').update(text).digest('hex') }));
  const zip = (manifestFiles, extra = {}) => zipSync({ ...Object.fromEntries(Object.entries(theirs).map(([p, t]) => [`data/${p}`, strToU8(t)])), ...extra,
    'aya-folder.json': strToU8(JSON.stringify({ aya: 'aya-folder', receipt: receiptOf(manifestFiles), files: manifestFiles })) });
  const zipped = await post('/', zip(files), 'application/zip');
  assert.equal(zipped.from, 'zip'); assert.equal(zipped.receipt, receiptOf(files), 'the receipt is the one the browser worked out');
  assert.equal((await fetch(`${url}/${zipped.id}`).then((r) => r.json())).items.find((i) => i.id === 'projects/fresh').status, 'same');
  const tampered = files.map((f) => (f.path === 'media/take.mp4' ? { ...f, sha1: '0'.repeat(40) } : f));
  assert.match((await post('/', zip(tampered), 'application/zip')).error, /did not arrive whole/);
  assert.match((await post('/', zip(files, { 'data/../../escape.txt': strToU8('x') }), 'application/zip')).error, /not a file of an Aya folder/);
  assert.ok(!existsSync(join(scratch, 'escape.txt')));
  assert.match((await post('/', JSON.stringify({ path: data }))).error, /own data folder/);
  console.log('import: ok');
} finally {
  server.close();
  rmSync(scratch, { recursive: true, force: true });
}
