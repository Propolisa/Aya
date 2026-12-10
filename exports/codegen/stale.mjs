// Whether gen was generated from the src as it is now: project.mjs records each module's hash in gen/sources.json, and
// every run of the generated C# (equivalence, measure, bench-fn, timeprofile, the Godot server) stops on a change
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { host } from './host.js';
import './host.node.mjs';

export const SOURCES = 'sources.json';
export const hashOf = (text) => host().hash(text);

// the files changed since gen was made, by path from the repository root
export function staleFiles(root, gen = resolve(root, 'exports/codegen/gen')) {
  const at = resolve(gen, SOURCES);
  if (!existsSync(at)) return ['(gen has no sources.json: run exports/codegen/build.sh)'];
  return Object.entries(JSON.parse(readFileSync(at, 'utf8'))).filter(([file, hash]) => !existsSync(resolve(root, file)) || hashOf(readFileSync(resolve(root, file), 'utf8')) !== hash).map(([file]) => file);
}

// (`only`: the files that matter, by path from the repository root; all where not given)
export function assertFresh(root, only) {
  const changed = staleFiles(root).filter((f) => !only || only.includes(f));
  if (changed.length) throw new Error(`gen is stale: ${changed.join(', ')} changed since it was generated (sh exports/codegen/build.sh)`);
}
