// node src/motion/metrics.test.mjs
import assert from 'node:assert/strict';
import { measure, problems, courseSummary, courseProblems, LIMITS } from './metrics.js';
import { levelWorld } from '../engines/babylon/index.js';

const FPS = 30, NAMES = ['Hips', 'Head', 'LeftAnkle', 'LeftToe', 'RightAnkle', 'RightToe', 'LeftWrist', 'RightWrist'];
const REST = [[0, 1, 0], [0, 1.6, 0], [-0.1, 0.1, 0], [-0.1, 0, 0.15], [0.1, 0.1, 0], [0.1, 0, 0.15], [-0.3, 1, 0], [0.3, 1, 0]];
const DOWN = { LeftAnkle: 1, LeftToe: 1, RightAnkle: 1, RightToe: 1 };
// a body standing at `at` each frame, both feet down unless `frame` changes it
const track = (n, at, frame = () => ({})) => ({
  names: NAMES, parents: [-1, 0, 0, 2, 0, 4, 0, 0],
  frames: Array.from({ length: n }, (_, i) => {
    const p = at(i), f = { dt: 1 / FPS, at: p, base: 0, contact: { ...DOWN }, move: null, joints: REST.map((r) => [r[0] + p[0], r[1] + p[1], r[2] + p[2]]) };
    return Object.assign(f, frame(i, f));
  }),
});

// a still body standing clear has nothing to show; one sliding a planted foot shows it, as a player would see it
const still = track(60, () => [0, 0, 0]);
assert.deepEqual(problems(measure(still)), []);
const sliding = track(60, () => [0, 0, 0], (i, f) => { f.joints[2][2] += 0.01 * i; f.joints[3][2] += 0.01 * i; });
assert.match(problems(measure(sliding)).join(), /left foot slides 0.3 m\/s/);
// a move entered at 3 m/s that falls to 1.5 m/s hesitates; a limit under half its speed lets it pass
let z = 0; const slowed = track(40, (i) => [0, 0, (z += (i < 20 ? 3 : 1.5) / FPS)], (i) => (i >= 20 ? { move: { kind: 'onto', clip: 'a' } } : {}));
assert.match(problems(measure(slowed)).join(), /hesitation entering onto a/);
assert.doesNotMatch(problems(measure(slowed, { ...LIMITS, hesitation: 0.4 })).join(), /hesitation/);
// the body standing in a box shows it once the world is given
const boxed = { boxes: [{ name: 'crate', x: 0, z: 0, width: 1, depth: 1, height: 0.5 }] };
assert.deepEqual(problems(measure(still)), []);
assert.match(problems(measure(still, LIMITS, await levelWorld(boxed))).join(), /cm into crate/);

// the course's checks: the moves played, where it ends, standing upright
const mantle = track(30, (i) => [0, i >= 20 ? 1.2 : 0, 0], (i, f) => ({ base: i >= 20 ? 1.2 : 0, move: i >= 10 && i < 20 ? { kind: 'climb', clip: 'c' } : null }));
const got = courseSummary(mantle);
assert.deepEqual(got.moves, [['climb', 'c']]); assert.equal(got.base, 1.2); assert.equal(got.top, 1.2);
assert.deepEqual(courseProblems(got, { moves: { 'onto|climb': 1 }, base: [1.15, 1.25] }), []);
assert.deepEqual(courseProblems(got, { moves: { vault: 1 }, base: [0.4, 0.6] }), ['vault 0 of 1', 'base 1.20 not in 0.4 to 0.6']);
assert.deepEqual(courseProblems(got, { none: true }), ['moves played: climb']);
console.log('metrics: all passed');
