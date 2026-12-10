// Latent: where each atom sits in the latent space of actions. The first method is the map the Playground draws:
// principal components of each cycle's significant terms, mean pose, root motion and tempo (training/fit.js).
// Each method places the cycles (`points`) and the one-off moves (`moves`): by default each move by its own coefficients,
// a move taken as one period of a cycle, projected into the cycles' components, so it sits beside the gaits it looks like;
// or (`moves: 'exit'`) where its exit speed asks the locomotion to be, as the first cut did.
import { z } from 'zod';
import { defineMethod, stages } from '../stages.js';
import { channelsOf, mapFeatures, featureWeights } from '../../corpus/channels.js';
import { pca, project } from '../../training/cluster.js';
import { K, LEAD } from '../../corpus/analysis.js';
import { readTrained, section, runner } from '../learned/networks.js';
import { cycleRecord } from '../learned/records.js';

const Moves = z.enum(['projected', 'exit']).default('projected').meta({ description: "Where a move sits: its own coefficients in the cycles' components, or where its exit speed asks the locomotion to be (none here: the model places it)" });

// a move as one period of a cycle: the mean and first K harmonics of its samples, over its length in seconds
export function moveAsCycle(move) {
  const N = move.curves.length, C = move.curves[0].length, mean = new Float64Array(C);
  move.curves.forEach((row) => row.forEach((x, c) => (mean[c] += x / N)));
  const harmonic = (k, f) => Float64Array.from({ length: C }, (_, c) => move.curves.reduce((a, row, i) => a + (row[c] - mean[c]) * f((k + 1) * 2 * Math.PI * i / N), 0) * 2 / N);
  return { mean, re: Array.from({ length: K }, (_, k) => harmonic(k, Math.cos)), im: Array.from({ length: K }, (_, k) => harmonic(k, (a) => -Math.sin(a))), period: 2 * LEAD + move.flight };
}

// the cycles' principal components over the map's features (src/corpus/channels.js mapFeatures), and each move's
// features projected into them (or none)
function pcaMap({ corpus, basis }, dims, moves) {
  const channels = channelsOf(corpus.skeleton), C = channels.weight.length, kept = basis.terms.slice(0, basis.significant).map(([k, c]) => k * C + c);
  const { points, values, total, vectors, mean } = pca(corpus.cycles.map((cy) => mapFeatures(cy, kept, channels)), dims, undefined, corpus.cycles.map((cy) => featureWeights(cy, kept, channels)));
  const placed = (m) => { const cy = { ...moveAsCycle(m), weight: m.weight }; return project(vectors, mapFeatures(cy, kept, channels).map((x, j) => x - mean[j]), featureWeights(cy, kept, channels)); };
  return { dims, points, explained: values.reduce((a, v) => a + v, 0) / total, moves: moves === 'projected' ? corpus.moves.map(placed) : null };
}
const meanSpeeds = (m) => [0, 1, 2].map((c) => m.curves.reduce((a, row) => a + row[c], 0) / m.curves.length);

// the PCA map with how a cycle carries the body as axes of their own: forward, sideways and turning speed, each scaled
// so its spread matches the first component's (times `control`), so atoms near in the space move the body alike (a
// sidestep left is never mixed with one right)
defineMethod('latent', {
  name: 'pca-control', describe: "The PCA map plus forward, sideways and turning speed as axes of their own, so near atoms move the body alike",
  settings: z.object({ dims: z.number().int().min(2).max(32).default(8), control: z.number().positive().default(1).meta({ description: "Each speed axis's spread against the first component's" }), moves: Moves }),
  make: ({ dims, control, moves }) => (input) => {
    const map = pcaMap(input, dims, moves), sd = (v) => Math.sqrt(v.reduce((a, x) => a + x * x, 0) / v.length - (v.reduce((a, x) => a + x, 0) / v.length) ** 2) || 1;
    const first = sd(map.points.map((p) => p[0])), speeds = [0, 1, 2].map((c) => input.corpus.cycles.map((cy) => cy.mean[c])), scale = speeds.map((v) => first * control / sd(v));
    const withSpeeds = (p, s) => [...p, ...s.map((v, c) => v * scale[c])];
    return { ...map, dims: dims + 3, points: map.points.map((p, i) => withSpeeds(p, speeds.map((v) => v[i]))), moves: map.moves?.map((p, i) => withSpeeds(p, meanSpeeds(input.corpus.moves[i]))) ?? null };
  },
});

