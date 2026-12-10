// node src/training/training.test.mjs: a training run folded from its events, and a run acted out on a corpus
import assert from 'node:assert/strict';
import { createRun, apply, runAt, countAt, STATUS } from './run.js';
import { KINDS, parseLines, toLine } from './events.js';
import { reenact } from './replay.js';
import { syntheticCorpus } from './corpora.js';
import { labelsOf } from './taxonomy.js';
import { searchTags, searchLabels, agreement } from './search-labels.js';

const stream = [
  { kind: 'run', t: 0, id: 'r1', sets: ['hold'], clips: 4 },
  { kind: 'stage', t: 0, stage: 'clean', state: 'start' },
  { kind: 'clip', t: 10, stage: 'clean', id: 'a', set: 'hold', frames: 100, keep: [0, 100] },
  { kind: 'clip', t: 20, stage: 'clean', id: 'b', set: 'hold', frames: 100, keep: [12, 100] },
  { kind: 'clip', t: 30, stage: 'clean', id: 'c', set: 'cmu', frames: 50, keep: [0, 50], flags: ['rom'] },
  { kind: 'clip', t: 40, stage: 'clean', id: 'd', set: 'cmu', skipped: 'unreadable' },
  { kind: 'clip', t: 45, stage: 'analyse', id: 'e', set: 'cmu', frames: 60, pose: { fps: 4, frames: [[0, 0, 0]] } },
  { kind: 'stage', t: 50, stage: 'clean', state: 'end', ms: 50 },
  { kind: 'phase', t: 55, iteration: 0, clock: [0.5, 1], phases: [0, 0] },
  { kind: 'phase', t: 56, iteration: 1, phases: [0.4, 0.9], change: 0.2 },
  { kind: 'points', t: 60, dims: 2, ids: [0, 1, 2], clips: ['a', 'b', 'zz'], spans: [0, 1, 1, 2, 0, 1], coords: [0, 0, 1, 1, 2, 2], iteration: 0 },
  { kind: 'points', t: 61, dims: 2, coords: [0, 1, 1, 2, 2, 3], iteration: 1, explained: [0.5, 0.2] },
  { kind: 'sweep', t: 62, k: 3, silhouette: 0.2 }, { kind: 'sweep', t: 63, k: 2, silhouette: 0.4 }, { kind: 'sweep', t: 64, k: 3, silhouette: 0.3 },
  { kind: 'clusters', t: 65, k: 2, iteration: 0, labels: [0, 0, 1] },
  { kind: 'clusters', t: 66, k: 2, iteration: 1, labels: [0, 1, 1] },
  { kind: 'something new', t: 67 },
  { kind: 'done', t: 70, ok: true },
];

// the clips: each judged by its clean pass, one only read, every one under its set
const run = runAt(stream), { clips } = run;
assert.deepEqual(clips.name, ['a', 'b', 'c', 'd', 'e']);
assert.deepEqual(clips.status, [STATUS.kept, STATUS.mended, STATUS.flagged, STATUS.left, STATUS.read]);
assert.deepEqual(run.sets, ['hold', 'cmu']);
assert.deepEqual(clips.set, [0, 0, 1, 1, 1]);
assert.deepEqual(run.latest.slice(0, 2), [4, 3], 'the latest clip first');
assert.ok(run.poses.has(4));
assert.deepEqual(run.stages, [{ stage: 'clean', start: 0, end: 50, ms: 50, cached: undefined, done: undefined }]);

// the space: later passes move the points the first named; a clip not read is -1
assert.deepEqual(Array.from(run.points.coords), [0, 1, 1, 2, 2, 3]);
assert.deepEqual(Array.from(run.points.clip), [0, 1, -1]);
assert.deepEqual(Array.from(run.points.spans), [0, 1, 1, 2, 0, 1]);
assert.equal(run.points.iteration, 1);
assert.deepEqual(run.metrics.get('map explained').values, [0.7]);

