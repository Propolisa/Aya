// node exports/equivalence/world.test.mjs: each engine's World meets the contract on one level, and answers a seeded
// batch of queries as the reference does
import assert from 'node:assert/strict';
import { levelWorld } from './level.js';
import { levelWorld as babylonLevel } from '../../src/engines/babylon/index.js';
import { LEVEL, conform, queries, answer, sorted, alike } from './world-conformance.js';
import { ATOMS } from '../atoms.js';
import { godotLevel, godotAnswers } from './godot.mjs';

const reference = levelWorld(LEVEL), batch = queries(), expected = answer(reference, batch);
conform(reference, assert);
// each engine's answers: a JS World asked in place (and held to the contract's asserts), Godot asked the batch at once
const babylon = await babylonLevel(LEVEL);
conform(babylon, assert);
const port = process.argv.includes('--no-godot') ? null : await godotLevel(LEVEL);
const engines = { babylon: answer(babylon, batch), ...(port && { godot: sorted(batch, await godotAnswers(port, batch)) }) };
for (const [name, got] of Object.entries(engines)) {
  // (a difference the atom table knows for this engine is counted apart, so the test turns green when its fix lands)
  const known = (q, a, b) => ATOMS[`world.${q[0]}`].engines[name].known?.find((k) => k.matches(a, b));
  const diffs = batch.map((q, i) => [q, expected[i], got[i]]).filter(([, a, b]) => !alike(a, b));
  const wrong = diffs.filter((d) => !known(...d)), counted = Object.groupBy(diffs.filter((d) => known(...d)), (d) => known(...d).id);
  assert.equal(wrong.length, 0, `${name}: ${wrong.length} of ${batch.length} answers differ, first ${JSON.stringify(wrong[0])}`);
  console.log(`world ${name}: ${batch.length - diffs.length} of ${batch.length} queries as the reference${Object.entries(counted).map(([id, l]) => `, ${l.length} known ${id}`).join('')}`);
}
