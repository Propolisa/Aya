// The store's named scenes recorded into exports/store/scenes (<name>.json, <name>.bin): the fork's parity scenes and
// on demand a 20-body horde and 30 s runs (long-*) to watch for drift, stepped in Node. Re-record when the store's
// calls change: node exports/store/record.mjs [names]
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PointWorld } from '../../src/geometry/cloth/avbd/world.js';
import { recorder } from './record.js';

const OUT = fileURLToPath(new URL('./scenes/', import.meta.url));
const FORK = process.env.AVBD ? `${process.env.AVBD}/tests/store-scenes.js` : fileURLToPath(new URL('../../../ext/babylon-avbd/tests/store-scenes.js', import.meta.url));
const FRAME = 1 / 60;

export function save(name, scene, data) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}${name}.json`, JSON.stringify(scene));
  writeFileSync(`${OUT}${name}.bin`, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  console.log(`${name}: ${scene.calls.length} calls, ${(data.byteLength / 1024).toFixed(0)} KB`);
}

// a scene built by build(world), then stepped `frames` times, each frame first given every(world, ids, f)
function recorded(options, build, frames, every = () => {}) {
  const world = new PointWorld(options), r = recorder(world, options);
  const ids = build(world);
  for (let f = 0; f < frames; f++) { every(world, ids, f); world.step(FRAME); }
  return [r.scene(), r.data()];
}

async function forkScenes() {
  const { SCENES, sheet, body } = await import(pathToFileURL(FORK));
  const grip = sheet(10, { pinned: false, spacing: 0.02, height: 1.11 }).positions;
  const sway = (world, [id], f) => world.setTargets(id, grip.map((v, k) => (k % 3 === 0 ? v + 0.05 * Math.sin(f / 6) : v)), grip.map((_, k) => (k % 3 === 1 ? 1 : 0)));
  return {
    hanging: () => recorded({ iterations: 10 }, SCENES.hanging, 60),
    tethered: () => recorded({ iterations: 10 }, SCENES.tethered, 60),
    draped: () => recorded({ iterations: 10 }, SCENES.draped, 60),
    gripped: () => recorded({ iterations: 3, betaLin: 2e8 }, SCENES.gripped, 60, sway),
    layered: () => recorded({ iterations: 10 }, SCENES.layered, 60),
    soaked: () => recorded({ iterations: 10 }, SCENES.soaked, 60),
    // draped, with a second sheet of another owner joining at its 20th step, its store made a slice a frame beside
    joined: () => recorded({ iterations: 10 }, SCENES.draped, 60, (world, ids, f) => {
      if (f === 20) world.add({ ...sheet(12, { x: 3 }), owner: 1 });
      if (f >= 20) world.prepare(() => true);
    }),
    horde: () => recorded({ iterations: 3 }, body(20), 30),
    'long-draped': () => recorded({ iterations: 10 }, SCENES.draped, 1800),
    'long-gripped': () => recorded({ iterations: 3, betaLin: 2e8 }, SCENES.gripped, 1800, sway),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = process.argv.slice(2).filter((a) => !a.startsWith('--')), scenes = await forkScenes();
  for (const [name, make] of Object.entries(scenes)) if (!names.length || names.includes(name)) save(name, ...make());
}
