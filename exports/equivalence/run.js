// One scenario played by a runtime (the bundle's exports, or the sources) on the reference level World
import { levelWorld } from './level.js';
import { steady } from './scenario.js';
import { LEVELS, SCENARIOS } from './scenarios.js';

export async function runScenario({ GameCharacter, readPackage }, base, name, world = levelWorld(LEVELS[SCENARIOS[name].level])) {
  return { name, ...steady(GameCharacter, await readPackage(base), world, SCENARIOS[name]) };
}
