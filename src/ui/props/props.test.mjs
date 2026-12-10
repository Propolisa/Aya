// node src/ui/props/props.test.mjs
import assert from 'node:assert/strict';
import { z } from 'zod';
import { evaluate } from './expression.js';
import { clampTo, defaultOf, kindOf, labelOf, numberSpec, parseAs } from './schema.js';
import { scriptLine } from '../panels/script.js';
import { stepTitle } from '../panels/steps.js';
import { defineType } from '../../core/doc.js';
import { defineCommand } from '../../core/commands.js';

assert.equal(evaluate('2+3*4'), 14);
assert.equal(evaluate('-2^2'), -4);
assert.equal(evaluate('(1 + 2) * 3 / 4'), 2.25);
assert.equal(evaluate('max(1, 4) + sqrt(9)'), 7);
assert.ok(Math.abs(evaluate('pi/2') - Math.PI / 2) < 1e-12);
assert.equal(evaluate('1e3 % 7'), 6);
for (const bad of ['alert(1)', 'constructor', '2 +', '1 2', '1/0', '']) assert.throws(() => evaluate(bad), Error, bad);

const Rig = z.object({
  height: z.number().min(0).max(2).default(1.2).meta({ description: 'Height' }),
  speed: z.number(), steps: z.number().int().min(1).max(12), seed: z.int(),
  on: z.boolean(), blend: z.enum(['linear', 'smooth']), offset: z.array(z.number()).length(3),
  tags: z.array(z.string()), axes: z.record(z.string(), z.string()), note: z.string().optional(), any: z.unknown(),
});
const kinds = Object.fromEntries(Object.entries(Rig.shape).map(([k, s]) => [k, kindOf(s)]));
assert.deepEqual(kinds, { height: 'number', speed: 'number', steps: 'number', seed: 'number', on: 'boolean', blend: 'enum', offset: 'vector',
  tags: 'list', axes: 'record', note: 'text', any: 'json' });
assert.deepEqual(numberSpec(Rig.shape.height), { int: false, min: 0, max: 2, slider: true, step: 0.02, precision: 3 });
assert.equal(numberSpec(Rig.shape.seed).slider, false, 'z.int() alone is unbounded');
assert.equal(numberSpec(Rig.shape.steps).step, 1);
assert.equal(clampTo(numberSpec(Rig.shape.steps), 20.4), 12);
assert.equal(defaultOf(Rig.shape.height), 1.2);
assert.equal(defaultOf(Rig.shape.note), undefined, 'an optional field resets to unset');
assert.deepEqual([defaultOf(Rig.shape.steps), defaultOf(Rig.shape.blend), defaultOf(Rig.shape.offset)], [1, 'linear', [0, 0, 0]]);
assert.equal(labelOf('blendTime'), 'Blend Time');
assert.equal(parseAs(Rig.shape.speed, '1.5*2', evaluate), 3);
assert.equal(parseAs(Rig.shape.steps, '6.3', evaluate), 6, 'a paste into an int field rounds');
assert.deepEqual(parseAs(Rig.shape.offset, '[1,2,3]', evaluate), [1, 2, 3]);
assert.throws(() => parseAs(Rig.shape.blend, 'wobbly', evaluate));

assert.equal(scriptLine({ name: 'data.set', input: { path: 'actions["it\'s"].axes.height', value: 1.5 } }), `aya.run('data.set', { path: 'actions["it\\'s"].axes.height', value: 1.5 })`);
assert.equal(scriptLine({ name: 'ed.undo', input: {} }), "aya.run('ed.undo')");
assert.equal(scriptLine({ name: 'x.y', input: { 'two words': ['a\nb'] } }), "aya.run('x.y', { 'two words': ['a\\nb'] })");

// Undo History names steps in words: a field edit by its label, other commands by label and plain values
defineType({ name: 'Lab', collection: 'labs', describe: 'test', schema: Rig });
defineCommand({ name: 'atlas.label', label: 'Label as Action', describe: 'test', effect: 'edit', input: z.object({ name: z.string(), clips: z.array(z.string()) }), run: () => {} });
const step = (name, input) => stepTitle(`${name} ${JSON.stringify(input)}`);
assert.equal(step('data.set', { path: 'labs["demo"].speed', value: 2 }), 'Speed');
assert.equal(step('data.set', { path: 'labs["demo"].offset[1]', value: 2 }), 'Offset');
assert.equal(step('data.set', { path: 'labs["demo"].axes.height', value: 'rise' }), 'Height');
assert.equal(step('data.set_many', { edits: [{ path: 'labs["demo"].on', value: true }, { path: 'labs["demo"].height', value: 1 }] }), 'On, Height');
assert.equal(step('atlas.label', { name: 'mantle', clips: ['a/b.bvh'] }), 'Label as Action: mantle');
assert.equal(step('data.remove', { path: 'labs["demo"]' }), 'Remove: demo');
console.log('props: all passed');
