// The generated C# data types (godot/types.mjs) read what zod reads: each of Hello's datablocks, its layers' settings
// and its pipeline's method settings, parsed by zod, read into Godot's records and written back, come back the same
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../runtime/index.js';
import { types } from '../../src/core/doc.js';
import { stages, layerKinds } from '../../src/motion/stages.js';
import { godotAsk } from './godot.mjs';

const HELLO = fileURLToPath(new URL('../../projects/hello/', import.meta.url));
const filesIn = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(join(dir, e.name)) : e.name.endsWith('.json') ? [join(dir, e.name)] : []));
const block = (dir, f) => { const id = f.slice(dir.length + 1, -5).replaceAll('\\', '/'); return { id, name: id, ...JSON.parse(readFileSync(f, 'utf8')) }; };
const blocks = Object.fromEntries(readdirSync(HELLO, { withFileTypes: true }).filter((e) => e.isDirectory() && types.has(e.name)).map((e) => [e.name, filesIn(join(HELLO, e.name)).map((f) => types.get(e.name).schema.parse(block(join(HELLO, e.name), f)))]));
const layers = Object.groupBy(blocks.characters.flatMap((c) => c.layers), (l) => l.kind);
const picks = Object.groupBy(blocks.pipelines.flatMap((p) => Object.entries(p.stages ?? {}).filter(([, pick]) => pick?.method).map(([stage, pick]) => [`${stage}/${pick.method}`, pick.settings ?? {}])), ([key]) => key);
const cases = [
  ...Object.entries(blocks).map(([key, list]) => ['Blocks', key, list]),
  ...Object.entries(layers).map(([kind, list]) => ['Layers', kind, list.map((l) => layerKinds.get(kind).settings.parse(l.settings ?? {}))]),
  ...Object.entries(picks).filter(([key]) => stages.get(key.split('/')[0])?.methods.has(key.split('/')[1])).map(([key, list]) => ['Methods', key, list.map(([, v]) => stages.get(key.split('/')[0]).methods.get(key.split('/')[1]).settings.parse(v))]),
];

// (C# leaves out what is null and zod what is undefined: both are absent)
const absent = (v) => v === undefined || v === null;
function same(a, b, path) {
  if (absent(a) && absent(b)) return;
  if (typeof a === 'number' && typeof b === 'number') return assert.ok(Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a)), `${path}: ${a} read as ${b}`);
  if (a && typeof a === 'object' && b && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) same(a[k], b[k], `${path}.${k}`);
    return;
  }
  assert.deepEqual(b, a, `${path}: read otherwise`);
}

let count = 0;
for (const [group, key, values] of cases) {
  const { values: back } = await godotAsk({ op: 'read', group, key, values });
  values.forEach((v, i) => same(v, back[i], `${group} ${key}[${i}]`));
  count += values.length;
}
console.log(`types: ${count} of Hello's values read by the generated C# as zod reads them (${cases.length} types)`);
