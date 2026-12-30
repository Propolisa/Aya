// node src/core/library.test.mjs: linked datablocks read as their library with a sparse override; edits record it,
// undo walks it back, Reset to Library and Make Local clear it, and a library's change reaches what links it; a named
// list is overridden item by item, its items added, removed and reordered by name, merged with its library's later
// changes, its conflicts reported; a whole list resets to its library, a removed library item comes back, unused
// overrides clear. A list whose items no names tell apart needs a local copy to change
import assert from 'node:assert/strict';
import { z } from 'zod';
import { defineType, createDoc } from './doc.js';
import { call, commands } from './commands.js';
import { NeedsLocalCopy, conflictsAt, defineLibrary, libraryReset, libraryValueAt, localItemAt, overriddenAt, perItem, removedAt, unusedAt } from './library.js';
import { formatPath, parsePath } from './paths.js';
import './builtins.js';

defineType({ name: 'Walker', collection: 'walkers', describe: 'A test datablock', schema: z.object({
  speed: z.number().default(1),
  skeleton: z.string().default(''),
  rules: z.array(z.string()).default([]),
  layers: z.array(z.object({ name: z.string(), weight: z.number().default(1), settings: z.record(z.string(), z.unknown()).default({}) })).default([]),
}) });
const shelf = (layers, speed = 1.4) => defineLibrary({ name: 'shelf', label: 'Shelf', block: (c, id) => (c === 'walkers' && id === 'hiker' ? { speed, rules: ['step', 'drop'], layers } : undefined), ids: () => ['hiker'] });
shelf([{ name: 'Lean', weight: 1, settings: { turn: 0.9 } }, { name: 'Feet', weight: 0.5 }]);

const doc = createDoc(), ctx = { doc, selection: [] }, run = (name, input) => call(ctx, name, input);
const at = (path) => parsePath(path), override = () => doc.stored.walkers.hiker.override;
let heard = 0; doc.subscribe(() => heard++);

// resolution: the library's values, the type's defaults, the project's id; stored as the link alone
run('data.link', { collection: 'walkers', from: 'hiker', library: 'shelf' });
assert.deepEqual(doc.stored.walkers.hiker, { id: 'hiker', link: { library: 'shelf', id: 'hiker', base: { speed: 1.4, rules: ['step', 'drop'], layers: doc.stored.walkers.hiker.link.base.layers } }, override: {} }, 'a fresh link stores no edits, and the values it took in');
assert.equal(doc.get(['walkers', 'hiker', 'speed']), 1.4);
assert.equal(doc.get(['walkers', 'hiker', 'skeleton']), '', 'the type fills what the library leaves out');
assert.equal(doc.get(['walkers', 'hiker', 'name']), 'hiker');
assert.deepEqual([doc.get(['walkers', 'hiker', 'link', 'library']), doc.get(['walkers', 'hiker', 'link', 'id'])], ['shelf', 'hiker']);
assert.throws(() => run('data.link', { collection: 'walkers', from: 'nobody', id: 'x', library: 'shelf' }), /shelf has no walkers\["nobody"\]/);

// an edit records an override at its path only, a list's item by its name
run('data.set', { path: 'walkers["hiker"].layers[1].weight', value: 0.8 });
run('data.set', { path: 'walkers["hiker"].skeleton', value: 'xbot' });
assert.deepEqual(override(), { 'layers["Feet"].weight': 0.8, skeleton: 'xbot' });
assert.equal(doc.get(['walkers', 'hiker', 'layers', 1, 'weight']), 0.8);
assert.ok(overriddenAt(doc.data, at('walkers["hiker"].layers[1].weight')) && overriddenAt(doc.data, at('walkers["hiker"].skeleton')));
assert.ok(!overriddenAt(doc.data, at('walkers["hiker"].layers[0].weight')) && !overriddenAt(doc.data, at('walkers["hiker"].speed')), 'what the library gives is not marked');
// a list of ids (the rules followed) is toggles, not structure: one left out is an override that resets back
const rulesAt = () => doc.get(['walkers', 'hiker', 'rules']);
run('data.set', { path: 'walkers["hiker"].rules', value: ['drop'] });
assert.deepEqual([rulesAt(), override().rules], [['drop'], { removed: ['step'] }], 'a rule left out needs no local copy');
run('data.override_reset', { path: 'walkers["hiker"].rules' });
assert.deepEqual([rulesAt(), override()], [['step', 'drop'], { 'layers["Feet"].weight': 0.8, skeleton: 'xbot' }], 'and Reset follows it again');
doc.undo(); doc.undo();

