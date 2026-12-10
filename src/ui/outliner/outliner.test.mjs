// node src/ui/outliner/outliner.test.mjs: the Outliner's rows and commands, on a document of reviews and pipelines
import assert from 'node:assert/strict';
import { createDoc } from '../../core/doc.js';
import { call, commands } from '../../core/commands.js';
import '../../core/builtins.js';
import '../../motions/review.commands.js';
import '../../motion/stages.js';
import { menus, ui } from '../registry.js';
import { layoutOf } from '../panels/panel-state.js';
import { outliner, outlinerRows } from './outliner.js';
import './outliner.commands.js';

const doc = createDoc(), ctx = { doc, ui, selection: [] };
const [aero, walk] = ['100style/Aeroplane_FW.bvh', '100style/Walk_FW.bvh'];
call(ctx, 'motions.rate', { clips: [walk, aero], rating: 2 });
call(ctx, 'review.comment', { clips: [aero], text: 'arms stiff' });
call(ctx, 'data.new', { collection: 'pipelines', id: 'first-cut', values: { stages: { latent: { method: 'pca', settings: { dims: 6 } } } } });
const rows = () => outlinerRows(doc.data);
const paths = () => rows().map((r) => r.path);

assert.deepEqual(paths(), ['pipelines', 'pipelines["first-cut"]', 'reviews', `reviews["${aero}"]`, `reviews["${walk}"]`], 'every type\'s collection by name, open, its datablocks by name');
assert.deepEqual(rows()[2], { path: 'reviews', depth: 0, label: 'Reviews', kind: 'collection', collection: 'reviews', expandable: true, open: true, count: 2 });

outliner.filter = 'walk';
assert.deepEqual(paths(), ['reviews', `reviews["${walk}"]`], 'the filter keeps matches and their collection');
outliner.filter = '';

call(ctx, 'outliner.item_activate', { path: `reviews["${walk}"]` });
assert.equal(ui.active.reviews, walk, 'a click makes the datablock active');
assert.equal(layoutOf('properties', 'main').tab, 'reviews', 'and the Properties editor shows its kind');
call(ctx, 'outliner.item_activate', { path: 'pipelines["first-cut"]', mode: 'range' });
assert.deepEqual([...outliner.selected], [`reviews["${walk}"]`, 'pipelines["first-cut"]', 'reviews', `reviews["${aero}"]`], 'Shift click selects the rows between');
call(ctx, 'outliner.item_activate', { path: 'reviews', mode: 'extend' });
assert.ok(!outliner.selected.has('reviews'), 'Ctrl click toggles a row');
call(ctx, 'outliner.select_walk', { direction: 'DOWN' });
assert.equal(outliner.active, 'reviews', 'Down walks to the row below');
call(ctx, 'outliner.select_walk', { direction: 'DOWN' });
assert.deepEqual([outliner.active, ui.active.reviews], [`reviews["${aero}"]`, aero]);
call(ctx, 'outliner.select_walk', { direction: 'LEFT' });
assert.equal(outliner.active, 'reviews', 'Left on a closed row goes to its parent');
call(ctx, 'outliner.select_walk', { direction: 'LEFT' });
assert.deepEqual(paths(), ['pipelines', 'pipelines["first-cut"]', 'reviews'], 'Left on an open row closes it');
call(ctx, 'outliner.item_openclose', { path: 'reviews' });

const steps = doc.history.length;
outliner.selected = new Set([`reviews["${walk}"]`, 'pipelines["first-cut"]']);
assert.equal(commands.get('outliner.delete').confirm(ctx, {}), 'Delete 2 datablocks?', 'delete asks first');
call(ctx, 'outliner.delete');
assert.deepEqual(paths(), ['pipelines', 'reviews', `reviews["${aero}"]`], 'the selected datablocks are deleted');
assert.equal(doc.history.length, steps + 1, 'as one step');
doc.undo();
assert.equal(doc.get(['pipelines', 'first-cut', 'stages', 'latent', 'settings', 'dims']), 6, 'and undo brings them back');

outliner.hovered = `reviews["${aero}"]`;
assert.equal(call(ctx, 'outliner.copy_path'), `reviews["${aero}"]`, 'Ctrl C copies the data path under the pointer');
call(ctx, 'outliner.item_rename');
assert.equal(outliner.renaming, `reviews["${aero}"]`, 'F2 renames the datablock under the pointer');
call(ctx, 'data.set', { path: `reviews["${aero}"].name`, value: 'Aeroplane forward' });
assert.equal(rows().find((r) => r.path === `reviews["${aero}"]`).label, 'Aeroplane forward');
const items = (row) => { outliner.hovered = row; return menus.get('OUTLINER_MT_context_menu').items(ctx).map((i) => i.command ?? i.label ?? i); };
assert.deepEqual(items(`reviews["${aero}"]`).slice(0, 2), ['outliner.item_rename', 'outliner.delete'], 'a datablock\'s menu renames and deletes');
assert.equal(items('pipelines')[0], 'data.new', 'a collection\'s menu makes a new one');

await call(ctx, 'outliner.paste_path', { path: `reviews["${aero}"].threads[0].text` });
assert.equal(outliner.mode, 'data_api', 'pasting a path to a value shows the Data API');
const shown = rows().filter((r) => r.collection === 'reviews').map((r) => [r.path, r.label]);
assert.deepEqual(shown.slice(0, 7), [['reviews', 'Reviews'], [`reviews["${walk}"]`, walk], [`reviews["${aero}"]`, 'Aeroplane forward'], [`reviews["${aero}"].name`, 'Name'],
  [`reviews["${aero}"].rating`, 'Rating'], [`reviews["${aero}"].note`, 'Note'], [`reviews["${aero}"].at`, 'At']], 'a datablock\'s fields in its schema\'s order');
assert.ok(paths().includes(`reviews["${aero}"].threads[0].text`), 'opened down to the pasted path');
assert.equal(rows().find((r) => r.path === `reviews["${aero}"].threads[0]`).label, doc.get(['reviews', aero, 'threads', 0, 'id']), 'a list item is named by its id');
assert.deepEqual([...outliner.selected], [`reviews["${aero}"].threads[0].text`]);
await assert.rejects(call(ctx, 'outliner.paste_path', { path: 'reviews["nope"].rating' }), /nothing at/);
console.log('outliner: all passed');
