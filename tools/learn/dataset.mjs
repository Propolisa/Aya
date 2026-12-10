// The training set: every cycle of today's export as the model codes it (record and contact ranges), its control (forward,
// sideways and turning speed), its point in the default PCA latent, its fold, clip and style, and each record slot's
// weight in body motion (m), so a loss in those units weighs a term by the motion it makes, and the skeleton, so
// training can pose the feet (train.py --feet).
// Usage: node tools/learn/dataset.mjs [--out data/learn/cycles]  (writes <out>.bin, float32 arrays, and <out>.json)
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { methodFor } from '../../src/motion/stages.js';
import '../../src/motion/methods/index.js';
import { readSource } from '../../src/motion/build.mjs';
import { cycleRecord, cycleRange } from '../../src/motion/learned/records.js';
import { channelsOf, channelTermWeight } from '../../src/corpus/channels.js';
import { folds } from '../../src/training/folds.js';

const here = dirname(fileURLToPath(import.meta.url)), i = process.argv.indexOf('--out');
const out = i > 0 ? process.argv[i + 1] : join(here, 'out/cycles');
// (a contact error of 1 weighs as CONTACT m of motion; the period's log as PERIOD m)
const CONTACT = 0.2, PERIOD = 0.3, ROOT_SPAN = 0.5;

const pipeline = {}, corpus = await methodFor(pipeline, 'analysis')(readSource()), basis = methodFor(pipeline, 'basis')(corpus);
const latent = methodFor(pipeline, 'latent')({ corpus, basis }), { cycles } = corpus, C = cycles[0].mean.length, channels = channelsOf(corpus.skeleton);
const period = cycles.map((cy) => cy.period).sort((a, b) => a - b)[cycles.length >> 1];
const contact = (c) => channels.always.includes(c);
const slotWeights = [PERIOD, ...Array.from({ length: C }, (_, c) => (contact(c) ? CONTACT : c < 3 ? ROOT_SPAN : channels.weight[c])),
  ...basis.terms.flatMap(([k, c]) => { const w = contact(c) ? CONTACT : channelTermWeight(channels, k, c, period); return [w, w]; }), ...Array(8).fill(CONTACT)];

const arrays = {
  records: cycles.flatMap((cy) => [...cycleRecord(cy, basis.terms), ...cycleRange(cy, C)]),
  control: cycles.flatMap((cy) => Array.from(cy.mean.slice(0, 3))),
  pca: latent.points.flatMap((p) => Array.from(p)),
  weights: slotWeights,
  folds: folds(cycles.length),
};
const shapes = {}; let offset = 0;
for (const [name, a] of Object.entries(arrays)) { shapes[name] = { offset, length: a.length }; offset += a.length; }
mkdirSync(dirname(out), { recursive: true });
writeFileSync(`${out}.bin`, Buffer.from(Float32Array.from(Object.values(arrays).flat()).buffer));
writeFileSync(`${out}.json`, JSON.stringify({
  count: cycles.length, record: 1 + C + 2 * basis.terms.length, ranges: 8, dims: latent.dims, channels: C, terms: basis.terms, shapes,
  skeleton: (({ names, parents, offsets, meanQ }) => ({ names, parents, offsets, meanQ }))(corpus.skeleton),
  clips: cycles.map((cy) => cy.clip.name), styles: cycles.map((cy) => (cy.clip.set ? null : `${cy.clip.style}|${cy.clip.take}`)),
}));
console.log(`${cycles.length} cycles, record ${1 + C + 2 * basis.terms.length} + 8 ranges, PCA latent ${latent.dims} dims: ${out}.bin`);
