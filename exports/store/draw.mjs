// The draw prep (avbd/draw.js) on a store scene: its draw tables packed for the engines (<name>.drawn.json and .bin),
// from an app scene's cloth (record-app.mjs) or each square sheet of a fork scene; a check that the kernel draws as
// the app does; and Node's drawn vertices at the frames an engine is compared at. node exports/store/draw.mjs [sophie-walk]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { drawTables, drawRunner } from '../../src/geometry/cloth/avbd/draw-layout.js';
import { storeScene } from './replay.js';
import { loadScene, DRAW_EVERY } from './scenes.mjs';

const DIR = fileURLToPath(new URL('./scenes/', import.meta.url));
const read = (name) => JSON.parse(readFileSync(`${DIR}${name}.draw.json`, 'utf8'));
// (each part's vertices after those of the parts before it)
const packed = (parts, of) => parts.flatMap((p, k) => of(p).map((v) => v + parts.slice(0, k).reduce((n, q) => n + q.points.length, 0)));

// each square sheet of a fork scene a part, from the step after its sets are added, eased in from its skin
function sheets(name) {
  const { scene, data } = loadScene(name), played = storeScene(scene, data);
  played.next();
  const parts = [];
  for (const id of played.world.sets.keys()) {
    const points = Array.from(played.world.pointsOf(id)), side = Math.round(Math.sqrt(points.length));
    if (side * side !== points.length) continue;
    const triangles = [];
    for (let y = 0; y + 1 < side; y++) for (let x = 0; x + 1 < side; x++) { const a = y * side + x; triangles.push(a, a + 1, a + side, a + 1, a + side + 1, a + side); }
    parts.push({ points, pins: points.map((_, k) => (k < side ? 0 : 1)), triangles, sign: 1, share: 0, aim: 1 });
  }
  return { parts, indices: packed(parts, (p) => p.triangles), uvs: null, from: 2 };
}
// an app scene's cloths, from its first recorded frame
function appParts(name) {
  const body = JSON.parse(readFileSync(`${DIR}${name}.body.json`, 'utf8')), parts = read(name).parts.map((p, k) => ({ ...p, share: body.shares[0][k], aim: 1 }));
  const uvs = parts.every((p) => p.uvs) ? parts.flatMap((p) => p.uvs) : null;
  return { parts, indices: packed(parts, (p) => p.indices), uvs, from: body.steps[0] };
}

/** The packed tables of a scene's parts, written for the engines: { offsets, sizes, counts, indices, uvs, meshes, owners, triangles, from }. */
export function writeDrawn(name) {
  const { parts, indices, uvs, from } = existsSync(`${DIR}${name}.draw.json`) ? appParts(name) : sheets(name);
  const { layout, arrays } = drawTables(parts);
  const meshes = parts.map((p) => p.mesh ?? 'Cloth'), owners = parts.map((p) => p.owner ?? 0), triangles = parts.map((p) => (p.indices ?? p.triangles).length);
  writeFileSync(`${DIR}${name}.drawn.json`, JSON.stringify({ offsets: layout.offsets, sizes: layout.size, counts: layout.counts, indices, uvs, meshes, owners, triangles, from }));
  writeFileSync(`${DIR}${name}.drawn.bin`, Buffer.concat([arrays.DF, arrays.DI].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength))));
  return { layout, arrays };
}

/** The kernel on each of the app's cloths at its own frame: the largest position and normal gaps from what it drew. */
export function checkApp(name) {
  return read(name).parts.map(({ check, ...part }) => {
    const W = { x: Float32Array.from(check.x), target: Float32Array.from(check.target), normal: Float32Array.from(check.normal) };
    const tables = drawTables([{ ...part, points: check.particles, share: check.share, aim: check.share }]), out = tables.arrays.DO;
    drawRunner(W, tables).run(0);
    let position = 0, normal = 0;
    for (let v = 0; v < check.particles.length; v++)
      for (let e = 0; e < 3; e++) {
        position = Math.max(position, Math.abs(out[8 * v + e] - check.positions[3 * v + e]));
        normal = Math.max(normal, Math.abs(out[8 * v + 4 + e] - check.normals[3 * v + e]));
      }
    return { part: part.name, vertices: check.particles.length, points: check.x.length / 3, position, normal };
  });
}

/** Node's drawn vertices: the scene replayed on the CPU, drawn after each step from the first kept one, every `every`th kept. */
export function nodeDrawn(name, every = DRAW_EVERY(name)) {
  const { scene, data } = loadScene(name), tables = writeDrawn(name);
  const drawn = JSON.parse(readFileSync(`${DIR}${name}.drawn.json`, 'utf8')), played = storeScene(scene, data), frames = [];
  let runner = null;
  while (played.next()) {
    if (played.steps === drawn.from - 1) runner = drawRunner(played.world.W, tables);
    if (played.steps < drawn.from) continue;
    runner.run(1 / 60);
    if ((played.steps - drawn.from) % every === 0) frames.push(Float32Array.from(tables.arrays.DO));
  }
  return frames;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const name = process.argv[2] ?? 'sophie-walk';
  if (existsSync(`${DIR}${name}.draw.json`)) console.log('app frame', checkApp(name));
  const t = performance.now(), frames = nodeDrawn(name);
  console.log(`node: ${frames.length} frames kept in ${((performance.now() - t) / 1000).toFixed(1)} s`);
}
