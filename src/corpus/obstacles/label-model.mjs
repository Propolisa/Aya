// Labels a model built before move labels: each move's labels (selection/labels.js, its affordance among them) read from
// data/exports/move-labels.json (moves.mjs) by its clip and span, written into the model's header in place, as a
// build since keeps them. A retrained model has them already. Usage: node src/corpus/obstacles/label-model.mjs <model.bin>
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel, writeModel, loadModel } from '../../motion/model.js';
import '../../motion/methods/index.js';
import { moveLabels } from '../../motion/selection/labels.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url)), LABELS = join(ROOT, 'data/exports/move-labels.json'), [file] = process.argv.slice(2);
if (!file || !existsSync(LABELS)) throw new Error(`usage: node src/corpus/obstacles/label-model.mjs <model.bin> (with ${LABELS}: node src/corpus/obstacles/moves.mjs first)`);
const clips = JSON.parse(readFileSync(LABELS, 'utf8')), bytes = new Uint8Array(readFileSync(file)), { header, arrays } = readModel(bytes);
const labels = Object.fromEntries(loadModel(bytes).moves.filter((m) => clips[m.source?.clip]).map((m) => [m.id, moveLabels(clips[m.source.clip], m.source.span, m.rise)]));
writeFileSync(file, writeModel({ ...header, labels }, arrays));
console.log(`${Object.keys(labels).length} moves labelled, ${Object.values(labels).filter((l) => l.fit).length} with the obstacle they fit: ${file}`);
