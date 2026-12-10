// Node resolves vue and zod to the game build's shims, so the reference runs what the generated code runs
import { pathToFileURL } from 'node:url';
import { resolve as path } from 'node:path';
import { ROOT } from '../host.node.mjs';
import { SHIMS } from '../graph.mjs';
export async function resolve(spec, context, next) {
  return SHIMS.includes(spec) ? { url: pathToFileURL(path(ROOT, `exports/runtime/shims/${spec}.js`)).href, shortCircuit: true } : next(spec, context);
}