// undo walks the overrides back one edit at a time, redo brings them again
doc.undo(); assert.deepEqual(override(), { 'layers["Feet"].weight': 0.8 });
doc.undo(); assert.deepEqual(override(), {});
doc.redo(); doc.redo(); assert.deepEqual(override(), { 'layers["Feet"].weight': 0.8, skeleton: 'xbot' });

// Reset to Library sets a field to the library's value, which drops its override
assert.equal(libraryValueAt(doc.data, at('walkers["hiker"].layers[1].weight')), 0.5);
run('data.set', { path: 'walkers["hiker"].layers[1].weight', value: libraryValueAt(doc.data, at('walkers["hiker"].layers[1].weight')) });
assert.deepEqual(override(), { skeleton: 'xbot' }, 'a value set back to the library\'s is no override');
run('data.set', { path: 'walkers["hiker"].layers[1].weight', value: 0.8 });

// a library's change is offered, never taken unasked: taken in, its override is kept on the item of that name wherever
// it moved
heard = 0;
shelf([{ name: 'Brace', weight: 1 }, { name: 'Lean', weight: 1, settings: { turn: 0.7 } }, { name: 'Feet', weight: 0.5 }], 1.6);
assert.ok(heard > 0, 'readers hear of it');
assert.equal(doc.get(['walkers', 'hiker', 'speed']), 1.4, 'the link plays what it took in');
const offered = run('data.upstream', { path: 'walkers["hiker"]' });
assert.ok(offered.clean && offered.changes.some((c) => c.path === 'speed'), 'and is offered the change, which reconciles on its own');
run('data.reconcile', { path: 'walkers["hiker"]' });
assert.equal(run('data.upstream', { path: 'walkers["hiker"]' }), null, 'taken, nothing more is offered');
assert.equal(doc.get(['walkers', 'hiker', 'speed']), 1.6);
assert.deepEqual(doc.get(['walkers', 'hiker', 'layers']).map((l) => [l.name, l.weight, l.settings.turn]), [['Brace', 1, undefined], ['Lean', 1, 0.7], ['Feet', 0.8, undefined]]);
assert.ok(overriddenAt(doc.data, at('walkers["hiker"].layers[2].weight')));
assert.equal(doc.get(['walkers', 'hiker', 'skeleton']), 'xbot');

// the stored form loads back as it was; a link its library lacks is reported
const again = createDoc(), problems = again.load({ walkers: { hiker: structuredClone(doc.stored.walkers.hiker), ghost: { link: { library: 'shelf', id: 'ghost' } } } });
assert.deepEqual(again.get(['walkers', 'hiker']), doc.get(['walkers', 'hiker']));
assert.deepEqual(problems, ['walkers["ghost"]: shelf has no walkers["ghost"] to link']);

// a collection set (a delete beside it) keeps the link and its override
run('data.new', { collection: 'walkers', id: 'local' });
run('data.remove', { path: 'walkers["local"]' });
assert.deepEqual(doc.stored.walkers.hiker.override, { 'layers["Feet"].weight': 0.8, skeleton: 'xbot' });

// Make Local: a plain copy of what it reads, which the library no longer reaches
const { link, ...local } = doc.get(['walkers', 'hiker']);
run('data.make_local', { path: 'walkers["hiker"]' });
assert.deepEqual(doc.stored.walkers.hiker, local);
shelf([], 2);
assert.equal(doc.get(['walkers', 'hiker', 'speed']), 1.6, 'a local datablock keeps its values');
doc.undo(); assert.equal(doc.get(['walkers', 'hiker', 'speed']), 1.6, 'undo links it again, as it took it in');

