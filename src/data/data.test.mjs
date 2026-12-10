// node --import ./scripts/node-vite.mjs src/data/data.test.mjs: the Data workspace's table filters, problems and
// threshold agreement, and its bulk decisions as review data that undo covers and training reads
import assert from 'node:assert/strict';
import { createDoc } from '../core/doc.js';
import { call } from '../core/commands.js';
import '../core/builtins.js';
import '../motions/review.commands.js';
import './data.commands.js';
import { index, data } from './data.js';
import { filterRows, sortRows, problemsOf, groupedProblems, stepProblem, histogram, agreement, emptyFilters, readingOf, usageOf, emptyView } from './table.js';
import { effectiveOf, decisionFor, acceptFor, mergeSpans } from './decisions.js';
import { ratings } from '../../server/reviews.mjs';
import { obstacleIndex, labelsOf } from './obstacles.js';

const keep = (n) => ({ keep: [0, n], repair: [], exclude: false, by: 'checks' });
const span = (check, from, to, severity, joints = []) => ({ check, from, to, severity, joints, reason: `${check} at ${from}` });
const row = (key, set, types, spans, checks, frames = 300, decision = keep(frames)) => ({ key, name: key.split('/')[1], set, types, frames, spans, checks, decision, grade: spans.length ? 'flagged' : 'clean' });
const ROWS = [
  row('cmu/a.bvh', 'cmu', ['walk'], [span('flip', 10, 10, 1.5, ['Head']), span('covariance', 200, 205, 1.2, ['LeftKnee'])], { flip: { worst: 1.5, joints: { Head: 1.5 } }, covariance: { worst: 1.2 } }),
  row('cmu/b.bvh', 'cmu', ['run'], [], { flip: { worst: 0.5, joints: { Head: 0.5, Neck: 0.3 } }, covariance: { worst: 0.4 } }),
  row('hold/c.bvh', 'hold', ['reach', 'walk'], [span('pop', 100, 101, 2)], { flip: { worst: 0.2, joints: {} }, covariance: { worst: 0.9 }, pop: { worst: 2 } }),
  row('abm/d.bvh', 'abm', ['idle'], [span('rom', 0, 290, 1.1, ['Chest'])], { flip: { worst: 0.1 }, covariance: { worst: 1.6 } }),
];
const LIMITS = { flip: 90, covariance: 7 }, filters = (f) => ({ ...emptyFilters(), ...f }), keys = (rows) => rows.map((r) => r.key);

// ---- filters: text, set, type, grade, a check's threshold in its own unit (of its worst joint or one named), review
assert.deepEqual(keys(filterRows(ROWS, filters({ sets: ['cmu'] }))), ['cmu/a.bvh', 'cmu/b.bvh']);
assert.deepEqual(keys(filterRows(ROWS, filters({ types: ['walk'] }))), ['cmu/a.bvh', 'hold/c.bvh']);
assert.deepEqual(keys(filterRows(ROWS, filters({ q: 'C.BVH' }))), ['hold/c.bvh']);
assert.deepEqual(keys(filterRows(ROWS, filters({ grades: ['clean'] }))), ['cmu/b.bvh']);
assert.deepEqual(keys(filterRows(ROWS, filters({ thresholds: [{ check: 'flip', joint: 'Head', min: 40 }] }), {}, LIMITS)), ['cmu/a.bvh', 'cmu/b.bvh'], 'head flips over 40 degrees a frame');
assert.deepEqual(keys(filterRows(ROWS, filters({ thresholds: [{ check: 'flip', joint: 'Neck', min: 40 }] }), {}, LIMITS)), []);
assert.deepEqual(keys(filterRows(ROWS, filters({ thresholds: [{ check: 'covariance', min: 7 }, { check: 'flip', min: 50 }] }), {}, LIMITS)), ['cmu/a.bvh'], 'thresholds all hold');
assert.equal(readingOf(ROWS[1], 'flip', 'Neck'), 0.3);
const REVIEWS = { 'hold/c.bvh': { rating: -2 }, 'abm/d.bvh': { rating: 2, accepted: ['rom'] } };
assert.deepEqual(keys(filterRows(ROWS, filters({ review: 'bad' }), REVIEWS)), ['hold/c.bvh']);
assert.deepEqual(keys(filterRows(ROWS, filters({ review: 'decided' }), REVIEWS)), ['abm/d.bvh']);
assert.deepEqual(keys(filterRows(ROWS, filters({ grades: ['clean'] }), REVIEWS)), ['cmu/b.bvh', 'abm/d.bvh'], 'a check accepted as the style no longer flags');

