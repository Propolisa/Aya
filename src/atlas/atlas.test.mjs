// node src/atlas/atlas.test.mjs: where a model's atoms come from (written, read back, cut by tier, optional), the
// Atlas's summary of an export, and an action's coverage
import assert from 'node:assert/strict';
import { fixtureModel, source } from '../motion/fixtures/model.mjs';
import { readModel, loadModel, tierOf, writeModel, KIND, SOURCE_FIELDS } from '../motion/model.js';
import { methodFor } from '../motion/stages.js';
import '../motion/methods/analysis.js';
import { unpack } from '../training/pack.js';
import { atlasOf, clipFinder } from './summary.js';
import { libraryKey } from '../motions/clip-keys.js';
import { axisOf, coverage, missing, axesFor } from './coverage.js';

// every atom's source reads back: its clip and its span, a cycle one period from its start, a move around its flight
const corpus = methodFor({}, 'analysis')(source), { built, bytes } = await fixtureModel(), file = readModel(bytes), { clips } = file.header.sources;
const spans = file.arrays[file.header.sources.buffer];
assert.equal(spans.length, SOURCE_FIELDS * built.order.length);
built.order.forEach(({ kind, i }, a) => {
  const from = kind === KIND.cycle ? corpus.cycles[i] : corpus.moves[i], [c, t0, t1] = spans.subarray(SOURCE_FIELDS * a, SOURCE_FIELDS * a + SOURCE_FIELDS);
  assert.equal(clips[c], from.clip.name, `atom ${a}'s clip`);
  assert.ok(t1 > t0 && t0 > -1, `atom ${a}'s span ${t0} to ${t1}`);
  if (kind === KIND.cycle) assert.ok(Math.abs(t1 - t0 - from.period) < 1e-4, 'a cycle spans its period');
});
// each source clip's library key where the export says it: 100STYLE's by name, the others' only with their file
const exported = new Map(corpus.cycles.concat(corpus.moves).map((x) => [x.clip.name, x.clip]));
assert.deepEqual(file.header.sources.keys, clips.map((name) => libraryKey(exported.get(name))));
assert.ok(file.header.sources.keys.some((k) => k?.startsWith('100style/')), 'the fixture has 100STYLE clips, keyed');
assert.equal(libraryKey({ name: 'Aeroplane_FW' }), '100style/Aeroplane_FW.bvh');
assert.equal(libraryKey({ name: 'HOLD run_03', set: 'hold', file: 'run_03.bvh' }), 'hold/run_03.bvh');
assert.equal(libraryKey({ name: 'ABM 01_walk', set: 'abm' }), null, 'a name alone cannot give the file');

// the Atlas finds a clip by its key first: two clips of one name from two sets stay apart
const find = clipFinder([{ name: 'ABM walk', key: 'abm/D0429_walk.bvh' }, { name: 'ABM walk', key: 'abmlegs/D0429_walk.bvh' }, { name: 'Old_FW', key: null }]);
assert.equal(find('abm/D0429_walk.bvh', 'ABM walk'), 0);
assert.equal(find('abmlegs/D0429_walk.bvh', 'ABM walk'), 1);
assert.equal(find(null, 'Old_FW'), 2, 'a clip without a key by its name');
assert.equal(find('100style/Old_FW.bvh', 'Old_FW'), 2, 'and one the other side has no key for');

// a tier keeps its atoms' sources, and a model from before sources still loads
const low = tierOf(file, 'low');
assert.equal(low.arrays.sources.length, SOURCE_FIELDS * file.header.atoms.tiers.low);
assert.deepEqual(Array.from(low.arrays.sources), Array.from(spans.subarray(0, low.arrays.sources.length)));
const { sources, ...older } = file.header, { sources: _, ...olderArrays } = file.arrays;
assert.equal(loadModel(writeModel(older, olderArrays)).cycles.count, loadModel(bytes).cycles.count);

// the summary: a clip's measure is the mean over its cycles or moves, null where it has none
const x = unpack(source), summary = atlasOf({ ...x, dots: x.parts.slice(0, 3).map((p, k) => ({ map: [k, -k], clip: p.clip })) });
assert.equal(summary.clips.length, x.clips.length);
assert.deepEqual(summary.clips.map((c) => c.key), x.clips.map(libraryKey), "the summary keeps each clip's library key");
assert.deepEqual(summary.dots.x, [0, 1, 2]);
const walker = x.parts[0].clip, c = summary.clips.findIndex((cl) => cl.name === walker), own = x.parts.filter((p) => p.clip === walker);
assert.ok(Math.abs(summary.measures['mean forward'][c] - own.reduce((a, p) => a + p.mean[0], 0) / own.length) < 1e-3);
const jumper = x.events[0].clip, j = summary.clips.findIndex((cl) => cl.name === jumper), jumps = x.events.filter((e) => e.clip === jumper);
assert.ok(Math.abs(summary.measures.rise[j] - jumps.reduce((a, e) => a + e.rise, 0) / jumps.length) < 1e-3);
assert.equal(summary.measures.rise[summary.clips.findIndex((cl) => !x.events.some((e) => e.clip === cl.name))], null, 'no moves, no rise');

// coverage: round edges over the values, the empty bins as gaps, those inside the recorded ones listed first
assert.deepEqual(axisOf([0.3, 1.7]).edges, [0, 0.5, 1, 1.5, 2]);
const grid = Array.from({ length: 25 }, (_, k) => ({ x: (k % 5) + 0.5, y: Math.floor(k / 5) + 0.5 })), cov = coverage(grid.filter((_, k) => k !== 12));
assert.deepEqual(cov.gaps, [{ i: 2, j: 2, near: 4 }], 'the hole in the middle');
const labels = { a: 'Speed', b: 'Height' };
assert.match(missing(cov, ['a', 'b'], (id) => labels[id])[0], /^Height .* at Speed /);
assert.deepEqual(axesFor({ axes: { height: 'rise' } }, { rise: [1], entry: [1], period: [null] }, [0]), ['rise', 'entry'], "the action's own axes first");

console.log('atlas: all passed');