// ---- a named list's changes: added after a neighbour, removed by name, a local order, fields as now
const item = (name, weight = 1) => ({ name, weight, settings: {} });
shelf([item('Lean'), item('Feet', 0.5), item('Head')]);
run('data.link', { collection: 'walkers', from: 'hiker', id: 'trail', library: 'shelf' });
const trail = 'walkers["trail"].layers', names = () => doc.get(['walkers', 'trail', 'layers']).map((l) => l.name);
const changes = () => doc.stored.walkers.trail.override, setList = (f) => run('data.set', { path: trail, value: f(doc.get(at(trail))) });
setList((l) => [...l, item('Grip', 0.3)]);
assert.deepEqual(changes().layers, { added: [{ after: 'Head', item: item('Grip', 0.3) }] }, 'a link adds an item to a named list, by its neighbour');
setList(([lean, feet, head, grip]) => [head, lean, feet, grip]);
assert.deepEqual(names(), ['Head', 'Lean', 'Feet', 'Grip'], 'and reorders its items');
shelf([item('Lean'), item('Feet', 0.5), item('Head'), item('Hands')]);
run('data.reconcile', { path: 'walkers["trail"]' });
assert.deepEqual(names(), ['Head', 'Lean', 'Feet', 'Grip', 'Hands'], "and still takes the library's own new items");
shelf([item('Lean'), item('Feet', 0.5), item('Head')]);
run('data.reconcile', { path: 'walkers["trail"]' });
const legacy = { added: [{ after: 'Lean', item: item('Grip', 0.3) }], removed: ['Feet'], order: ['Head', 'Lean'] };
assert.equal(doc.receive('walkers', 'trail', { link: { library: 'shelf', id: 'hiker' }, override: { layers: legacy } }), null);
assert.deepEqual(names(), ['Head', 'Lean', 'Grip']);
run('data.set', { path: `${trail}[1].weight`, value: 0.7 });
assert.equal(changes()['layers["Lean"].weight'], 0.7, "a library item's field by its name, wherever it is");
assert.deepEqual(changes().layers, legacy, 'the list changes stay');
run('data.set', { path: `${trail}[2].weight`, value: 0.4 }); run('data.set', { path: `${trail}[2].weight`, value: 0.3 });
assert.deepEqual(changes().layers, legacy, "an added item's values stay editable");
setList((l) => [...l, item('Toe')]);
assert.deepEqual(names(), ['Head', 'Lean', 'Grip', 'Toe'], 'and its list too');
setList((l) => l.filter((x) => x.name !== 'Toe'));
assert.deepEqual(localItemAt(doc.data, at(`${trail}[2].weight`)), at(`${trail}[2]`), 'the added item is local');
assert.ok(!localItemAt(doc.data, at(`${trail}[1].weight`)) && !overriddenAt(doc.data, at(`${trail}[0].weight`)), "the library's items are not");

// the library's later changes, taken in, merge with the project's: a new item keeps its library place, a changed one its
// new values, the local order rearranges the items it names, the local item stays after its neighbour
shelf([item('Lean'), item('Toes'), item('Feet', 0.5), item('Head', 0.9)]);
run('data.reconcile', { path: 'walkers["trail"]' });
assert.deepEqual(doc.get(at(trail)).map((l) => [l.name, l.weight]), [['Head', 0.9], ['Toes', 1], ['Lean', 0.7], ['Grip', 0.3]]);
assert.deepEqual(conflictsAt(doc.data, at('walkers["trail"]')), []);

