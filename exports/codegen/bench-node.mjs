// Node's best of N on a scenario, as the C# Scenario runner measures: node exports/codegen/bench-node.mjs <package url/>
// <scenario> [repeats] [recording.json] (a scene's scenario played on its World's recorded answers, equivalence/record.mjs)
import { register } from 'node:module';
register('./fuzz/shims.mjs', import.meta.url);
import { readFileSync } from 'node:fs';
import { installHost } from '../runtime/host.js';
import { levelWorld } from '../equivalence/level.js';
import { recordedWorld } from '../equivalence/recorded.js';
import { play, ready } from '../equivalence/scenario.js';
import { LEVELS, SCENARIOS } from '../equivalence/scenarios.js';
installHost((path) => { try { return new Uint8Array(readFileSync(path.replace(/^file:\/\/\/?/, ''))); } catch { return null; } });
const { GameCharacter, readPackage } = await import('../../src/motion/game/character.js');
const [base, name, n = 10, recorded] = process.argv.slice(2), scenario = SCENARIOS[name];
const world = recorded ? recordedWorld(JSON.parse(readFileSync(recorded, 'utf8'))) : levelWorld(LEVELS[scenario.level]);
// (the package read once, so its move data is made once, before the first timed play)
const pkg = await readPackage(base);
let best = Infinity, total = 0, prepare = 0;
for (let r = 0; r < n; r++) {
  const p = performance.now(), c = ready(new GameCharacter(pkg));
  if (!r) prepare = performance.now() - p;
  const t0 = performance.now(), frames = play(c, world, scenario), ms = (performance.now() - t0) / frames.length;
  best = Math.min(best, ms); total += ms;
}
console.log(`node ${name}: best ${best.toFixed(3)} ms/frame, mean ${(total / n).toFixed(3)} over ${n} runs (prepare ${prepare.toFixed(0)} ms)`);
