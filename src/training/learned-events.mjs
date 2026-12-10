// A learned network's training told as training events (events.js): its losses as tools/learn/train.py recorded them (its
// --events stream, else the curve its file keeps), then the network judged as the model runs it: its size and cost a
// decode, each joint's error decoded against the truth over the cycles' phases (the held-out fold apart when it has
// one), a held-out cycle decoded beside its original, and where the compressor puts every cycle.
// Usage: node src/training/learned-events.mjs --weights <trained .bin> [--train <train.py --events file>] [--out <.events.ndjson>]
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readTrained } from '../motion/learned/networks.js';
import { mlp, quantized } from '../motion/learned/mlp.js';
import { simdMlp, simdSupported } from '../motion/learned/simd.js';
import { cycleRecord } from '../motion/learned/records.js';
import { methodFor } from '../motion/stages.js';
import '../motion/methods/index.js';
import { readSource, EXPORTS } from '../motion/build.mjs';
import { libraryKey } from '../motions/clip-keys.js';
import { channelsAt } from './corpora.js';
import { parseLines } from './events.js';
import { Body } from '../motion/synth.js';
import { pca } from './cluster.js';
import { folds } from './folds.js';

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const weights = arg('weights') ?? 'tools/learn/weights/lmm.bin', name = basename(weights, '.bin'), out = arg('out') ?? join(EXPORTS, `learned-${name}.events.ndjson`);
// (PHASES a cycle is judged at; FRAMES a shown cycle plays; RUNS decodes timed per backend)
const PHASES = 8, FRAMES = 24, RUNS = 2000, PACE = 150;
const round = (v, d = 4) => +v.toFixed(d), mm = (m) => round(m * 1000, 2);

const { header, networks } = readTrained(new Uint8Array(readFileSync(weights)));
if (header.input !== 'control') throw new Error(`${weights}: only a network on control input is judged here (it has ${header.input})`);
const corpus = await methodFor({}, 'analysis')(readSource()), basis = methodFor({}, 'basis')(corpus), { cycles, skeleton } = corpus;
if (JSON.stringify(header.terms) !== JSON.stringify(basis.terms)) throw new Error(`${weights} was trained on another basis`);

const events = [];
let t = 0;
const say = (kind, fields) => events.push({ kind, t: Math.round(t), ...fields });
const clips = [...new Map(cycles.map((cy) => [cy.clip.name, cy.clip])).values()], setOf = (clip) => libraryKey(clip)?.split('/')[0] ?? clip.set ?? '';
const training = (({ curve, final, ...settings }) => settings)(header.training);

// ---- the training: as train.py told it, else its recorded curve (no times kept: paced evenly)
const told = arg('train') ? parseLines(readFileSync(arg('train'), 'utf8')).filter((e) => e.kind !== 'done') : null;
const run = { id: name, trains: 'learned', sets: [...new Set(clips.map(setOf))], clips: clips.length, settings: { technique: header.technique, ...training }, skeleton: { names: skeleton.names, parents: skeleton.parents } };
if (told) { for (const e of told) events.push(e.kind === 'run' ? { ...e, ...run } : e); t = told.at(-1).t; }
else {
  say('run', { ...run, settings: { ...run.settings, times: 'not recorded: the steps paced evenly' } }); say('stage', { stage: 'train', state: 'start' });
  for (const entry of header.training.curve) { t += PACE; say('learn', { of: training.steps, ...entry }); }
  say('stage', { stage: 'train', state: 'end', ms: Math.round(t) });
}
const t0 = t, started = performance.now(), now = () => (t = t0 + performance.now() - started);
say('stage', { stage: 'evaluate', state: 'start' });
clips.forEach((clip, index) => say('clip', { stage: 'analyse', id: clip.name, set: setOf(clip), index, of: clips.length }));

// ---- each network: its layers, size and a decode's cost on each backend
const quantizedLayers = networks.decompressor.map(quantized);
function costOf(net) {
  const input = Float32Array.from({ length: net.inputs }, (_, i) => Math.sin(i)), output = new Float32Array(net.outputs);
  for (let i = 0; i < 200; i++) net.run(input, output, 1);
  const from = performance.now(); for (let i = 0; i < RUNS; i++) { input[0] = i / RUNS; net.run(input, output, 1); }
  return round((performance.now() - from) * 1000 / RUNS, 2);
}
for (const [net, layers] of Object.entries(networks)) {
  const weightCount = layers.reduce((a, l) => a + l.weights.length, 0), rows = layers.reduce((a, l) => a + l.outputs, 0), parameters = weightCount + rows;
  const runs = net === 'decompressor' ? [['js int8', mlp(quantizedLayers)], ...(simdSupported() ? [['wasm simd int8', simdMlp(quantizedLayers)]] : [])] : [['js f32', mlp(layers)]];
  now(); say('network', { name: net, layers: layers.map(({ inputs, outputs, activation }) => ({ inputs, outputs, activation })), parameters, bytes: { f32: parameters * 4, i8: weightCount + 8 * rows }, runtime: runs.map(([backend, n]) => ({ backend, us: costOf(n), where: `Node ${process.version}, one decode` })) });
}