// conflicts: an overridden item the library removed is kept unused, a local item whose neighbour went goes at the end,
// one whose name the library now uses too is renamed; each reported, none lost
shelf([item('Toes'), item('Head', 0.9), item('Grip', 0.8)]);
assert.deepEqual(run('data.upstream', { path: 'walkers["trail"]' }).conflicts.map((c) => c.kind), ['gone', 'list', 'list'], 'offered with its conflicts');
run('data.reconcile', { path: 'walkers["trail"]' });
assert.deepEqual(doc.get(at(trail)).map((l) => [l.name, l.weight]), [['Toes', 1], ['Head', 0.9], ['Grip', 0.8], ['Grip.001', 0.3]]);
assert.deepEqual(conflictsAt(doc.data, at('walkers["trail"]')), [
  'layers["Grip"] is local, and its library now has one of that name: the local one is renamed Grip.001',
  'layers["Grip"] followed Lean, which its library no longer has: it is placed at the end']);
assert.deepEqual(unusedAt(doc.data, at('walkers["trail"]')), { 'layers["Lean"].weight': 0.7 });
const reloaded = createDoc();
assert.equal(reloaded.load({ walkers: { trail: structuredClone(doc.stored.walkers.trail) } }).length, 1, 'a loaded project reports them');
run('data.set', { path: 'walkers["trail"].speed', value: 3 });
assert.deepEqual(changes().layers, { added: [{ after: 'Grip', item: item('Grip.001', 0.3) }] }, 'an edit keeps the renamed item local');
assert.equal(changes()['layers["Lean"].weight'], 0.7, 'and the unused override');
assert.deepEqual(conflictsAt(doc.data, at('walkers["trail"]')), []);
shelf([item('Lean'), item('Head')]);
run('data.reconcile', { path: 'walkers["trail"]' });
assert.deepEqual(doc.get(at(trail)).map((l) => [l.name, l.weight]), [['Lean', 0.7], ['Head', 1], ['Grip.001', 0.3]], 'which applies again when its item is back');

// Reset to Library: a local item leaves its list, one step to undo
const reset = libraryReset(doc.data, at(`${trail}[2].weight`));
run('data.set', { path: formatPath(reset.keys), value: reset.value });
assert.deepEqual(names(), ['Lean', 'Head']);
assert.equal(changes().layers?.added, undefined);
doc.undo(); assert.deepEqual(names(), ['Lean', 'Head', 'Grip.001']);

// ---- a whole list reset, a removed library item restored, unused overrides cleared: each one step to undo
shelf([item('Lean'), item('Feet', 0.5), item('Head')]);
doc.receive('walkers', 'loop', { link: { library: 'shelf', id: 'hiker' }, override: { layers: { added: [{ after: 'Lean', item: item('Grip', 0.3) }], removed: ['Feet'], order: ['Head', 'Lean'] } } });
const loop = 'walkers["loop"].layers', loopNames = () => doc.get(at(loop)).map((l) => l.name), loopOverride = () => doc.stored.walkers.loop.override;
run('data.set', { path: `${loop}[1].weight`, value: 0.7 });
run('data.set', { path: 'walkers["loop"].speed', value: 2 });
assert.deepEqual(removedAt(doc.data, at(loop)), ['Feet']);

run('data.override_restore', { path: `${loop}["Feet"]` });
assert.deepEqual(loopNames(), ['Head', 'Feet', 'Lean', 'Grip'], 'a restored item comes back in its library place');
assert.deepEqual(removedAt(doc.data, at(loop)), []);
doc.undo(); assert.deepEqual(loopNames(), ['Head', 'Lean', 'Grip']);
assert.throws(() => run('data.override_restore', { path: `${loop}["Head"]` }), /keeps that library item/);

const resetList = commands.get('data.override_reset');
assert.match(resetList.confirm(ctx, { path: loop }), /removes Grip/, 'it asks first when a local item goes');
assert.equal(resetList.confirm(ctx, { path: 'walkers["loop"].speed' }), '', 'and not otherwise');
run('data.override_reset', { path: loop });
assert.deepEqual(loopNames(), ['Lean', 'Feet', 'Head']);
assert.deepEqual(loopOverride(), { speed: 2 }, "the list's added, removed and order ops and its items' overrides go, the rest stays");
doc.undo(); assert.deepEqual(loopNames(), ['Head', 'Lean', 'Grip']);
assert.equal(doc.get(at(`${loop}[1].weight`)), 0.7);
assert.throws(() => run('data.override_reset', { path: 'walkers["loop"].skeleton' }), /nothing here differs/);

