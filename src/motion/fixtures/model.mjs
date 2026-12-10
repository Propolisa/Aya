// The tests' model: built from the small corpus (make.mjs) by a pipeline, written and read back as a file would be
import { fileURLToPath } from 'node:url';
import { buildModel, readSource } from '../build.mjs';
import { writeModel } from '../model.js';

export const source = readSource(fileURLToPath(new URL('./corpus.bin', import.meta.url)));
export async function fixtureModel(pipeline = {}) {
  const built = await buildModel(pipeline, source);
  return { built, bytes: writeModel(built.header, built.arrays) };
}
