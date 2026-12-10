// node src/motion/trace.test.mjs: a traced frame's steps add up to the joint's whole change, and tracing changes
// nothing of what plays and keeps nothing while off
import assert from 'node:assert/strict';
import { fixtureModel } from './fixtures/model.mjs';
import { loadModel } from './model.js';
import { createCharacter } from './runtime.js';
import { TAPES } from './tapes.js';
import { layerOf } from './stack.js';
import { composition } from './trace.js';
import './layers/index.js';

const model = loadModel((await fixtureModel()).bytes), dt = 1 / 60, tape = TAPES['start-run-stop'];
const layers = [layerOf('foot-placement'), layerOf('look-at')];
const frames = (character, n) => Array.from({ length: n }, (_, i) => character.update(dt, { intent: tape.intent(i * dt), world: tape.world }));

// off: nothing kept; on: the same frames, each step traced
const off = createCharacter(model, { layers }), on = createCharacter(model, { layers });
on.trace(true);
const plain = frames(off, 90), traced = frames(on, 90);
assert.equal(off.traced(), null, 'nothing is traced while off');
traced.forEach((f, i) => assert.deepEqual(Array.from(f.pose), Array.from(plain[i].pose), `tracing changes nothing: frame ${i}`));

const trace = on.traced(), keys = trace.steps.map((s) => s.key);
assert.deepEqual(keys.slice(0, 2), ['synthesis', 'slope'], 'synthesis first');
assert.ok(keys.includes('/Foot Placement') && keys.includes('/Look At'), `each layer is a step: ${keys}`);
assert.equal(keys.at(-1), 'balance', 'balance last');
assert.ok(trace.steps[0].atoms.length && trace.steps[0].atoms.every((a) => a.share > 0), 'synthesis names its source cycles');
// the last step's channels are what the frame plays
const x = on.inspect().channels;
assert.deepEqual(Array.from(trace.steps.at(-1).channels), Array.from(x));

// every joint: the steps' moves sum to its whole change, chain on or off
for (const b of model.skeleton.names.keys()) for (const chain of [false, true]) {
  const c = composition(trace, model.skeleton, b, { chain, reach: 4, falloff: 'linear' });
  const sum = c.all.reduce((s, r) => s.map((v, k) => v + r.moved[k]), [0, 0, 0]);
  sum.forEach((v, k) => assert.ok(Math.abs(v - c.moved[k]) < 1e-9, `${c.joint}: the steps sum to the whole change`));
  assert.ok(c.rows.every((r, i) => i === 0 || r.impact <= c.rows[i - 1].impact), 'sorted by impact');
  if (!chain) c.rows.forEach((r) => assert.ok(Math.abs(r.impact - r.cm) < 1e-9, 'off the chain, impact is the joint\'s own'));
}
const knee = model.skeleton.names.indexOf('RightKnee'), own = composition(trace, model.skeleton, knee), chained = composition(trace, model.skeleton, knee, { chain: true });
assert.ok(chained.rows[0].impact > own.rows[0].impact, 'the chain counts the parents too');

on.trace(false);
assert.equal(on.traced(), null, 'turned off, the trace is let go');
console.log('trace ok');