defineMethod('latent', {
  name: 'pca', describe: "Principal components of the cycles' significant terms, mean pose, root motion and tempo",
  settings: z.object({ dims: z.number().int().min(2).max(32).default(8), moves: Moves }),
  make: ({ dims, moves }) => (input) => pcaMap(input, dims, moves),
});

// (the root's motion over ROOT_SPAN s and the tempo, as the map weighs them)
const ROOT_SPAN = 0.5;
const controlPoint = (speeds, period) => [...speeds.map((v) => v * ROOT_SPAN), Math.log(period) * 0.3];
defineMethod('latent', {
  name: 'control', describe: 'Only how a cycle carries the body: its forward, sideways and turning speed and its tempo',
  settings: z.object({ moves: Moves }),
  make: ({ moves }) => ({ corpus }) => ({
    dims: 4, explained: 1, points: corpus.cycles.map((cy) => controlPoint(cy.mean.slice(0, 3), cy.period)),
    moves: moves === 'projected' ? corpus.moves.map((m) => controlPoint(meanSpeeds(m), 2 * LEAD + m.flight)) : null,
  }),
});

// Learned Motion Matching's compressor (Holden et al. 2020): each cycle's record coded by a small trained network as a few
// latent numbers, after its forward, sideways and turning speed (normalized), so atoms near in the space move the body
// alike and the rest of the motion (a style, a gait's character) has room of its own. The decompressor trained with it
// goes into the model file (its `networks` section), int8 or f32, for the 'decompressor' synthesis. A file trained on
// the PCA map's points (train.py --pca) keeps that map and adds its decompressor.
defineMethod('latent', {
  name: 'learned', describe: "Learned Motion Matching's compressor (Holden et al. 2020): speeds plus a trained latent code; its decompressor goes into the model",
  settings: z.object({
    weights: z.string().default('tools/learn/weights/lmm.bin').meta({ description: 'The trained file (tools/learn/train.py), from the repository root' }),
    precision: z.enum(['i8', 'f32']).default('i8').meta({ description: "How the decompressor's weights are stored: int8 with a scale per row, or as trained" }),
    moves: Moves,
  }),
  make: ({ weights, precision, moves }) => ({ corpus, basis, file }) => {
    const { header, networks } = readTrained(file(weights));
    if (JSON.stringify(header.terms) !== JSON.stringify(basis.terms)) throw new Error(`${weights} was trained on another basis: train again (tools/learn/train.py)`);
    const decompressor = section('decompressor', networks.decompressor, precision), withNetworks = (map) => ({ ...map, networks: { header: { decompressor: decompressor.header }, arrays: decompressor.arrays } });
    if (header.input === 'pca') return withNetworks(stagesLatent('pca-control')({ corpus, basis }));
    const encode = runner(networks.compressor), code = new Float32Array(header.latent), record = (cy) => Float32Array.from(cycleRecord(cy, basis.terms));
    const point = (cy, speeds) => [...speeds.map((v, c) => (v - header.control.mean[c]) / header.control.scale[c]), ...encode.run(record(cy), code)];
    return withNetworks({
      dims: 3 + header.latent, explained: null, points: corpus.cycles.map((cy) => point(cy, Array.from(cy.mean.slice(0, 3)))),
      moves: moves === 'projected' ? corpus.moves.map((m) => point(moveAsCycle(m), meanSpeeds(m))) : null,
    });
  },
});
const stagesLatent = (name) => { const m = stages.get('latent').methods.get(name); return m.make(m.settings.parse({})); };