// the phase keeps the clocks said once; the sweep keeps one entry per k, in order; k-means passes count changed labels
assert.deepEqual(Array.from(run.phase.clock), [0.5, 1]);
assert.deepEqual(Array.from(run.phase.phases), [0.4, 0.9].map(Math.fround));
assert.deepEqual(run.sweep.map((s) => [s.k, s.silhouette]), [[2, 0.4], [3, 0.3]]);
assert.deepEqual(run.metrics.get('labels changed').values, [1]);
assert.equal(run.done.ok, true);
assert.equal(run.events, stream.length, 'an unknown kind is counted and skipped');

// scrubbing: the run after n events is the same folded at once or one by one, and n is found by time
const half = runAt(stream, 9), step = createRun();
for (const e of stream.slice(0, 9)) apply(step, e);
assert.deepEqual(half.clips.status, step.clips.status);
assert.equal(half.points, null);
assert.equal(countAt(stream, 30), 5);
assert.equal(countAt(stream, -1), 0);
assert.equal(countAt(stream, 1e9), stream.length);

// a saved run reads back line by line
assert.deepEqual(parseLines(stream.map(toLine).join('')), stream);

// a run acted out on a corpus: every event of a known kind, in time order, the space and actions over every cycle
const corpus = syntheticCorpus(300, 3), events = reenact(corpus);
assert.ok(events.every((e) => e.kind in KINDS), 'only known kinds');
assert.ok(events.every((e, i) => !i || e.t >= events[i - 1].t), 'in time order');
const acted = runAt(events), n = corpus.cycles.features.length;
assert.equal(acted.points.coords.length, 2 * n);
assert.equal(acted.clusters.labels.length, n);
assert.equal(acted.clusters.iteration, null, 'the chosen clustering last');
assert.ok(acted.phase.agreement > 0.8, `phases agree once set (${acted.phase.agreement})`);
assert.equal(acted.clips.name.length, 300);
assert.ok(acted.clips.status.every((s) => s >= STATUS.kept) && acted.clips.status.includes(STATUS.mended), "every clip judged, some trimmed or repaired");
assert.ok(acted.actions.length >= 2 && acted.actions.every((a) => a.name && a.members > 0));
console.log('training: ok');

// the taxonomy over the space: each cycle and move as its moment's type, with why; moves folded as marks
const report = { built: 'now', clips: [{ name: 'a', set: 's', labels: [{ type: 'walk', source: 'metadata:take', confidence: 0.9 }, { type: 'mantle', source: 'detector:hands', confidence: 0.8, from: 2, to: 3, why: 'hand on a top' }] }], coverage: { gaps: ['flip'], agreement: {}, types: { walk: { clips: 1, metadata: 1, detector: 0, windows: 0 }, flip: { clips: 0 } } } };
const labels = labelsOf(report, ['a', 'a', 'zz'], [[0, 1], [2, 2.5], [0, 1]], ['a'], [[2, 3]]);
assert.deepEqual(labels.types.map((t) => t.id), ['walk', 'mantle']);
assert.deepEqual(labels.points, [0, 1, -1]); assert.deepEqual(labels.marks, [1]);
assert.equal(labels.why[1], 'detector, hands: hand on a top'); assert.equal(labels.why[2], 'not labelled');
assert.deepEqual(Object.keys(labels.coverage.types), ['walk']);
const marked = runAt([...stream.slice(0, 11), { kind: 'marks', t: 62, dims: 2, coords: [1, 1], kinds: ['mantle'], clips: ['a'], spans: [2, 3] }, { kind: 'labels', t: 63, ...labels }]);
assert.deepEqual(Array.from(marked.marks.clip), [0]); assert.deepEqual(Array.from(marked.labels.points), [0, 1, -1]);
console.log('training taxonomy: ok');

