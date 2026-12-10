// node server/global.test.mjs: Global through a dev server on a scratch folder. An edit of a datablock linked to it is
// written there at once, without Save; a link resolves, takes an override and resets; a submitted review lands in Global
// with its version, project and captured Recording, and review.mjs sees it; a project's own reviews move into Global
// once, on load, their originals kept beside them.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectApi } from './project.js';
import { readCollection, readProject, writeBlock } from './blocks.js';
import { migrateToGlobal } from './migrate-global.js';
import { readReviews, ratings } from './reviews.mjs';
import { createDoc } from '../src/core/doc.js';
import { call } from '../src/core/commands.js';
import { overriddenAt, overrideReset } from '../src/core/library.js';
import { keepInGlobal } from '../src/core/global.js';
import { appVersion } from '../src/core/version.js';
import { globalWritten, loadGlobal } from '../src/store/global.js';
import { globalRecording, startThread } from '../src/motions/review.commands.js';
import { Recording } from '../src/timeline/recording.js';
import { list, reply } from '../scripts/review.mjs';
import '../src/core/builtins.js';

const scratch = mkdtempSync(join(tmpdir(), 'aya-global-')), global = join(scratch, 'global');
const rootOf = (name) => (name === 'global' ? global : join(scratch, name ?? 'project'));
const hot = new EventEmitter(), send = (event) => hot.emit('aya:block', event), api = projectApi(send, rootOf);
const http = createServer((req, res) => { req.url = req.url.replace(/^\/api\/project/, ''); api(req, res); });
await new Promise((done) => http.listen(0, done));
const base = `http://localhost:${http.address().port}`;
const onDisk = (...path) => JSON.parse(readFileSync(join(global, ...path.slice(0, -1), `${path.at(-1)}.json`), 'utf8'));
const clip = '100style/Aeroplane_FW.bvh', recording = { id: 'rec-1', name: 'Recording 1', layout: { kind: 'toy', joints: 1 }, start: { position: [0, 0, 0], heading: 0 },
  frames: { count: 0, times: '', poses: '' }, settings: { version: 'v1', data: { rules: { balance: { name: 'balance' } } } } };

