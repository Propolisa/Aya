// node src/motion/swimming.test.mjs: a swimmer keeps to where the World has room, in either handedness
import assert from 'node:assert/strict';
import { canonicalWorld, fromEngine } from './handedness.js';
import { fixtureModel } from './fixtures/model.mjs';
import { loadModel } from './model.js';
import { swimmingOf } from './swimming.js';
import { afloat } from './water.js';

const swimmer = swimmingOf(loadModel((await fixtureModel()).bytes), 1), rising = () => ({ ...afloat([1, 0, 0, 0], [1, 1, 0]), y: -1 });
// a cave to the engine's left: rock over -1.2 m and past 2 m that way
const cave = canonicalWorld({ ground: () => -9, room: ([x, y, z]) => [Math.max(x, -2), Math.min(y, -1.2), z] });
const state = rising(), from = fromEngine([-1.9, -1, 0]), gone = fromEngine([-0.5, 0, 0]), step = swimmer.within(state, from, gone, cave);
assert.ok(Math.abs(fromEngine([from[0] + step[0], 0, 0])[0] + 2) < 1e-9, 'stopped at the wall');
assert.equal(state.y, -1.2, 'and under the roof');
const open = rising(), free = swimmer.within(open, [0, -1, 0], [0.1, 0, 0.2], canonicalWorld({ ground: () => -9, room: (at) => at }));
assert.ok(Math.hypot(free[0] - 0.1, free[1] - 0.2) < 1e-9 && open.y === -1, 'where there is room it goes as it would');
console.log('swimming: ok');
