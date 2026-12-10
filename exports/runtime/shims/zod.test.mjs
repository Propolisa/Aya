// The defaults-only zod (zod.js) against zod itself: every schema the game runtime registers (types, layer kinds, stage
// methods, presets) fills {} and Hello's datablocks alike, so a change to zod or to a schema shows here
import { register } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';

register('./zod-hook.mjs', import.meta.url);
const graph = async (tag) => {
  const at = (p) => import(new URL(`../../../src/${p}${tag}`, import.meta.url).href);
  await import(new URL(`../index.js${tag}`, import.meta.url).href);
  const [{ types }, { stages, layerKinds }, camera, input, time] = await Promise.all(['core/doc.js', 'motion/stages.js', 'motion/camera.js', 'input/presets.js', 'motion/time.js'].map(at));
  return { types, stages, layerKinds, presets: { camera: [camera.CAMERA_PRESETS, camera.cameraPreset], input: [input.INPUT_PRESETS, input.presetMap], time: [time.TIME_PRESETS, time.presetTime] } };
};
const real = await graph(''), shim = await graph('?zod=shim');
// Hello's datablocks by collection (its folders), each read as stored
const HELLO = fileURLToPath(new URL('../../../projects/hello/', import.meta.url));
const filesIn = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(join(dir, e.name)) : e.name.endsWith('.json') ? [join(dir, e.name)] : []));
// (a block is named by its file, as the app reads it)
const block = (dir, f) => { const id = f.slice(dir.length + 1, -5).replaceAll('\\', '/'); return { id, name: id, ...JSON.parse(readFileSync(f, 'utf8')) }; };
const hello = Object.fromEntries(readdirSync(HELLO, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => [e.name, filesIn(join(HELLO, e.name)).map((f) => block(join(HELLO, e.name), f))]));

// each schema by name, with the values it is asked to fill
const cases = (g) => [
  ...[...g.types].map(([collection, t]) => [`type ${collection}`, t.schema]),
  ...[...g.layerKinds].map(([kind, k]) => [`layer ${kind}`, k.settings]),
  ...[...g.stages].flatMap(([stage, s]) => [...s.methods].map(([method, m]) => [`method ${stage}/${method}`, m.settings])),
];
const valuesFor = (name) => {
  const [what, key] = name.split(' ');
  if (what === 'type') return [{ id: 'new', name: 'new' }, ...(hello[key] ?? [])];
  if (what === 'layer') return [{}, ...hello.characters.flatMap((c) => c.layers ?? []).filter((l) => l.kind === key).map((l) => l.settings ?? {})];
  const [stage, method] = key.split('/');
  return [{}, ...hello.pipelines.flatMap((p) => Object.entries(p.stages ?? {})).filter(([s, pick]) => s === stage && pick?.method === method).map(([, pick]) => pick.settings ?? {})];
};

const shimmed = new Map(cases(shim));
let checked = 0, refused = 0;
for (const [name, schema] of cases(real)) {
  assert.ok(shimmed.has(name), `${name}: not registered with the shim`);
  for (const value of valuesFor(name)) {
    const want = schema?.safeParse(structuredClone(value));
    // (zod refuses what is not valid; the shim validates nothing, so only what zod takes is compared)
    if (!want?.success) { refused++; if (process.argv.includes('--refused')) console.log(name, want?.error.issues[0]); continue; }
    const got = shimmed.get(name).parse(structuredClone(value));
    assert.ok(isDeepStrictEqual(got, want.data), `${name}: the shim fills ${JSON.stringify(value).slice(0, 80)} otherwise\n zod  ${JSON.stringify(want.data).slice(0, 300)}\n shim ${JSON.stringify(got).slice(0, 300)}`);
    checked++;
  }
}
for (const [kind, [ids, make]] of Object.entries(real.presets)) {
  for (const id of Object.keys(ids)) { assert.ok(isDeepStrictEqual(shim.presets[kind][1](id), make(id)), `${kind} preset ${id}: the shim fills it otherwise`); checked++; }
}
assert.ok(checked > 100, `only ${checked} parses compared`);
console.log(`zod shim: ${checked} parses as zod's (${refused} values zod refuses, not compared)`);
