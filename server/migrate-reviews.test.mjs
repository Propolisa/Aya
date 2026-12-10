// node server/migrate-reviews.test.mjs: the ratings and threads kept before reviews were datablocks become datablocks once, none lost
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateReviews } from './migrate-reviews.js';
import { readProject, writeBlock } from './blocks.js';
import { readReviews, ratings, threads } from './reviews.mjs';
import { createDoc } from '../src/core/doc.js';
import '../src/motions/review.commands.js';

const feedback = {
  'runstyle_smooth_3_s42_clean.bvh': { rating: 0, comment: 'Hands look like carrying a box. This shouldn\'t happen ', at: '2026-11-22T11:00:47.502Z' },
  'start_idle_to_walk_p0_s42.bvh': { rating: 1, comment: '', at: '2026-11-22T12:21:48.208Z' },
  'pole_climb_ladder_s7_clean.bvh': { rating: -1, comment: 'It doesn\'t look foot locked or hand locked', at: '2026-11-22T12:23:13.382Z' },
  '100style/Aeroplane_FW.bvh': { rating: 3, comment: '', at: '2026-11-22T13:00:00.000Z' },
};
const review = { threads: [
  { id: 'mf1a2b', clips: ['100style/Aeroplane_FW.bvh', 'cmu/01_01.bvh'], by: 'owner', text: 'arms too stiff in both', at: '2026-11-22T13:01:00.000Z', resolved: false,
    replies: [{ by: 'claude', text: 'loosened the shoulders', at: '2026-11-22T13:05:00.000Z' }, { by: 'owner', text: 'better', at: '2026-11-22T13:06:00.000Z' }] },
  { id: 'mf3c4d', clips: ['hold/run_03.bvh'], by: 'owner', text: 'feet float', at: '2026-11-22T12:00:00.000Z', resolved: true, replies: [] },
  { id: 'mf5e6f', clips: ['pole_climb_ladder_s7_clean.bvh'], by: 'owner', text: 'hands slip', at: '2026-11-22T12:30:00.000Z', resolved: false, replies: [] },
] };

const scratch = mkdtempSync(join(tmpdir(), 'aya-migrate-')), project = join(scratch, 'project');
const sources = { feedback: join(scratch, 'feedback.json'), review: join(scratch, 'review.json') };
writeFileSync(sources.feedback, JSON.stringify(feedback, null, 1)); writeFileSync(sources.review, JSON.stringify(review, null, 1));
const before = Object.values(sources).map((f) => readFileSync(f, 'utf8'));
const now = new Date('2026-11-23T19:17:43Z');

try {
  const moved = migrateReviews({ project, sources, now });
  assert.deepEqual([moved.ratings, moved.threads, moved.replies, moved.reviews], [4, 3, 2, 5], 'every rating, thread and reply counted');
  assert.deepEqual(moved.backups.map((f) => readFileSync(f, 'utf8')), before, 'both sources backed up first, as they were');
  assert.ok(moved.backups.every((f) => f.endsWith('.20261123-191743.bak')));
  assert.deepEqual(Object.values(sources).map((f) => readFileSync(f, 'utf8')), before, 'the sources are left as they were');

  const reviews = readReviews(project, join(scratch, 'global'));
  assert.deepEqual(ratings(reviews), feedback, '/feedback answers exactly what feedback.json held');
  assert.deepEqual(threads(reviews).threads, [...review.threads].sort((a, b) => a.at.localeCompare(b.at)), '/comments answers every thread and reply');
  assert.equal(reviews['100style/Aeroplane_FW.bvh'].threads[0].id, 'mf1a2b', 'a thread lives in its first clip\'s review');
  assert.ok(existsSync(join(project, 'reviews', '100style', 'Aeroplane_FW.bvh.json')), 'a clip key with a set is a folder');

  const doc = createDoc();
  assert.deepEqual(doc.load(readProject(project)), [], 'Aya loads every review as a datablock');
  assert.equal(Object.keys(doc.get(['reviews'])).length, 5);
  assert.equal(doc.get(['reviews', 'pole_climb_ladder_s7_clean.bvh', 'threads', 0, 'text']), 'hands slip');

  assert.equal(migrateReviews({ project, sources, now }), null, 'it runs once');
  assert.deepEqual(JSON.parse(readFileSync(join(project, 'migrations.json'), 'utf8')).reviews.ratings, 4, 'the move and its counts are recorded');

  // a project that has reviews already keeps them; a source that would lose an entry moves nothing
  const second = join(scratch, 'second'), kept = { id: 'cmu/01_01.bvh', name: 'cmu/01_01.bvh', rating: 2, note: 'mine', threads: [] };
  writeFileSync(sources.review, JSON.stringify({ threads: [...review.threads, { ...review.threads[1], id: 'bad', clips: ['no such?key'] }] }));
  assert.throws(() => migrateReviews({ project: second, sources, now }), /would be lost: no such\?key/);
  assert.ok(!existsSync(join(second, 'migrations.json')) && !existsSync(join(second, 'reviews')), 'nothing is written');
  writeFileSync(sources.review, JSON.stringify(review));
  writeFileSync(sources.feedback, JSON.stringify({ ...feedback, 'cmu/01_01.bvh': { rating: -3, comment: 'old', at: '2026-11-01T00:00:00.000Z' } }));
  writeBlock(second, 'reviews', kept.id, kept);
  migrateReviews({ project: second, sources, now });
  const merged = readReviews(second, join(scratch, 'global'))['cmu/01_01.bvh'];
  assert.deepEqual([merged.rating, merged.note, merged.threads.length], [2, 'mine', 0], 'the project\'s own review wins');

  // a fresh checkout: no project folder yet and nothing to move
  const fresh = join(scratch, 'fresh');
  writeFileSync(sources.feedback, '{}'); writeFileSync(sources.review, '{"threads":[]}');
  assert.equal(migrateReviews({ project: fresh, sources, now }).reviews, 0);
  assert.ok(existsSync(join(fresh, 'migrations.json')), 'the move is recorded in a new project folder');
} finally { rmSync(scratch, { recursive: true, force: true }); }
console.log('migrate reviews: all passed');
