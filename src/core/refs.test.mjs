// node src/core/refs.test.mjs
import assert from 'node:assert/strict';
import { z } from 'zod';
import { defineType, createDoc } from './doc.js';
import { defineCommand, call } from './commands.js';
import { choose, defineRefs, freeId, inputIssues, newId, prefill, ref, refIssue, settingsOf } from './refs.js';
import { kindOf } from '../ui/props/schema.js';

defineType({ name: 'Gym', collection: 'gyms', describe: 'A test level', schema: z.object({ generator: z.string().default('') }) });
const Ledges = z.object({ steps: z.number().int().default(18), speeds: z.array(z.number()).default([2, 4]) });
const Flat = z.object({ seconds: z.number().default(60) });
defineRefs('test-generators', () => [{ id: 'ledges', name: 'Ledges', describe: 'The mantle test', settings: Ledges }, { id: 'flat', name: 'Flat', settings: Flat }]);
const Input = z.object({
  id: newId('gyms', 'gym'), generator: ref('test-generators', 'What it makes').default('ledges'), settings: settingsOf('generator'),
  gym: ref('gyms', 'A gym').optional(), mode: z.enum(['a', 'b']).default('a'), label: z.string().optional(),
  name: z.string().optional().meta({ suggest: (data) => `Gym ${Object.keys(data.gyms ?? {}).length + 1}` }),
});

// field kinds from schema meta
assert.deepEqual(Object.fromEntries(Object.entries(Input.shape).map(([k, s]) => [k, kindOf(s)])),
  { id: 'id', generator: 'ref', settings: 'settings', gym: 'ref', mode: 'enum', label: 'text', name: 'text' });

// a new id, unique as Blender names one
const data = { gyms: { gym: { id: 'gym' }, 'gym.001': { id: 'gym.001' }, mine: { id: 'mine', name: 'Mine' } } };
assert.equal(freeId({}, 'gyms', 'gym'), 'gym');
assert.equal(freeId(data, 'gyms', 'gym'), 'gym.002');

// a form's first values: a free id, defaults, a suggestion and the chosen entry's settings defaults
assert.deepEqual(prefill(Input, {}, data), { id: 'gym.002', generator: 'ledges', settings: { steps: 18, speeds: [2, 4] }, mode: 'a', name: 'Gym 4' });
assert.equal(prefill(Input, { id: 'mine2' }, data).id, 'mine2', 'a given value stays');
assert.deepEqual(choose(Input, prefill(Input, {}, data), 'generator', 'flat', data).settings, { seconds: 60 }, 'the settings follow the entry chosen');

// checks: a taken id, a bad one, a reference to nothing, settings the entry refuses, a missing required field
assert.equal(refIssue(Input.shape.id, 'mine', data), 'gyms["mine"] exists');
assert.equal(refIssue(Input.shape.gym, 'mine', data), '');
assert.equal(refIssue(Input.shape.gym, 'nope', data), 'no gyms "nope"');
assert.equal(refIssue(Input.shape.generator, 'wobbly', data), 'no test-generators "wobbly"');
const values = prefill(Input, {}, data);
assert.deepEqual(inputIssues(Input, values, data), {});
assert.deepEqual(Object.keys(inputIssues(Input, { ...values, id: 'a b', gym: 'nope', settings: { steps: 'x' } }, data)), ['id', 'settings', 'gym']);
assert.equal(inputIssues(Input, { ...values, id: undefined }, data).id, 'Required');

// call() checks references at the boundary, for scripts and the assistant as for forms
defineCommand({ name: 'test.make_gym', describe: 'Make a gym', effect: 'edit', input: Input, run: ({ doc }, { id, generator }) => doc.set(['gyms', id], { id, name: id, generator }) });
const doc = createDoc(), ctx = { doc, selection: [] };
doc.load(data);
call(ctx, 'test.make_gym', { id: 'gym.002' });
assert.equal(doc.get(['gyms', 'gym.002', 'generator']), 'ledges');
assert.throws(() => call(ctx, 'test.make_gym', { id: 'mine' }), /gyms\["mine"\] exists/);
assert.throws(() => call(ctx, 'test.make_gym', { id: 'other', gym: 'nope' }), /gym: no gyms "nope"/);
assert.throws(() => call(ctx, 'test.make_gym', { id: 'other', generator: 'wobbly' }), /no test-generators/);
console.log('refs: all passed');
