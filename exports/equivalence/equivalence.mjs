// node exports/equivalence/equivalence.mjs [engines...] [--packages=hello,...] [--only=scenario,...]: each package's
// scenarios (packages.js) played in Node on the reference World and on each engine's, compared frame by frame
// (compare.js); prints each run's ms/frame in steady frames (scenario.js steady), its first play's and its prepare time, a table of each package's mean and the wall time, and keeps the timings for
// coverage.mjs. Exit 1 when any engine differs.
import { readFileSync, writeFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installHost } from '../runtime/host.js';
import { GameCharacter, readPackage } from '../../src/motion/game/character.js';
import { levelWorld as babylonLevel } from '../../src/engines/babylon/index.js';
import { referenceOf } from './reference.mjs';
import { steady } from './scenario.js';
import { LEVELS, SCENARIOS } from './scenarios.js';
import { pickedPackages } from './packages.js';
import { compare } from './compare.js';
import { godotLevel, godotScene, godotAsk } from './godot.mjs';
import { unityAsk } from './unity.mjs';
import { exportScene, sceneWorld } from '../scenes/scenes.mjs';

const started = performance.now(), at = (p) => fileURLToPath(new URL(p, import.meta.url));
installHost((path) => { try { return new Uint8Array(readFileSync(path.startsWith('file:') ? fileURLToPath(path) : path)); } catch { return null; } });
// (each package read once, so its move data is made once)
const packages = new Map(), timed = async (base, world, scenario) => steady(GameCharacter, packages.get(base) ?? packages.set(base, await readPackage(base)).get(base), world, scenario);
// each engine's run of a scenario: Babylon's World asked by the runtime in Node, Godot and Unity playing it with its generated runtime
// (a scenario on one of Aya's levels plays on its GLB, and its reference is the app's World on the level as the app lays it)
const glb = async ({ scene }) => (await exportScene(scene)).path;
const ENGINES = {
  babylon: async (base, scenario) => timed(base, scenario.scene ? await sceneWorld(await glb(scenario)) : await babylonLevel(LEVELS[scenario.level]), scenario),
  godot: async (base, scenario, name) => {
    await (scenario.scene ? godotScene(await glb(scenario)) : godotLevel(LEVELS[scenario.level]));
    return godotAsk({ op: 'play', package: base, scenario: name, given: scenario });
  },
  unity: async (base, scenario, name) => {
    const path = scenario.scene && await glb(scenario);
    await unityAsk(path ? { op: 'scene', path, stamp: statSync(path).mtimeMs } : { op: 'level', boxes: LEVELS[scenario.level].boxes ?? [] });
    return unityAsk({ op: 'play', package: base, scenario: name, given: scenario });
  },
};
const engines = process.argv.slice(2).filter((a) => !a.startsWith('--')), named = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const playing = Object.entries(ENGINES).filter(([e]) => !engines.length || engines.includes(e));

const timings = {}; let failed = false;
for (const { name: pkg, dir, scenarios } of pickedPackages()) {
  const base = pathToFileURL(at(`../../data/exports/packages/${dir}/`)).href;
  timings[pkg] = {};
  for (const name of scenarios.filter((n) => !named || named.includes(n))) {
    const scenario = SCENARIOS[name], reference = await timed(base, await referenceOf(scenario), scenario);
    timings[pkg][name] = { node: reference.ms };
    for (const [engine, playOn] of playing) {
      const run = await playOn(base, scenario, name), r = compare(reference, run);
      timings[pkg][name][engine] = run.ms; failed ||= !r.equivalent;
      console.log(`${pkg} ${name} ${engine}: ${r.equivalent ? 'equivalent' : 'DIFFERS'} over ${r.frames} frames, most root ${r.most.root.toExponential(1)} m, heading ${r.most.heading.toExponential(1)}, pose ${r.most.pose.toExponential(1)}${r.equivalent ? '' : `, first ${JSON.stringify(r.first)}`}; ms/frame node ${reference.ms.toFixed(3)}, ${engine} ${run.ms.toFixed(3)}; cold ${reference.cold.toFixed(3)}, ${run.cold.toFixed(3)}; prepare ms ${reference.prepare.toFixed(0)}, ${run.prepare.toFixed(0)}`);
    }
  }
}
// each package's mean ms/frame over its scenarios, by engine
const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
const means = Object.fromEntries(Object.entries(timings).map(([pkg, t]) => [pkg, Object.fromEntries(['node', ...playing.map(([e]) => e)].map((e) => [e, mean(Object.values(t).map((s) => s[e]))]))]));
console.log(`\nmean ms/frame\n${['package', 'scenarios', 'node', ...playing.map(([e]) => e)].join('\t')}`);
for (const [pkg, m] of Object.entries(means)) console.log([pkg, Object.keys(timings[pkg]).length, ...Object.values(m).map((v) => v.toFixed(3))].join('\t'));
// (merged into the timings kept, the packages played replaced, written whole as the gate plays packages at once)
const kept = at('../../data/exports/equivalence/timings.json'), read = () => { try { return JSON.parse(readFileSync(kept, 'utf8')); } catch { return {}; } };
const before = read().means ? read() : {};
mkdirSync(at('../../data/exports/equivalence/'), { recursive: true });
writeFileSync(`${kept}.${process.pid}`, JSON.stringify({ at: new Date().toISOString(), timings: { ...before.timings, ...timings }, means: { ...before.means, ...means } }, null, 1));
renameSync(`${kept}.${process.pid}`, kept);
console.log(`equivalence: ${((performance.now() - started) / 1000).toFixed(1)} s wall`);
process.exit(failed ? 1 : 0);
