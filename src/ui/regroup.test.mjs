// node src/ui/regroup.test.mjs: items moved between groups, into a new one and within their own; groups split and
// merged; empty groups dropped
import assert from 'node:assert/strict';
import { moveItem, splitGroup, mergeGroups, placeOf } from './regroup.js';

const groups = [{ name: 'a', items: [1, 2] }, { name: 'b', items: [3] }];
const items = (gs) => gs.map((g) => g.items);
assert.deepEqual(items(moveItem(groups, 3, 0, 1)), [[1, 3, 2]]);
assert.deepEqual(items(moveItem(groups, 1, 0, 2)), [[2, 1], [3]]);
assert.deepEqual(moveItem(groups, 2, 2, 0, { name: 'new' }).map((g) => [g.name, g.items]), [['a', [1]], ['b', [3]], ['new', [2]]]);
assert.deepEqual(items(splitGroup(groups, 0, 1)), [[1], [2], [3]]);
assert.deepEqual(items(mergeGroups(groups, 1, 0)), [[3, 1, 2]]);
assert.deepEqual(placeOf(groups, 3), { group: 1, at: 0 });
assert.deepEqual(items(groups), [[1, 2], [3]], 'the groups given are left as they were');
console.log('regroup: ok');
