// node src/motion/gym.test.mjs
import assert from 'node:assert/strict';
import { Gym, generate, tapeOf, compare, runUp, LEDGES, kindsOf, tagsOf, pick, wantOf } from './gym.js';
import { sceneLevel } from '../scenes/level.js';
import { pipelineOf } from './runtimes/pipeline.js';
import { modelPath } from './runtimes/node.mjs';
import { createDoc } from '../core/doc.js';
import { call } from '../core/commands.js';
import '../core/builtins.js';
import { presetLink, STANDARD_GYMS } from './preset-library.js';

// the ledge gym: 18 ledges from 0.5 to 2.2 m in 10 cm steps, each in its own lane, each at three speeds
const gym = Gym.schema.parse({ id: 'ledges', name: 'Ledges' }), { level, scenarios, settings } = generate(gym);
assert.deepEqual(settings, LEDGES);
assert.equal(level.boxes.length, 18);
assert.deepEqual(level.boxes.map((b) => b.height), Array.from({ length: 18 }, (_, i) => +(0.5 + i / 10).toFixed(1)));
assert.ok(level.boxes.every((b) => b.width === 2 && b.depth === 8 && b.z === 4 && b.tags.includes('mantle')));
assert.ok(level.boxes.slice(1).every((b, i) => b.x - level.boxes[i].x === 4));
assert.equal(level.boxes[0].x, -level.boxes[17].x);
assert.equal(scenarios.length, 54);
assert.equal(new Set(scenarios.map((s) => s.id)).size, 54);
assert.deepEqual([...new Set(scenarios.map((s) => s.legs[0][1][1]))], [1.5, 3.5, 6]);
// each starts in its ledge's lane, far enough back to reach its speed, and must end on top after a mantle
const sprint = scenarios.find((s) => s.id === 'ledge-1.2-6'), box = level.boxes.find((b) => b.height === 1.2);
assert.equal(sprint.start[0], box.x); assert.equal(sprint.start[2], -runUp(6));
assert.deepEqual(sprint.want, { moves: { 'step|onto|climb|mantle': 1 }, base: [1.15, 1.25] });
// settings change the gym: two speeds and three heights make six scenarios
assert.equal(generate({ ...gym, settings: { from: 1, to: 1.2, speeds: [2, 4] } }).scenarios.length, 6);
assert.throws(() => generate({ ...gym, generator: 'stairs' }), /no gym generator stairs/);

// a scenario's tape: its legs at 30 frames a second, intents as the contract has them
const tape = tapeOf(sprint);
assert.equal(tape.frames.length, Math.round(sprint.legs[0][0] * 30) + Math.round(LEDGES.settle * 30));
assert.deepEqual(tape.frames[0], [1 / 30, { velocity: [0, 6], style: { freerun: 1 } }]);
assert.deepEqual(tape.frames.at(-1)[1].velocity, [0, 0]);
// as the town world takes a level: a mantle tag allowing climbs onto and up
assert.deepEqual(sceneLevel(level).boxes[0].tags, { allow: ['onto', 'climb'] });
assert.equal(sceneLevel({ boxes: [{ ...box, tags: ['no-parkour'] }], start: [0, 0, 0] }).boxes[0].tags.parkour, false);

// two runs compared: each number's better side marked, ties and unjudged numbers unmarked
const run = (runtime, accel, base) => ({ at: '', runtime, scenarios: { [sprint.id]: { passed: accel < 12, problems: [], metrics: { accel, base, kept: 1 } } } });
const side = compare({ ...gym, scenarios: [sprint], results: { before: run('before', 20, 1.2), after: run('after', 9, 1.2) } }, ['before', 'after']);
assert.deepEqual(side.rows[0].metrics.accel, { values: [20, 9], better: 1 });
assert.equal(side.rows[0].metrics.kept.better, null);
assert.equal(side.rows[0].metrics.base.better, null);
assert.deepEqual(side.passed, [0, 1]); assert.deepEqual(side.wins, [0, 1]);

// scenarios picked by what they test, their tape and their verdict, and what each wants in words
const turn = { id: 'turn', name: 'turn', start: [0, 0, 0], legs: [[1, [0, 1.4], { freerun: 1 }]], taps: [[0.5, 'jump']], action: 'edges', want: { moves: { 'vault|gap': 1 }, x: [1, 2] }, checks: [{ id: 'commit' }] };
const picked = { ...gym, scenarios: [sprint, turn], results: { before: { scenarios: { [sprint.id]: { passed: false, problems: ['a', 'b'] }, turn: { passed: true, problems: [] } } }, new: { scenarios: { [sprint.id]: { passed: false, problems: ['a'] } } } } };
assert.deepEqual(kindsOf(turn), ['edges', 'vault', 'gap', 'commit']);
assert.deepEqual(tagsOf(turn), ['freerun', 'jump', 'walk']);
assert.deepEqual(pick(picked, { kind: 'mantle' }), [sprint.id]);
assert.deepEqual(pick(picked, { tag: 'sprint' }), [sprint.id]);
assert.deepEqual(pick(picked, { verdict: 'passing', runtime: 'before' }), ['turn']);
assert.deepEqual(pick(picked, { verdict: 'worse', runtime: 'before', than: 'new' }), [sprint.id], 'worse only where both ran');
assert.equal(wantOf(turn), 'vault or gap, ends at x 1 to 2 m, commit');
assert.equal(wantOf(sprint), 'step or onto or climb or mantle, ends at height 1.15 to 1.25 m');

// the standard gyms linked into a fresh project: read as the library's, its results kept as its own override
const project = createDoc(), ctx = { doc: project, selection: [] };
for (const id of ['feel', 'ledges']) project.set(['gyms', id], presetLink(Gym, id));
project.commit('link');
assert.equal(project.get(['gyms', 'feel']).scenarios.length, generate({ generator: 'feel' }).scenarios.length);
assert.deepEqual(STANDARD_GYMS, ['course', 'ledges', 'control', 'feel', 'interactions', 'walls']);
call(ctx, 'data.set', { path: 'gyms["feel"].results', value: { before: { at: '', runtime: 'before', scenarios: {} } } });
assert.deepEqual(Object.keys(project.stored.gyms.feel.override), ['results.before'], 'only the results are its own');
assert.deepEqual(project.get(['gyms', 'ledges']).results, {});

// a model file is named by its Pipeline datablock's id (the project's key), never a shared default
const everyday = pipelineOf({ pipelines: { everyday: { stages: {} } } }, 'everyday');
assert.equal(everyday.id, 'everyday'); assert.match(modelPath(everyday), /model-everyday\.bin$/);
assert.throws(() => modelPath({ stages: {} }), /datablock id/);

console.log('gym: all passed');
