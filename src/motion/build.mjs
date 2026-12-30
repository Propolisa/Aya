// The model builder in Node (build.js) with what it reads from disk: the obstacle labels from the exports and trained
// files from the repository.
// Usage: node src/motion/build.mjs [--pipeline <Pipeline datablock .json>] [--source <export .bin>] [--out <model .bin>]
// (no pipeline named: the preset Default, as a project's Default that follows the preset builds it)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname, isAbsolute } from 'node:path';
import * as core from './build.js';
import { buildTeller } from '../training/build-events.js';
import { CHARACTER_PRESETS } from './traversal/presets.js';

export { TIERS, GAIT_ACTIONS, tierSizes, unzipped, buildModelFile } from './build.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
// the export models are built from: today's medium one, or another (SOURCE), such as a training run's
export const SOURCE = process.env.SOURCE ?? join(root, 'data/exports/medium.bin');
// where models are written and read: the exports folder, or another (EXPORTS) so a checkout's models stay its own
export const EXPORTS = process.env.EXPORTS ?? join(root, 'data/exports');
// the obstacle labels move selection reads (src/corpus/obstacles/moves.mjs), kept with each labelled move
export const LABELS = process.env.MOVE_LABELS ?? join(EXPORTS, 'move-labels.json');

// what a build reads from disk: the labels, and a trained file by its absolute path or from the repository root
const fileAt = (path) => { const file = isAbsolute(path) ? path : join(root, path); return existsSync(file) ? new Uint8Array(readFileSync(file)) : null; };
const inputs = () => ({ labels: existsSync(LABELS) ? new Uint8Array(readFileSync(LABELS)) : null, file: fileAt });
export const buildModel = (pipeline, source, options = {}) => core.buildModel(pipeline, source, { ...inputs(), ...options });
export const builtHash = (pipeline, source) => core.builtHash(pipeline, source, inputs());
// a pipeline's export: its own (pipeline.export), else SOURCE
export const sourceOf = (pipeline) => (pipeline?.export ? join(EXPORTS, `${pipeline.export}.bin`) : SOURCE);
export const readSource = (file = SOURCE) => core.unzipped(readFileSync(file));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1].replace(/\\/g, '/').replace(/^([a-z]):/, (d) => d.toUpperCase()) || /[\\/]build\.mjs$/.test(process.argv[1] ?? '')) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const pipelineFile = arg('pipeline'), pipeline = pipelineFile ? JSON.parse(readFileSync(pipelineFile, 'utf8')) : { id: 'default', stages: CHARACTER_PRESETS.default.stages }, id = pipeline.id ?? 'default';
  const sourceFile = arg('source', sourceOf(pipeline)), out = arg('out', join(EXPORTS, `model-${id}.bin`));
  // (--events: the build told as training events, a line each, to that file)
  const events = arg('events'), lines = [], tell = events && buildTeller((e) => lines.push(JSON.stringify(e)), pipeline, { id: `build ${id}` });
  console.log(`building ${id} from ${sourceFile}`);
  const { model, bytes, report } = await core.buildModelFile(pipeline, new Uint8Array(readFileSync(sourceFile)), { ...inputs(), tell });
  writeFileSync(out, bytes);
  if (tell) writeFileSync(events, `${lines.join('\n')}\n`);
  const mb = (b) => `${(b / 1e6).toFixed(2)} MB`;
  console.log(`stages (ms): ${JSON.stringify(model.report.times)}`);
  console.log(`${model.report.cycles} cycles, ${model.report.moves} moves, ${model.report.terms} terms (${model.report.significant} significant)`);
  for (const [t, s] of Object.entries(report.sizes)) console.log(`${t}: ${s.atoms} atoms (${s.cycles} cycles, ${s.moves} moves): ${mb(s.bytes)}, gzipped ${mb(s.gzip)}`);
  console.log(`today's export: ${mb(report.today)} gzipped; wrote ${out}`);
  writeFileSync(out.replace(/\.bin$/, '.json'), JSON.stringify(report, null, 1));
}