shelf([item('Feet', 0.5), item('Head')]);
run('data.reconcile', { path: 'walkers["loop"]' });
assert.deepEqual(unusedAt(doc.data, at('walkers["loop"]')), { 'layers["Lean"].weight': 0.7 }, 'an override on an item the library removed is unused');
run('data.override_reset', { path: 'walkers["loop"].layers["Lean"].weight' });
assert.deepEqual(unusedAt(doc.data, at('walkers["loop"]')), {}, 'Reset to Library at its path clears it');
assert.deepEqual(loopNames(), ['Head', 'Grip']);
doc.undo(); assert.deepEqual(unusedAt(doc.data, at('walkers["loop"]')), { 'layers["Lean"].weight': 0.7 });
run('data.override_clear_unused', { path: 'walkers["loop"]' });
assert.deepEqual(unusedAt(doc.data, at('walkers["loop"]')), {});
assert.equal(loopOverride().speed, 2, 'the others stay');
doc.undo(); assert.deepEqual(unusedAt(doc.data, at('walkers["loop"]')), { 'layers["Lean"].weight': 0.7 });
assert.throws(() => run('data.override_clear_unused', { path: 'walkers["hiker"]' }), /no unused overrides/);

// ---- a whole list stored before lists of ids were named becomes their changes when it loads, against the library now:
// items it adds stay added, its order stays, the library's items it lacks stay (the library may have gained them since)
const rack = (rules) => defineLibrary({ name: 'rack', label: 'Rack', block: (c, id) => (c === 'walkers' && id === 'walker' ? { rules } : undefined), ids: () => ['walker'] });
rack(['vault', 'touch', 'high-five', 'carry', 'pick', 'put']);
const frozen = { id: 'walker', link: { library: 'rack', id: 'walker' }, override: { rules: ['vault', 'touch', 'carry', 'put', 'high-five', 'wave'], speed: 2 } };
const loaded = createDoc();
assert.deepEqual(loaded.load({ walkers: { walker: frozen } }), []);
assert.deepEqual(loaded.stored.walkers.walker.override, { rules: { added: [{ after: 'high-five', item: 'wave' }], order: ['vault', 'touch', 'carry', 'put', 'high-five'] }, speed: 2 });
assert.deepEqual(loaded.get(['walkers', 'walker', 'rules']), ['vault', 'touch', 'carry', 'put', 'pick', 'high-five', 'wave'], 'pick is back, in its library slot among the reordered');
rack(['vault', 'touch', 'high-five', 'carry', 'pick', 'put', 'sneak']);
assert.ok(loaded.get(['walkers', 'walker', 'rules']).includes('sneak'), "the library's later items reach it");
assert.deepEqual(perItem({ rules: ['a', 'b'] }, { rules: ['b', 'a'], 'ui.at': [1, 2] }), { rules: { order: ['b', 'a'] }, 'ui.at': [1, 2] }, 'a list that is not named stays whole');
assert.deepEqual(perItem({ rules: ['a', 'b'] }, { rules: ['a'] }), {}, 'a list that only lacks library items is no override');