try {
  assert.equal(await loadGlobal({ hot, base }), true, 'Global is read from the dev server');
  appVersion.value = 'abc1234+';
  const doc = createDoc(), ctx = { doc, selection: [clip] }, review = () => doc.get(['reviews', clip]);

  // a comment lands in Global as it is made, the project keeping a link
  const id = call(ctx, 'review.comment', { text: 'arms too stiff' });
  await globalWritten();
  assert.deepEqual(doc.stored.reviews[clip], { id: clip, link: { library: 'global', id: clip }, override: {} }, 'the project holds only a link');
  const thread = onDisk('reviews', '100style', 'Aeroplane_FW.bvh').threads[0];
  assert.deepEqual([thread.id, thread.text, thread.version, thread.project], [id, 'arms too stiff', 'abc1234+', 'project'], 'with its version and project');
  assert.equal(review().threads[0].text, 'arms too stiff', 'the project reads it through its link');

  // every edit of the linked review is written to Global, no Save, and undo writes it back
  call(ctx, 'motions.rate', { rating: -2 });
  await globalWritten();
  assert.equal(onDisk('reviews', '100style', 'Aeroplane_FW.bvh').rating, -2);
  assert.deepEqual(doc.stored.reviews[clip].override, {}, 'nothing of it is kept in the project');
  doc.undo(); await globalWritten();
  assert.equal(onDisk('reviews', '100style', 'Aeroplane_FW.bvh').rating, 0, 'undo is written to Global too');

  // the reviewer sees it at once, and a reply reaches every open window
  assert.deepEqual((await list(base)).map((t) => [t.id, t.version, t.project]), [[id, 'abc1234+', 'project']], 'review.mjs lists it from Global');
  await reply(base, id, 'loosened the shoulders');
  assert.deepEqual(review().threads[0].replies.map((r) => r.by), ['claude'], 'a reply from review.mjs shows in the window');

  // a window whose project never kept the link (it was not saved) still sees the review and adds to it
  const other = createDoc(), otherCtx = { doc: other, selection: [clip] };
  assert.deepEqual(call(otherCtx, 'review.threads', {}).map((t) => t.id), [id], 'Global\'s clip reviews show in every project');
  const second = call(otherCtx, 'review.comment', { text: 'and the hands' });
  await globalWritten();
  assert.deepEqual(onDisk('reviews', '100style', 'Aeroplane_FW.bvh').threads.map((t) => t.id), [id, second], 'nothing Global had is written over');
  call(otherCtx, 'motions.note', { clip, text: 'stiff' });
  assert.equal(review().note, 'stiff', 'the first window sees the second one\'s edit');

  // a link to Global takes an override and resets like a preset's
  doc.set(['reviews', clip, 'override'], { note: 'only here' });
  assert.equal(review().note, 'only here');
  assert.ok(overriddenAt(doc.data, ['reviews', clip, 'note']), 'the Outliner and the Properties editor mark it');
  const reset = overrideReset(doc.data, ['reviews', clip]);
  doc.set(reset.keys, reset.value); doc.commit('data.reset');
  assert.equal(review().note, 'stiff', 'Reset takes Global\'s value again');

  // a Timeline review: the Recording and the review go to Global, named by their project
  doc.set(['recordings', 'rec-1'], Recording.schema.parse(recording));
  keepInGlobal(doc, 'recordings', 'rec-1', { as: globalRecording('rec-1') });
  const tid = startThread(doc, ['recordings/rec-1'], 'feet slide', undefined, { recording: doc.stored.recordings['rec-1'].link.id });
  doc.commit('timeline.submit_review');
  await globalWritten();
  assert.deepEqual(doc.stored.recordings['rec-1'].link, { library: 'global', id: 'project/rec-1' });
  assert.equal(doc.get(['recordings', 'rec-1', 'name']), 'Recording 1', 'the Recording keeps its name through the link');
  assert.deepEqual(onDisk('recordings', 'project', 'rec-1').settings, recording.settings, 'its settings version and datablocks are captured');
  const listed = (await list(base)).find((t) => t.id === tid);
  assert.deepEqual([listed.clips, listed.recording, listed.version], [['recordings/rec-1'], 'project/rec-1', 'abc1234+'], 'review.mjs sees the Timeline review');
  assert.ok(existsSync(join(global, 'reviews', 'recordings', 'project', 'rec-1.json')));
  await globalWritten();
  assert.ok(call(otherCtx, 'review.threads', {}).some((t) => t.id === tid), 'the Timeline review shows in its project with no link saved (a reload with nothing saved)');

  // a project's own reviews move into Global once, on load; the originals stay beside each file
  const old = join(scratch, 'old'), mine = { id: 'cmu/01_01.bvh', name: 'cmu/01_01.bvh', rating: 2, note: 'mine', threads: [{ id: 't1', clips: ['cmu/01_01.bvh'], by: 'owner', text: 'stiff', at: '2026-11-20T10:00:00.000Z', resolved: false, replies: [] }] };
  writeBlock(old, 'reviews', mine.id, mine);
  writeBlock(old, 'reviews', clip, { id: clip, name: clip, rating: 3, note: '', threads: [{ id: 't0', clips: [clip], by: 'owner', text: 'old one', at: '2026-11-19T10:00:00.000Z', resolved: false, replies: [] }] });
  writeBlock(old, 'reviews', 'recordings/rec-9', { id: 'recordings/rec-9', name: 'recordings/rec-9', threads: [{ id: 't9', clips: ['recordings/rec-9'], by: 'owner', text: 'trips', at: '2026-11-21T10:00:00.000Z' }] });
  writeBlock(old, 'recordings', 'rec-9', { ...recording, id: 'rec-9', name: 'Recording 9' });
  const before = readFileSync(join(old, 'reviews', 'cmu', '01_01.bvh.json'), 'utf8');
  await fetch(`${base}/api/project`, { headers: { 'x-aya-project': 'old' } });
  const stored = readProject(old);
  assert.deepEqual(stored.reviews['cmu/01_01.bvh'], { link: { library: 'global', id: 'cmu/01_01.bvh' }, override: {} }, 'the project keeps a link');
  assert.deepEqual(stored.reviews['recordings/rec-9'].link.id, 'recordings/old/rec-9', 'a Timeline review is named by its project');
  assert.deepEqual(stored.recordings['rec-9'].link.id, 'old/rec-9', 'and its Recording moves with it');
  assert.equal(readFileSync(join(old, 'reviews', 'cmu', readdirSync(join(old, 'reviews', 'cmu')).find((f) => f.endsWith('.bak'))), 'utf8'), before, 'the original stays beside it');
  const moved = readCollection('reviews', global);
  assert.deepEqual(moved['cmu/01_01.bvh'].threads.map((t) => [t.id, t.project]), [['t1', 'old']], 'each thread knows its project');
  assert.deepEqual(moved[clip].threads.map((t) => t.id), ['t0', id, second], 'a review Global has already gains the project\'s threads');
  assert.equal(moved[clip].rating, 3, 'and its set fields');
  assert.equal(ratings(readReviews(old, global))['cmu/01_01.bvh'].rating, 2, 'training reads ratings from Global');
  assert.equal(migrateToGlobal({ project: old, name: 'old', global }), null, 'it runs once');
  assert.ok(JSON.parse(readFileSync(join(old, 'migrations.json'), 'utf8')).global.backups.length === 4, 'the move and its backups are recorded');
} finally { http.close(); rmSync(scratch, { recursive: true, force: true }); }
console.log('global: all passed');
