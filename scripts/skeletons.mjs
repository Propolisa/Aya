// node scripts/skeletons.mjs [--model data/exports/model-<id>.bin] [--tapes a,b] [--json out.json]: the ten Mixamo
// characters detected, bound and measured on the named tapes against the canonical skeleton (skeleton-checks.js)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadModel } from '../src/motion/model.js';
import { rigFromGltf, detectSkeleton, reportOf, reportLine } from '../src/motion/skeleton.js';
import { bindRetarget } from '../src/motion/skeleton-retarget.js';
import { measureCharacters } from '../src/motion/skeleton-checks.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const root = fileURLToPath(new URL('../', import.meta.url)), models = `${root}public/models/`;
export const TAPE_IDS = ['start-run-stop', 'mantle', 'reach', 'turn', 'strafe-backward', 'slope'];

// the model and the ten characters, each detected and bound
export function setup(modelFile = `${root}data/exports/model-first-cut.bin`) {
  const model = loadModel(new Uint8Array(readFileSync(modelFile)));
  const characters = readdirSync(models).filter((f) => f.endsWith('.glb')).map((f) => {
    const skeleton = detectSkeleton(rigFromGltf(new Uint8Array(readFileSync(models + f))), f.replace('.glb', ''));
    return { name: skeleton.model, file: f, skeleton, report: reportOf(skeleton), binding: bindRetarget(skeleton, model.skeleton) };
  });
  return { model, characters };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { model, characters } = setup(arg('model')), rows = measureCharacters(model, characters, arg('tapes', TAPE_IDS.join(',')).split(','));
  for (const [id, row] of Object.entries(rows)) { console.log(id, JSON.stringify(row.canonical)); for (const c of characters) console.log('  ', c.name.padEnd(10), JSON.stringify(row[c.name])); }
  for (const c of characters) console.log(c.name.padEnd(10), reportLine(c.report), 'legs', c.binding.ratio.toFixed(3));
  if (arg('json')) writeFileSync(arg('json'), JSON.stringify({ rows, characters: characters.map((c) => ({ name: c.name, report: c.report, legs: c.binding.ratio })) }, null, 1));
}