// ---- Make Local Copy: a named copy the project owns, its users pointed at it, the linked one untouched; the edit that
// needed it then applies to the copy, as one step
defineType({ name: 'Team', collection: 'teams', describe: 'A test datablock naming a walker', schema: z.object({ lead: z.string().default('').meta({ ref: 'walkers' }) }) });
shelf([item('Lean'), item('Head')]);
const copying = createDoc(), crun = (name, input) => call({ doc: copying, selection: [], ui: { active: { walkers: 'hiker' } } }, name, input);
copying.load({ walkers: { hiker: { link: { library: 'shelf', id: 'hiker' }, override: { speed: 3 } } }, teams: { red: { lead: 'hiker' } } });
// (items whose names no longer tell them apart: nothing says which are the library's)
const grow = { command: 'data.set', input: { path: 'walkers["hiker"].layers', value: [item('Lean'), item('Head'), item('Head')] } };
assert.throws(() => crun(grow.command, grow.input), /walkers\["hiker"\] is linked .* needs a local copy \(data\.make_local_copy\)/);
assert.equal(crun('data.make_local_copy', { path: 'walkers["hiker"]', then: grow }), 'walkers["hiker-copy"]', 'its id prefilled from the linked one');
assert.deepEqual(copying.get(['walkers', 'hiker-copy', 'layers']).map((l) => l.name), ['Lean', 'Head', 'Head'], 'the edit applies to the copy');
assert.equal(copying.get(['walkers', 'hiker-copy', 'speed']), 3, 'with the overrides it had');
assert.equal(copying.stored.walkers['hiker-copy'].link, undefined);
assert.deepEqual(copying.stored.walkers.hiker, { id: 'hiker', link: { library: 'shelf', id: 'hiker' }, override: { speed: 3 } }, 'the linked one stays');
assert.equal(copying.get(['teams', 'red', 'lead']), 'hiker-copy', 'its users use the copy');
copying.undo();
assert.ok(!copying.get(['walkers', 'hiker-copy']) && copying.get(['teams', 'red', 'lead']) === 'hiker', 'one step to undo');
crun('data.make_local_copy', { path: 'walkers["hiker"]', id: 'mine' });
assert.ok(copying.get(['walkers', 'mine']) && !copying.get(['walkers', 'mine', 'link']), 'a copy named as asked');
assert.throws(() => crun('data.make_local_copy', { path: 'walkers["mine"]' }), /is not linked/);
// ---- a value both changed: offered as a conflict, kept as the project has it, or taken as the library has it
const bench = (speed, reach) => defineLibrary({ name: 'bench', label: 'Bench', block: (c) => (c === 'walkers' ? { speed, layers: [{ name: 'Lean', weight: reach }] } : undefined), ids: () => ['sitter'] });
bench(1, 0.5);
const both = createDoc(), brun = (name, input) => call({ doc: both, selection: [] }, name, input), sitter = 'walkers["sitter"]';
brun('data.link', { collection: 'walkers', from: 'sitter', library: 'bench' });
brun('data.set', { path: `${sitter}.layers[0].weight`, value: 0.9 });
bench(2, 0.7);
const offer = brun('data.upstream', { path: sitter });
assert.deepEqual([offer.clean, offer.conflicts], [false, [{ path: 'layers["Lean"].weight', kind: 'both', mine: 0.9, theirs: 0.7 }]], 'a value both changed is a conflict');
brun('data.reconcile', { path: sitter });
assert.deepEqual([both.get(['walkers', 'sitter', 'speed']), both.get(['walkers', 'sitter', 'layers', 0, 'weight'])], [2, 0.9], 'kept as the project has it, the rest taken');
both.undo(); assert.equal(both.get(['walkers', 'sitter', 'speed']), 1, 'one step to undo');
brun('data.reconcile', { path: sitter, theirs: ['layers["Lean"].weight'] });
assert.deepEqual([both.get(['walkers', 'sitter', 'speed']), both.get(['walkers', 'sitter', 'layers', 0, 'weight'])], [2, 0.7], "or taken as the library's");

console.log('library: all passed');