// ---- sorting by a check's worst reading, a field, or the grade
assert.deepEqual(keys(sortRows(ROWS, { by: 'covariance', desc: true })), ['abm/d.bvh', 'cmu/a.bvh', 'hold/c.bvh', 'cmu/b.bvh']);
assert.deepEqual(keys(sortRows(ROWS, { by: 'name', desc: false })), ['cmu/a.bvh', 'cmu/b.bvh', 'hold/c.bvh', 'abm/d.bvh']);
assert.deepEqual(keys(sortRows(ROWS, { by: 'pop', desc: true })), ['hold/c.bvh', 'abm/d.bvh', 'cmu/a.bvh', 'cmu/b.bvh'], 'a clip without the check sorts last');

// ---- problems: every span ranked by severity, accepted checks left out, grouped by check, stepped with wrap-around
const problems = problemsOf(ROWS, REVIEWS);
assert.deepEqual(problems.map((p) => [p.check, p.key]), [['pop', 'hold/c.bvh'], ['flip', 'cmu/a.bvh'], ['covariance', 'cmu/a.bvh']]);
assert.deepEqual(groupedProblems(problems).map(([c, list]) => [c, list.length]), [['pop', 1], ['flip', 1], ['covariance', 1]]);
assert.deepEqual([stepProblem(problems, -1, 1), stepProblem(problems, 2, 1), stepProblem(problems, 0, -1), stepProblem([], 0, 1)], [0, 0, 2, -1]);

// ---- a threshold across the library: the histogram and its agreement with the owner's bad ratings
const h = histogram(ROWS, 'covariance', REVIEWS);
assert.equal(h.all.reduce((a, b) => a + b), 4); assert.equal(h.bad.reduce((a, b) => a + b), 1);
assert.deepEqual(agreement(ROWS, 'covariance', 1, REVIEWS), { fires: 2, bad: 1, both: 0, precision: 0, recall: 0 });
assert.deepEqual(agreement(ROWS, 'covariance', 0.8, REVIEWS), { fires: 3, bad: 1, both: 1, precision: 1 / 3, recall: 1 });

// ---- decisions: trim to the longest stretch clear of problems, repair short ones, exclude, accept a check as style
const [a, , c, d] = ROWS;
assert.deepEqual(decisionFor(a, null, 'trim').keep, [14, 197], 'clear of the flip and the covariance span, 3 frames off each');
assert.deepEqual(decisionFor(a, null, 'trim', { keep: [5, 50] }).keep, [5, 50]);
assert.equal(decisionFor(d, null, 'trim'), null, 'a trim that would leave too little leaves the clip whole');
assert.deepEqual(decisionFor(c, null, 'repair').repair, [[100, 101]]);
assert.equal(effectiveOf(c, { decision: decisionFor(c, null, 'repair') }).grade, 'fixed');
assert.equal(decisionFor(c, null, 'exclude').exclude, true); assert.equal(effectiveOf(c, { decision: decisionFor(c, null, 'exclude') }).grade, 'excluded');
assert.equal(decisionFor(c, { decision: decisionFor(c, null, 'exclude') }, 'reset'), null);
const repaired = { ...c, decision: { ...keep(300), repair: [[100, 101]] }, grade: 'fixed' };
assert.deepEqual(acceptFor(repaired, null, ['pop']), { accepted: ['pop'], decision: { ...keep(300), by: 'owner' } }, 'a pop accepted as style is no longer repaired');
assert.deepEqual(acceptFor(a, null).accepted, ['flip', 'covariance'], 'with none named, every check that flags it');
assert.deepEqual(mergeSpans([[5, 6], [1, 2], [3, 3]]), [[1, 3], [5, 6]]);

// ---- the bulk commands: each clip's decision in its review, one undo step, read by training as the owner's
index.value = { checks: [], clips: ROWS, byKey: new Map(ROWS.map((r) => [r.key, r])) };
const doc = createDoc(), ctx = { doc, selection: ['cmu/a.bvh', 'hold/c.bvh'] }, review = (key) => doc.get(['reviews', key]);
assert.equal(call(ctx, 'data.decide', { clips: ['cmu/a.bvh', 'abm/d.bvh'], action: 'trim' }), 1, 'only the clips a trim changes');
assert.deepEqual(review('cmu/a.bvh').decision.keep, [14, 197]); assert.equal(review('abm/d.bvh'), undefined);
call(ctx, 'data.decide', { action: 'exclude' });
assert.deepEqual([review('cmu/a.bvh').decision.exclude, review('hold/c.bvh').decision.exclude], [true, true]);
assert.deepEqual(ratings(doc.get(['reviews']))['hold/c.bvh'].decision, { keep: [0, 300], repair: [], exclude: true, by: 'owner' }, 'training reads the owner\'s decision');
doc.undo();
assert.equal(review('hold/c.bvh'), undefined, 'one bulk action is one undo step'); assert.deepEqual(review('cmu/a.bvh').decision, { keep: [14, 197], repair: [], exclude: false, by: 'owner' });
call(ctx, 'data.accept', { clips: ['hold/c.bvh'] }); call(ctx, 'data.tag', { tag: 'mocap glitch' });
assert.deepEqual([review('hold/c.bvh').accepted, review('hold/c.bvh').tags, review('cmu/a.bvh').tags], [['pop'], ['mocap glitch'], ['mocap glitch']]);
call(ctx, 'data.decide', { clips: ['hold/c.bvh'], action: 'reset' }); call(ctx, 'data.tag', { clips: ['hold/c.bvh'], tag: 'mocap glitch', remove: true });
assert.equal(review('hold/c.bvh'), undefined, 'a review left with nothing is dropped');
assert.throws(() => call(ctx, 'data.decide', { action: 'trim', keep: [0, 10] }), /one clip/);

