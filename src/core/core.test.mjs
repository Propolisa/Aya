// node src/core/core.test.mjs
import assert from 'node:assert/strict';
import { z } from 'zod';
import { defineType, createDoc, schemaAt, unwrap } from './doc.js';
import { defineCommand, call, tools, CommandError } from './commands.js';
import { parsePath, formatPath } from './paths.js';
import './builtins.js';
import { systemPrompt } from './help.js';

defineType({ name: 'Action', collection: 'actions', describe: 'A labelled region of the motion space', schema: z.object({
  clips: z.array(z.string()).default([]),
  axes: z.object({ height: z.string().optional(), speed: z.string().optional() }).default({}),
  blend: z.enum(['linear', 'smooth', 'sharp']).default('smooth'),
}) });
defineCommand({ name: 'atlas.label', describe: 'Name the selected clips as an action', effect: 'edit',
  input: z.object({ name: z.string().min(1) }), poll: (ctx) => ctx.selection.length > 0,
  run: (ctx, { name }) => ctx.doc.set(['actions', name], { id: name, name, clips: [...ctx.selection], axes: {}, blend: 'smooth' }) });

const doc = createDoc(), ctx = { doc, selection: [] };
assert.deepEqual(parsePath('actions["mantle"].axes.height'), ['actions', 'mantle', 'axes', 'height']);
assert.equal(formatPath(['actions', 'mantle', 'axes', 'height']), 'actions["mantle"].axes.height');

assert.throws(() => call(ctx, 'atlas.label', { name: 'mantle' }), /not available/);
ctx.selection = ['hold/a.bvh', 'hold/b.bvh'];
call(ctx, 'atlas.label', { name: 'mantle' });
assert.deepEqual(doc.get(['actions', 'mantle', 'clips']), ['hold/a.bvh', 'hold/b.bvh']);

call(ctx, 'data.set', { path: 'actions["mantle"].axes.height', value: 'rise' });
assert.equal(call(ctx, 'data.get', { path: 'actions["mantle"].axes.height' }), 'rise');
assert.throws(() => call(ctx, 'data.set', { path: 'actions["mantle"].blend', value: 'wobbly' }), CommandError);
assert.equal(doc.get(['actions', 'mantle', 'blend']), 'smooth', 'a rejected edit leaves nothing behind');

call(ctx, 'data.new', { collection: 'actions', id: 'vault', values: { clips: ['parkour/v.bvh'] } });
assert.equal(doc.get(['actions', 'vault', 'blend']), 'smooth', 'defaults fill in');
assert.equal(doc.history.length, 3);
doc.undo(); assert.ok(!('vault' in doc.get(['actions'])), 'undoing a creation leaves no key behind');
doc.undo(); assert.equal(doc.get(['actions', 'mantle', 'axes', 'height']), undefined);
doc.redo(); assert.equal(doc.get(['actions', 'mantle', 'axes', 'height']), 'rise');

const problems = doc.load({ actions: { old: { clips: ['x/y.bvh'] }, broken: { clips: 'nope' } }, ghosts: {} });
assert.equal(doc.get(['actions', 'old', 'blend']), 'smooth', 'an old file is repaired by defaults');
assert.equal(problems.length, 2);

const t = tools(ctx).find((x) => x.name === 'atlas.label');
assert.equal(t.inputSchema.properties.name.type, 'string');
assert.ok(!tools({ doc, selection: [] }).some((x) => x.name === 'atlas.label'), 'tools offered only when available');
assert.match(systemPrompt(), /aya\.help/);
assert.match(systemPrompt(), /- Action \(datablocks in actions\)/);
assert.deepEqual(call(ctx, 'aya.help', { topic: 'data.set' }).input.required, ['path', 'value']);
assert.equal(call(ctx, 'aya.help', { topic: 'action' }).path, 'actions["<id>"]');
assert.ok(call(ctx, 'aya.help', {}).groups.data.includes('data.get'));
assert.throws(() => call(ctx, 'aya.help', { topic: 'nope' }), /nothing named nope/);

// schemaAt walks object shapes, records and arrays, keeping the wrappers of the value it lands on
assert.equal(unwrap(schemaAt('actions["mantle"].axes.height')).def.type, 'string');
assert.equal(schemaAt('actions["mantle"].blend').def.type, 'default');
assert.equal(schemaAt('actions["mantle"].clips[3]').def.type, 'string');
assert.equal(unwrap(schemaAt('actions["mantle"]')).def.type, 'object');
assert.equal(schemaAt('actions["mantle"].nope'), undefined);
assert.equal(schemaAt('ghosts["x"].y'), undefined);

// A field's drag: previews notify and are not undo steps; on release a cancel and one data.set make one step.
call(ctx, 'atlas.label', { name: 'drag' });
const steps = doc.history.length, current = doc.current.id;
let seen = 0, editingSeen = []; const unsubscribe = doc.subscribe(() => { seen++; editingSeen.push(doc.editing); });
doc.set(['actions', 'drag', 'blend'], 'linear'); doc.set(['actions', 'drag', 'blend'], 'sharp');
assert.ok(doc.editing && seen === 2, 'a preview notifies');
doc.cancel();
assert.equal(doc.get(['actions', 'drag', 'blend']), 'smooth');
call(ctx, 'data.set', { path: 'actions["drag"].blend', value: 'sharp' });
assert.equal(doc.history.length, steps + 1, 'a drag is one undo step');
assert.equal(editingSeen.at(-1), false, 'a commit notifies after its edits are done, so they are saved');
assert.ok(doc.current.id > current && doc.current.label.startsWith('data.set '));
// Esc during a drag: nothing recorded
doc.set(['actions', 'drag', 'blend'], 'linear'); doc.cancel();
assert.equal(doc.history.length, steps + 1);
assert.equal(doc.get(['actions', 'drag', 'blend']), 'sharp');
// a drag across checkboxes: several paths, one step
call(ctx, 'data.set_many', { edits: [{ path: 'actions["drag"].blend', value: 'linear' }, { path: 'actions["drag"].axes.speed', value: 'pace' }] });
assert.equal(doc.history.length, steps + 2);
doc.undo();
assert.deepEqual([doc.get(['actions', 'drag', 'blend']), doc.get(['actions', 'drag', 'axes', 'speed'])], ['sharp', undefined]);
assert.equal(doc.future.length, 1);
const redone = doc.future[0]; doc.redo();
assert.equal(doc.current.label, redone, 'redo comes back to the same step');
unsubscribe();

// a datablock saved elsewhere shows as it is and is no step of this window's history
const before = doc.history.length;
assert.equal(doc.receive('actions', 'drag', { clips: ['b.bvh'] }), null);
assert.deepEqual(doc.get(['actions', 'drag', 'clips']), ['b.bvh']);
assert.equal(doc.get(['actions', 'drag', 'name']), 'drag', 'repaired by its schema');
assert.equal(doc.history.length, before);
assert.match(doc.receive('actions', 'bad', { clips: 'nope' }), /actions\["bad"\]/, 'one its schema refuses is reported, not kept');
assert.equal(doc.get(['actions', 'bad']), undefined);
doc.receive('actions', 'drag', null);
assert.equal(doc.get(['actions', 'drag']), undefined, 'null removes it');
console.log('core: all passed');