// an override is only ever what the project set: rehydrated defaults and a field a schema gains later write none, and
// a stored override that changes nothing its library gives is dropped on load, real edits kept
defineType({ name: 'Grower', collection: 'growers', describe: 'A test datablock that gained a field', schema: z.object({
  speed: z.number().default(1), grip: z.number().default(0.5), settings: z.record(z.string(), z.unknown()).default({}),
}), settle: (b) => ({ ...b, settings: { reach: 2, ...b.settings } }) });
defineLibrary({ name: 'garden', label: 'Garden', block: (c) => (c === 'growers' ? { speed: 3, settings: { reach: 4 } } : undefined), ids: () => ['vine'] });
const grown = createDoc();
grown.load({ growers: { vine: { link: { library: 'garden', id: 'vine' } } } });
grown.set(['growers', 'vine'], structuredClone(grown.data.growers.vine));
assert.deepEqual(grown.stored.growers.vine.override, {}, 'a rehydrated datablock saved back writes no override');
grown.set(['growers', 'vine', 'speed'], 5);
assert.deepEqual(grown.stored.growers.vine.override, { speed: 5 }, 'a field the schema gained (grip) is no override');
grown.load({ growers: { vine: { link: { library: 'garden', id: 'vine' }, override: { speed: 3, grip: 0.5, 'settings.reach': 4, 'settings.span': 1, settings: { reach: 4 }, name: 'vine' } } } });
assert.deepEqual(grown.stored.growers.vine.override, { 'settings.span': 1 }, 'what equals the library, its defaults filled, is dropped on load');
grown.load({ growers: { vine: { link: { library: 'garden', id: 'vine' }, override: { 'settings.reach': 2 } } } });
assert.deepEqual(grown.stored.growers.vine.override, { 'settings.reach': 2 }, 'a value that only equals a default the library sets otherwise is kept');
console.log('library defaults: all passed');

// ---- two libraries each naming their own "fire": each link reads its own, the second under a free id
defineType({ name: 'Move', collection: 'moves', describe: 'A test move', schema: z.object({ speed: z.number().default(1) }) });
defineType({ name: 'Kit', collection: 'kits', describe: 'A test kit', schema: z.object({ moves: z.array(z.string().meta({ ref: 'moves' })).default([]) }) });
const team = (name, speed, moves = ['fire', 'aim']) => defineLibrary({ name, label: name, block: (c, id) => (c === 'kits' && id === 'set' ? { moves } : c === 'moves' && moves.includes(id) ? { speed: id === 'aim' ? 1 : speed } : undefined), ids: (c) => (c === 'kits' ? ['set'] : moves) });
team('archery', 2); team('combat', 3);
const mixed = createDoc(), mrun = (name, input) => call({ doc: mixed, selection: [] }, name, input);
mrun('data.link', { collection: 'kits', from: 'set', id: 'bow', library: 'archery' });
mrun('data.link', { collection: 'kits', from: 'set', id: 'sword', library: 'combat' });
assert.deepEqual(mixed.get(['kits', 'bow', 'moves']), ['fire', 'aim']);
assert.deepEqual(mixed.get(['kits', 'sword', 'moves']), ['fire.001', 'aim'], "the second library's fire under a free id, the same aim shared");
assert.deepEqual([mixed.get(['moves', 'fire', 'speed']), mixed.get(['moves', 'fire.001', 'speed'])], [2, 3], 'each reads its own library');
assert.deepEqual(mixed.stored.kits.sword.link.names, { 'moves/fire': 'fire.001' }, 'the link keeps the ids it reads instead');
mrun('data.link', { collection: 'kits', from: 'set', id: 'spear', library: 'combat' });
assert.deepEqual(mixed.get(['kits', 'spear', 'moves']), ['fire.001', 'aim'], 'a later link from the same library reads what it linked before');
team('archery', 2, ['fire', 'aim', 'draw']);
const following = createDoc(); following.load({ kits: { bow: { link: { library: 'archery', id: 'set' }, override: {} } } });
assert.deepEqual([following.get(['kits', 'bow', 'moves']), following.get(['moves', 'draw', 'speed']), following.get(['moves', 'draw', 'indirect']), following.stored.moves], [['fire', 'aim', 'draw'], 2, true, undefined],
  'what a link following its library names that the project lacks is read from the library, as Blender reads indirectly linked data, and not stored');
console.log('library ids: all passed');
