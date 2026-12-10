// node src/motion/learned.test.mjs: the learned networks run alike in JavaScript and on WebAssembly SIMD, int8 stays
// near f32, a trained file builds a model whose decompressor section reads back (contact ranges answered or not), and
// the 'decompressor' synthesis plays the named tapes the same every time from what its network answers
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mlp, quantized } from './learned/mlp.js';
import { simdMlp, simdSupported } from './learned/simd.js';
import { writeTrained, readTrained, section, layersOf } from './learned/networks.js';
import { writeContainer, readContainer, loadModel, writeModel, CONTACT_RANGES } from './model.js';
import { buildModel } from './build.mjs';
import { methodFor } from './stages.js';
import { createCharacter } from './runtime.js';
import { TAPES, play } from './tapes.js';
import { source } from './fixtures/model.mjs';
import { cycleRecord } from './learned/records.js';

let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const layer = (inputs, outputs, activation, scale = 1) => ({ inputs, outputs, activation, weights: Float32Array.from({ length: inputs * outputs }, () => scale * rand() / Math.sqrt(inputs)), bias: Float32Array.from({ length: outputs }, () => scale * rand() * 0.1) });
const largest = (a, b) => a.reduce((m, v, k) => Math.max(m, Math.abs(v - b[k])), 0);

// ---- the perceptron: SIMD as JavaScript, a batch as its rows one by one, int8 within a percent of f32's reach
const layers = [layer(11, 32, 'elu'), layer(32, 32, 'elu'), layer(32, 37, 'linear')], batch = 5;
const input = Float32Array.from({ length: 11 * batch }, rand), run = (net, n = batch) => net.run(input, new Float32Array(37 * n), n);
const exact = run(mlp(layers, batch));
assert.ok(simdSupported(), 'Node runs WebAssembly SIMD');
assert.ok(largest(exact, run(simdMlp(layers, batch))) < 1e-5, 'SIMD answers as JavaScript does');
assert.ok(largest(exact.subarray(37, 74), mlp(layers).run(input.subarray(11, 22), new Float32Array(37))) < 1e-6, "a batch's row as that row alone");
const reach = exact.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
assert.ok(largest(exact, run(mlp(layers.map(quantized), batch))) < 0.01 * reach, 'int8 within 1% of f32');

// ---- the model file's networks section: written and read back, int8 rows with their scales
const { header, arrays } = section('decompressor', layers, 'i8'), back = readContainer(writeContainer({ networks: { decompressor: header } }, arrays));
const reread = layersOf(back.header.networks.decompressor, back.arrays);
assert.ok(reread[0].weights instanceof Int8Array && reread[0].scales instanceof Float32Array);
assert.deepEqual(Array.from(run(mlp(reread, batch))), Array.from(run(mlp(layers.map(quantized), batch))));

// ---- a trained file for the fixture's basis: a compressor whose code is the record's first numbers, a decompressor
// near the cycles' mean record, so the built model plays a plain gait from its network alone
const corpus = await methodFor({}, 'analysis')(source), basis = methodFor({}, 'basis')(corpus), C = corpus.cycles[0].mean.length;
const records = corpus.cycles.map((cy) => cycleRecord(cy, basis.terms)), width = records[0].length, LATENT = 4;
const meanRecord = Float32Array.from({ length: width }, (_, s) => records.reduce((a, r) => a + r[s], 0) / records.length);
const decompressor = [layer(3 + LATENT, 16, 'elu', 0.01), { ...layer(16, width, 'linear', 0.01), bias: meanRecord }];
const compressor = [layer(width, 8, 'elu', 0.1), layer(8, LATENT, 'linear', 0.1)];
const trained = { version: 1, input: 'control', terms: basis.terms, record: width, latent: LATENT, control: { mean: [1, 0, 0], scale: [1, 1, 1] } };
const file = join(mkdtempSync(join(tmpdir(), 'aya-learned-')), 'fixture.bin');
writeFileSync(file, writeTrained(trained, { compressor, decompressor }));
assert.equal(readTrained(new Uint8Array(writeTrained(trained, { compressor, decompressor }))).networks.decompressor.length, 2);

const pipeline = { stages: { latent: { method: 'learned', settings: { weights: file } }, synthesis: { method: 'decompressor' } } };
const built = await buildModel(pipeline, source), model = loadModel(writeModel(built.header, built.arrays));
assert.equal(model.dims, 3 + LATENT);
assert.ok(model.networks.decompressor[0].weights instanceof Int8Array, "the decompressor is stored int8 by default");
await assert.rejects(buildModel({ stages: { latent: { method: 'learned', settings: { weights: file } }, basis: { method: 'all' } } }, source), /trained on another basis/);

// the synthesis answers the network's output at the latent point, and the gait's speeds from it
const synthesis = methodFor(pipeline, 'synthesis'), z = Array.from(model.cycles.points.subarray(0, model.dims));
const out = synthesis.blend(model, z, { coeffs: new Float64Array(model.cycles.stride), ranges: new Float64Array(CONTACT_RANGES), atoms: [] });
const net = mlp(model.networks.decompressor).run(Float32Array.from(z), new Float32Array(width));
assert.ok(largest(out.coeffs, net.subarray(0, model.cycles.stride)) < 1e-5);
// (each contact's range is the least and most of its own curve)
const curve = Array.from({ length: 32 }, (_, j) => synthesis.evaluate(model, out.coeffs, 2 * Math.PI * j / 32, new Float64Array(C)));
assert.ok(largest(out.ranges, [0, 1, 2, 3].flatMap((p) => { const v = curve.map((x) => x[C - 4 + p]); return [Math.min(...v), Math.max(...v)]; })) < 1e-9);
assert.deepEqual(synthesis.speeds(model, z), [out.coeffs[1], out.coeffs[2], out.coeffs[3]]);
// (a decompressor that also answers the contact ranges, as train.py writes it, has its own taken)
const RANGES = [0.1, 0.9, 0.2, 0.8, 0.3, 0.7, 0.4, 0.6], ranged = [decompressor[0], { ...layer(16, width + CONTACT_RANGES, 'linear', 0), bias: Float32Array.from([...meanRecord, ...RANGES]) }];
writeFileSync(file, writeTrained(trained, { compressor, decompressor: ranged }));
const rebuilt = await buildModel(pipeline, source), withRanges = loadModel(writeModel(rebuilt.header, rebuilt.arrays));
assert.ok(largest(synthesis.blend(withRanges, z, out).ranges, RANGES) < 1e-6);

// the runtime plays every named tape the same every time, from its network
for (const [name, tape] of Object.entries(TAPES)) {
  const a = play(createCharacter(model, { pipeline }), tape), b = play(createCharacter(model, { pipeline }), tape);
  a.forEach((f, i) => assert.deepEqual(Array.from(f.frame.pose), Array.from(b[i].frame.pose), `${name}: frame ${i}`));
  assert.ok(a.every((f) => f.frame.pose.every(Number.isFinite)), `${name}: finite poses`);
}
console.log('learned: all passed');
