// node src/motions/review.test.mjs: ratings, notes and threads are review datablocks, so undo and redo cover them
import assert from 'node:assert/strict';
import { createDoc } from '../core/doc.js';
import { call, CommandError } from '../core/commands.js';
import '../core/builtins.js';
import './review.commands.js';

const doc = createDoc(), ctx = { doc, selection: ['100style/Aeroplane_FW.bvh', 'cmu/01_01.bvh'] };
const [a, b] = ctx.selection, review = (key) => doc.get(['reviews', key]);

call(ctx, 'motions.rate', { rating: -2 });
assert.deepEqual([review(a).rating, review(b).rating], [-2, -2], 'the selection is rated');
assert.equal(doc.history.length, 1, 'rating several clips is one step');
doc.undo();
assert.deepEqual(doc.get(['reviews']), {}, 'undo removes the reviews it made');
doc.redo();
assert.equal(review(b).rating, -2);

call(ctx, 'motions.note', { clip: a, text: 'feet slide' });
assert.equal(review(a).note, 'feet slide');
assert.ok(review(a).at, 'a note is timed');
call(ctx, 'motions.rate', { clips: [b], rating: 0 });
assert.equal(review(b), undefined, 'a review left empty is dropped');
doc.undo();
assert.equal(review(b).rating, -2);

const id = call(ctx, 'review.comment', { clips: [b, a], text: 'both float' });
assert.deepEqual(review(b).threads[0].clips, [b, a], 'a thread lives in its first clip\'s review');
call(ctx, 'review.reply', { id, text: 'grounded now', by: 'claude' });
call(ctx, 'review.resolve', { id });
assert.deepEqual(review(b).threads[0].replies.map((r) => [r.by, r.text]), [['claude', 'grounded now']]);
assert.equal(review(b).threads[0].resolved, true);
assert.equal(call(ctx, 'review.threads', { open: false }).length, 1);
doc.undo();
assert.equal(review(b).threads[0].resolved, false, 'undo reopens');
doc.undo();
assert.equal(review(b).threads[0].replies.length, 0, 'undo takes the reply back');
doc.redo(); doc.redo();
assert.equal(review(b).threads[0].resolved, true, 'redo resolves again');
assert.match(doc.history.at(-1), /^review\.resolve /, 'each review edit is a named step, as the Info log and Undo History show it');

const c = 'kimodo_take_s7.bvh', fresh = call(ctx, 'review.comment', { clips: [c], text: 'hands like a box' });
assert.equal(review(c).rating, 0, 'commenting on an unreviewed clip makes its review');
doc.undo();
assert.ok(!(c in doc.get(['reviews'])), 'and undo removes it');
assert.throws(() => call(ctx, 'review.reply', { id: fresh, text: 'gone' }), CommandError);

call(ctx, 'data.set', { path: `reviews["${a}"].rating`, value: 3 });
assert.equal(call(ctx, 'data.get', { path: `reviews["${a}"].rating` }), 3, 'a review is edited by data path like any field');
assert.throws(() => call(ctx, 'data.set', { path: `reviews["${a}"].rating`, value: 4 }), CommandError);
doc.undo();
assert.equal(review(a).rating, -2);
console.log('review: all passed');
