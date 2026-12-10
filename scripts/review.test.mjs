// node scripts/review.test.mjs: replying and resolving as claude through a project server, as Aya's dev server
// answers it, and the threads listed
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { list, reply, resolve, reopen, describe, picturesOf } from './review.mjs';

const thread = { id: 'mf1a2b', clips: ['100style/Aeroplane_FW.bvh', 'cmu/01_01.bvh'], by: 'owner', text: 'arms too stiff', at: '2026-11-22T13:01:00.000Z', resolved: false, replies: [] };
const store = { '100style/Aeroplane_FW.bvh': { id: '100style/Aeroplane_FW.bvh', name: '100style/Aeroplane_FW.bvh', rating: 2, note: 'mine', threads: [thread] } };
const puts = [];
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(req.url).replace(/^\/api\/project\/?/, '');
  if (req.method === 'GET') { res.end(JSON.stringify({ reviews: store })); return; }
  let body = ''; for await (const d of req) body += d;
  const id = path.replace(/^reviews\//, ''); store[id] = JSON.parse(body); puts.push(id);
  res.writeHead(204); res.end();
}).listen(0);
const base = `http://localhost:${server.address().port}`;

try {
  assert.deepEqual((await list(base)).map((t) => t.id), ['mf1a2b']);
  await reply(base, 'mf1a2b', 'loosened the shoulders');
  const saved = store['100style/Aeroplane_FW.bvh'];
  assert.deepEqual(puts, ['100style/Aeroplane_FW.bvh'], 'the review of the thread\'s first clip is saved, at its folder path');
  assert.deepEqual(saved.threads[0].replies.map((r) => [r.by, r.text]), [['claude', 'loosened the shoulders']]);
  assert.deepEqual([saved.rating, saved.note], [2, 'mine'], 'the rest of the review as it was');
  await resolve(base, 'mf1a2b', 'done, see the new export');
  assert.ok(store['100style/Aeroplane_FW.bvh'].threads[0].resolved);
  assert.equal(store['100style/Aeroplane_FW.bvh'].threads[0].replies.length, 2, 'resolved with a last reply');
  assert.deepEqual(await list(base), [], 'no open threads left');
  assert.equal((await list(base, { all: true })).length, 1);
  await reopen(base, 'mf1a2b');
  assert.match(describe((await list(base))[0]), /^mf1a2b {2}open {2}100style\/Aeroplane_FW\.bvh, cmu\/01_01\.bvh\n {2}owner 2026-11-22 13:01: arms too stiff\n {2}claude/);
  await assert.rejects(reply(base, 'nope', 'hi'), /no review thread nope/);
  await assert.rejects(list('http://localhost:9'), /does not answer/);
} finally { server.close(); }
// a thread's pictures written as files, its angles first, and their paths listed with it
{
  const jpeg = (bytes) => `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`, dir = mkdtempSync(join(tmpdir(), 'aya-review-test-'));
  const files = picturesOf({ ...thread, picture: jpeg([1]), angles: [{ picture: jpeg([2]) }, { picture: jpeg([3]) }] }, dir);
  assert.deepEqual(files.map((f) => [...readFileSync(f)]), [[2], [3], [1]]);
  assert.ok(describe(thread, files).split('\n')[1] === `  pictures: ${files.join(', ')}`);
  assert.deepEqual(picturesOf(thread, dir), [], 'none without pictures');
}
console.log('review script: all passed');