// a model build's and a learned network's runs: the model each trained, moves, order, levels, losses, networks, errors
const built = runAt([
  { kind: 'run', t: 0, id: 'build default', trains: 'build', sets: ['hold'], clips: 1, settings: { pipeline: { moves: { method: 'dct', settings: { degrees: 0.5 } } } } },
  { kind: 'moves', t: 1, method: 'dct', channels: 77, samples: 49, kinds: [{ kind: 'step', count: 3, numbers: 900, samples: 3773 }] },
  { kind: 'order', t: 2, method: 'coverage', tiers: { low: 1, medium: 2, high: 3 }, ranks: [2, 0, 1] },
  { kind: 'styles', t: 3, origin: [0, 0], styles: [{ id: 'Angry', direction: [1, 0] }] },
  { kind: 'tiers', t: 4, tiers: [{ tier: 'low', atoms: 1, cycles: 1, moves: 0, bytes: 10, gzip: 8 }], source: 100 },
]);
assert.equal(built.trains, 'build');
assert.equal(built.moves.kinds[0].numbers, 900);
assert.deepEqual(Array.from(built.order.ranks), [2, 0, 1]);
assert.deepEqual(built.styles, { origin: [0, 0], styles: [{ id: 'Angry', direction: [1, 0] }] });
assert.equal(built.tiers.source, 100);
assert.equal(createRun().trains, 'export', 'a run without a model trains the export');

const learned = runAt([
  { kind: 'run', t: 0, id: 'lmm', trains: 'learned' },
  { kind: 'learn', t: 1, of: 500, step: 0, train: 1, test: 1.2, feet: 2 },
  { kind: 'learn', t: 2, of: 500, step: 250, train: 0.5, feet: 1 },
  { kind: 'network', t: 3, name: 'decompressor', layers: [{ inputs: 11, outputs: 4, activation: 'linear' }], parameters: 48, bytes: { f32: 192, i8: 76 }, runtime: [] },
  { kind: 'network', t: 4, name: 'decompressor', layers: [], parameters: 1, bytes: { f32: 4, i8: 4 }, runtime: [] },
  { kind: 'joints', t: 5, names: ['Hips'], train: [3], held: [5] },
  { kind: 'held', t: 6, id: 'a', span: [0, 1], held: true, error: 4, fps: 24, original: [[0, 0, 0]], decoded: [[0, 0, 0]] },
]);
assert.equal(learned.trains, 'learned');
assert.deepEqual(learned.losses.steps, [0, 250]);
assert.deepEqual(learned.losses.series.get('train'), [1, 0.5]);
assert.deepEqual(learned.losses.series.get('test'), [1.2], 'a loss said once keeps its step');
assert.equal(learned.losses.of, 500);
assert.equal(learned.networks.length, 1, 'a network said again replaces itself');
assert.deepEqual(learned.joints.held, [5]);
assert.equal(learned.held[0].error, 4);
console.log('training runs by model: ok');

// search labels: each span by its long windows' best type, and where that agrees with the taxonomy
const windows = { dims: 2, step: 1, rows: [{ key: 'a', from: 0, to: 2 }, { key: 'a', from: 2, to: 4 }, { key: 'a', from: 0, to: 1 }], vectors: Int8Array.from([1, 0, 0, 1, 0, 1]) };
const vocabulary = { types: [{ id: 'walk', taxonomy: 'walk', vector: [1, 0] }, { id: 'jog', taxonomy: 'jog', vector: [0, 1] }, { id: 'punch', taxonomy: null, vector: [-1, 0] }] };
const tags = searchTags(windows, vocabulary, [{ key: 'a', span: [0.5, 1] }, { key: 'a', span: [3, 3.5] }, { key: 'b', span: [0, 1] }]);
assert.deepEqual(tags.map((t) => t?.tag ?? null), ['walk', 'jog', null], 'the long window over a span labels it, a short one does not');
const searched = searchLabels(tags, [], 0.5), taxonomy = { types: [{ id: 'walk' }, { id: 'run' }], points: [0, 1, 0], why: ['', '', ''], marks: [], markWhy: [] };
assert.deepEqual([...searched.points], [0, 1, -1]);
const agreed = agreement(taxonomy, searched);
assert.deepEqual([agreed.both, agreed.agree, [...agreed.disagree]], [2, 1, [0, 1, 0]]);
console.log('search labels and agreement: ok');