// ---- stepping through the problems opens each in the player; views save and open
call(ctx, 'data.next_problem'); assert.deepEqual([data.problem, data.clip.key], [0, 'hold/c.bvh']);
call(ctx, 'data.previous_problem'); assert.equal(data.clip.key, 'abm/d.bvh', 'back from the first wraps to the last');
data.view.filters.sets = ['cmu']; call(ctx, 'data.view_save', { name: 'CMU only' });
data.view.filters.sets = []; call(ctx, 'data.view_open', { view: 'cmu-only' }); assert.deepEqual(data.view.filters.sets, ['cmu']);
call(ctx, 'data.view_open', { view: 'head-flips' }); assert.deepEqual(data.view.filters.thresholds, [{ check: 'flip', joint: 'Head', min: 40 }]);

// ---- obstacle labels: accepted as they stand, edited (relabelled, raised, removed), reset to the inferred ones
const BOX = { type: 'box', centre: [0, 0.5, 1], size: [1, 1, 0.6], yaw: 0, top: 1, confidence: 0.6 }, WALL = { type: 'wall', at: [1, 1, 3], normal: [-1, 0, 0], confidence: 0.5 };
obstacleIndex.value = { clips: { 'parc/v.bvh': { obstacles: [BOX, WALL], contacts: [], targets: [], moves: [] } } };
const labelled = () => labelsOf(obstacleIndex.value.clips['parc/v.bvh'], review('parc/v.bvh'));
call(ctx, 'data.obstacles', { clip: 'parc/v.bvh', action: 'accept' });
assert.deepEqual([labelled().owner, labelled().accepted, labelled().obstacles.length], [true, true, 2]);
call(ctx, 'data.obstacles', { clip: 'parc/v.bvh', action: 'edit', edit: { index: 0, top: 1.2 } });
assert.deepEqual([labelled().accepted, labelled().obstacles[0].top, labelled().obstacles[0].size[1]], [false, 1.2, 1.2], 'raised from its bottom');
call(ctx, 'data.obstacles', { clip: 'parc/v.bvh', action: 'edit', edit: { index: 1, type: 'edge' } }); assert.equal(labelled().obstacles[1].type, 'edge');
call(ctx, 'data.obstacles', { clip: 'parc/v.bvh', action: 'edit', edit: { index: 1, remove: true } }); assert.equal(labelled().obstacles.length, 1);
call(ctx, 'data.obstacles', { clip: 'parc/v.bvh', action: 'reset' }); assert.equal(review('parc/v.bvh'), undefined, 'a review left empty is dropped');
assert.throws(() => call(ctx, 'data.obstacles', { clip: 'parc/none.bvh', action: 'accept' }), /no obstacle labels/);
// clips the project names: its graph's values and its gyms' result texts, the most named first by default
const named = usageOf([{ key: 'hold/a.bvh', name: 'HOLD a' }, { key: 'cmu/b.bvh', name: 'CMU b' }, { key: 'cmu/c.bvh', name: 'CMU c' }],
  { actions: { x: { clip: 'hold/a.bvh' } }, gyms: { g: { results: { r: { scenarios: { s: { problems: ['1 pose snap (HOLD a -> CMU b)'] } } } } } } });
assert.deepEqual([...named], [['hold/a.bvh', 2], ['cmu/b.bvh', 1]], 'named by key or name, also inside a text');
assert.deepEqual(emptyView().sort, { by: 'used', desc: true }, 'the most used first');
assert.deepEqual(sortRows([{ key: 'b', used: 1 }, { key: 'a' }, { key: 'c', used: 3 }], { by: 'used', desc: true }).map((r) => r.key), ['c', 'b', 'a']);

console.log('data workspace ok');
