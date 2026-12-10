// node exports/equivalence/scenes.test.mjs [levels...] [--no-godot]: Aya's levels exported to GLB (scenes/scenes.mjs)
// and asked a seeded batch of World queries over each: the app's World on the level as the app lays it, Babylon's on
// the GLB, and Godot's on the same GLB. Each pair's agreement and largest difference are printed; the test fails past
// TOLERANCE. The GLB's nodes stand where handedness.js puts the app's: the one mirror is Babylon's glTF serializer's.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { useBabylon, buildLevel, babylonWorld } from '../../src/engines/babylon/index.js';
import { fromEngine, turnFromEngine } from '../../src/motion/handedness.js';
import { SCENES, exportScene, sceneWorld } from '../scenes/scenes.mjs';
import { queries, answer, sorted } from './world-conformance.js';
import { godotScene, godotAnswers } from './godot.mjs';

// (m: a scene holds its points as 32-bit floats, so answers agree to what those hold)
export const TOLERANCE = 1e-4;
const args = process.argv.slice(2), names = args.filter((a) => !a.startsWith('--')), godot = !args.includes('--no-godot');

// the largest difference between two answers' numbers, Infinity where they differ otherwise (as alike reads them)
function gap(a, b) {
  if (a === null || b === null || typeof a !== 'object') return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) : a === b ? 0 : Infinity;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length ? Math.max(0, ...a.map((v, k) => gap(v, b[k]))) : Infinity;
  return Math.max(0, ...Object.keys(a).filter((k) => k !== 'id' && k !== 'frame').map((k) => gap(a[k], b[k])));
}
// a GLB's glTF JSON
const gltfOf = (path) => { const b = readFileSync(path); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')); };
// a node's name, place and turn ([x, y, z, w], q and -q one turn), to compare
const key = (name, [x, y, z, ...q]) => { const s = Math.sign(q[3] || q.find(Boolean)) || 1; return `${name} ${[x, y, z, ...q.map((v) => v * s)].map((v) => (v + 0).toFixed(4)).join(' ')}`; };

const B = await useBabylon();
let failed = false;
for (const name of names.length ? names : Object.keys(SCENES)) {
  const { level, region } = SCENES[name], { path } = await exportScene(name), scene = new B.Scene(new B.NullEngine());
  buildLevel(scene, level);
  // each node the app laid is in the GLB, in glTF's axes as handedness.js mirrors them
  const laid = scene.meshes.filter((m) => m.metadata?.tags).map((m) => key(m.name, [...fromEngine(m.position.asArray()), ...turnFromEngine((m.rotationQuaternion ?? B.Quaternion.FromEulerVector(m.rotation)).asArray())]));
  const written = gltfOf(path).nodes.filter((n) => n.extras?.tags).map((n) => key(n.name, [...(n.translation ?? [0, 0, 0]), ...(n.rotation ?? [0, 0, 0, 1])]));
  const unlike = written.sort().filter((k, i) => k !== laid.sort()[i]);
  assert.ok(written.length === laid.length && !unlike.length, `${name}: the GLB's nodes stand where the app laid them, but ${unlike.slice(0, 3)}`);

  const app = babylonWorld(scene), glb = await sceneWorld(path), batch = queries(600, 7, { ...region, ground: (x, z) => app.ground(x, z) ?? 0 }), expected = answer(app, batch);
  const engines = { babylon: answer(glb, batch), ...(godot && { godot: sorted(batch, await godotAnswers(await godotScene(path), batch)) }) };
  for (const [engine, got] of Object.entries(engines)) {
    const gaps = batch.map((q, i) => [q[0], gap(expected[i], got[i])]), most = {};
    for (const [q, g] of gaps) most[q] = Math.max(most[q] ?? 0, g);
    const within = gaps.filter(([, g]) => g < TOLERANCE).length;
    failed ||= within < batch.length;
    console.log(`${name} ${engine}: ${within} of ${batch.length} as the app's World; most ${Object.entries(most).map(([q, g]) => `${q} ${g.toExponential(1)}`).join(', ')}`);
  }
  glb.dispose();
}
process.exit(failed ? 1 : 0);