// ---- every cycle coded and decoded as the model plays it (int8), its joints against the truth's over its phases
const C = cycles[0].mean.length, body = new Body(skeleton), J = skeleton.names.length, fold = folds(cycles.length), held = training.holdout;
const encode = networks.compressor && mlp(networks.compressor), decode = mlp(quantizedLayers), code = new Float32Array(header.latent), decoded = new Float32Array(decode.outputs);
const posesOf = (record, phases) => Array.from({ length: phases }, (_, f) => body.fk(channelsAt(record, 0, C, header.terms, 2 * Math.PI * f / phases), [0, 0, 0]).at);
const sums = { train: new Float64Array(J), held: new Float64Array(J) }, counts = { train: 0, held: 0 }, perCycle = new Float64Array(cycles.length), codes = [];
cycles.forEach((cy, i) => {
  const record = Float32Array.from(cycleRecord(cy, header.terms)), speeds = Array.from(cy.mean.slice(0, 3), (v, c) => (v - header.control.mean[c]) / header.control.scale[c]);
  if (encode) encode.run(record, code, 1);
  codes.push(Float64Array.from(code));
  decode.run(Float32Array.from([...speeds, ...code]), decoded, 1);
  const truth = posesOf(record, PHASES), guess = posesOf(decoded.subarray(0, header.record), PHASES), side = held >= 0 && fold[i] === held ? 'held' : 'train';
  let total = 0;
  for (let f = 0; f < PHASES; f++) for (let j = 0; j < J; j++) { const e = Math.hypot(...truth[f][j].map((v, k) => v - guess[f][j][k])); sums[side][j] += e / PHASES; total += e; }
  counts[side]++; perCycle[i] = total / PHASES / J;
});
const perJoint = (side) => counts[side] ? Array.from(sums[side], (s) => mm(s / counts[side])) : null;
now(); say('joints', { names: skeleton.names, train: perJoint('train'), held: perJoint('held') });
for (const side of ['train', 'held']) if (counts[side]) say('metric', { name: `${side} error`, value: mm(perJoint(side).reduce((a, v) => a + v, 0) / J / 1000), unit: 'mm' });

// ---- held-out cycles (any, without a fold) at the median and the worst error, decoded beside the original
const pool = cycles.map((_, i) => i).filter((i) => (held >= 0 ? fold[i] === held : true)).sort((a, b) => perCycle[a] - perCycle[b]);
const frames = (poses) => poses.map((p) => p.flat().map((v) => round(v, 3)));
for (const [pick, i] of [['median', pool[pool.length >> 1]], ['worst', pool.at(-1)]]) {
  const cy = cycles[i], record = Float32Array.from(cycleRecord(cy, header.terms)), speeds = Array.from(cy.mean.slice(0, 3), (v, c) => (v - header.control.mean[c]) / header.control.scale[c]);
  decode.run(Float32Array.from([...speeds, ...codes[i]]), decoded, 1);
  now(); say('held', { pick, id: cy.clip.name, span: [round(cy.start, 3), round(cy.start + cy.period, 3)], held: held >= 0, error: mm(perCycle[i]), fps: round(FRAMES / cy.period, 3), original: frames(posesOf(record, FRAMES)), decoded: frames(posesOf(decoded.subarray(0, header.record), FRAMES)) });
}

// ---- where the compressor puts every cycle: its codes' two widest directions (PCA)
if (encode) {
  const map = pca(codes, 2), explained = map.values.map((v) => round(v / map.total));
  now(); say('points', { dims: 2, iteration: -1, explained, ids: cycles.map((_, i) => i), clips: cycles.map((cy) => cy.clip.name), spans: cycles.flatMap((cy) => [round(cy.start, 3), round(cy.start + cy.period, 3)]), coords: map.points.flatMap((p) => [round(p[0]), round(p[1])]) });
}
now(); say('stage', { stage: 'evaluate', state: 'end', ms: Math.round(t - t0) });
say('done', { ok: true, ms: Math.round(t) });
writeFileSync(out, `${events.map((e) => JSON.stringify(e)).join('\n')}\n`);
console.log(`${events.length} events: ${out}`);
