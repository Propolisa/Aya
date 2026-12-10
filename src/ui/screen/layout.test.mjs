// node src/ui/screen/layout.test.mjs
import assert from 'node:assert/strict';
import { collapseToggle, instantiate, leaves, newAreaId, removeArea, repair, siblings, splitArea, swapAreas } from './layout.js';

const regionsOf = (editor) => (editor === 'browser' ? { toolbar: { shown: true, size: 200 }, sidebar: { shown: false, size: 280 } } : {});
const browse = instantiate({ dir: 'row', size: 66, children: [{ editor: 'browser', sidebar: true }, { editor: 'view3d' }] }, regionsOf);
assert.deepEqual(browse.tree, { dir: 'row', size: 66, children: [{ area: 'area1' }, { area: 'area2' }] });
assert.equal(browse.areas.area1.spaces.browser.sidebar.shown, true, 'a workspace shows the regions it names');
assert.equal(browse.areas.area1.spaces.browser.toolbar.size, 200, 'and the rest as the editor first shows them');

const split = splitArea(browse.tree, 'area2', 'area3', 'horizontal', 0.25);
assert.deepEqual(split.children[1], { dir: 'column', size: 25, children: [{ area: 'area2' }, { area: 'area3' }] });
assert.deepEqual(leaves(split), ['area1', 'area2', 'area3']);
assert.equal(splitArea(browse.tree, 'area1', 'area3', 'vertical', 0.001).children[0].size, 5, 'an edge stays off the area\'s border');

assert.ok(siblings(split, 'area2', 'area3') && siblings(split, 'area3', 'area2'), 'the two halves of a split share a whole edge');
assert.ok(!siblings(split, 'area1', 'area2'), 'an area beside part of another does not');
assert.deepEqual(removeArea(split, 'area3'), browse.tree, 'joining gives the split back');
assert.deepEqual(removeArea(split, 'area1'), split.children[1], 'the sibling subtree takes the whole split');
assert.deepEqual(leaves(swapAreas(split, 'area1', 'area3')), ['area3', 'area2', 'area1']);
assert.equal(newAreaId({ area1: {}, area3: {} }), 'area2');

const saved = JSON.parse(JSON.stringify({ ...browse, tree: split, areas: { ...browse.areas, area3: { editor: 'view3d' } } }));
assert.deepEqual(repair(saved).areas.area3, { editor: 'view3d', spaces: {}, settings: {} }, 'a saved layout is repaired by its schema');
assert.equal(repair({ ...saved, areas: { area1: saved.areas.area1 } }), null, 'a tree naming missing areas is dropped');
assert.equal(repair({ ...saved, tree: { dir: 'row', size: 50, children: [{ area: 'area1' }, { area: 'area1' }] } }), null, 'and one naming an area twice');
assert.equal(repair({ ...saved, maximized: { area: 'gone', full: false } }).maximized, null);
{
  const old = { ...saved, areas: { ...saved.areas, area3: { editor: 'played', spaces: { played: { sidebar: { shown: true } } }, settings: { played: { shows: 'clip' } } } } };
  assert.deepEqual(repair(old, { played: 'timeline' }).areas.area3, { editor: 'timeline', spaces: { timeline: { sidebar: { shown: true } } }, settings: { timeline: { shows: 'clip' } } }, 'a renamed editor keeps its area and settings');
}
assert.deepEqual(Object.keys(repair({ ...saved, tree: browse.tree }).areas), ['area1', 'area2'], 'areas off the tree are forgotten');
assert.equal(repair('nonsense'), null);
// an area folded to its header by the split that stacks it, and back to the height it had; one beside another stays
{
  const stacked = { dir: 'column', size: 70, children: [{ dir: 'row', size: 50, children: [{ area: 'a' }, { area: 'b' }] }, { area: 'c' }] };
  const folded = collapseToggle(stacked, 'c');
  assert.deepEqual([folded.size, folded.collapsed], [100, { child: 1, size: 70 }], 'the timeline under the view folds to its header');
  assert.deepEqual(collapseToggle(folded, 'c'), stacked, 'and opens to the height it had');
  assert.equal(collapseToggle(stacked, 'a').size, 0, 'an area in a row folds with its row');
  assert.equal(collapseToggle({ dir: 'row', size: 40, children: [{ area: 'a' }, { area: 'b' }] }, 'a').size, 40, 'side by side, nothing stacks it to fold');
}

console.log('layout: all passed');
