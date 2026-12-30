// The runtime in Node, for the Gym runner and the tests: a pipeline's model file kept beside today's
// exports (data/exports/model-<id>.bin, as the dev server keeps it), built first when there is none.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { useRuntime } from './pipeline.js';
import { createCharacter } from '../runtime.js';
import { loadModel, writeModel, learns, controlModel } from '../model.js';
import { buildModel, builtHash, readSource, sourceOf, EXPORTS } from '../build.mjs';
import { characterSetup } from '../characters.js';

// (named by the Pipeline datablock's id and never a shared default, so one pipeline's model never stands in for another's)
export function modelPath(pipeline) {
  if (!pipeline.id) throw new Error("a model file is named by its pipeline's datablock id, and this pipeline has none");
  return join(EXPORTS, `model-${pipeline.id}.bin`);
}

// a pipeline's model file, built when missing (or when `rebuild`)
export async function nodeModelFile(pipeline, { rebuild = false, say = () => {} } = {}) {
  const file = modelPath(pipeline);
  if (!rebuild && existsSync(file)) return new Uint8Array(readFileSync(file));
  say(`building the model of pipelines["${pipeline.id}"]`);
  const source = readSource(sourceOf(pipeline)), built = await buildModel(pipeline, source, { built: builtHash(pipeline, source) }), bytes = writeModel(built.header, built.arrays);
  writeFileSync(file, bytes);
  return bytes;
}

export const useNodeRuntime = (options) => useRuntime({ createCharacter, loadModel: async (pipeline, tier, skeleton) => (learns(pipeline) ? loadModel(await nodeModelFile(pipeline, options), { tier }) : controlModel(skeleton)), setup: characterSetup });
