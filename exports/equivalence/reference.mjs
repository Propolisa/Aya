// The World a scenario is judged on: the reference level World, or for a scenario on one of Aya's levels the app's World
// on the level as the app lays it
import { levelWorld as babylonLevel } from '../../src/engines/babylon/index.js';
import { levelWorld } from './level.js';
import { LEVELS } from './scenarios.js';
import { SCENES } from '../scenes/scenes.mjs';

export const referenceOf = async (scenario) => (scenario.scene ? babylonLevel(SCENES[scenario.scene].level) : levelWorld(LEVELS[scenario.level]));
