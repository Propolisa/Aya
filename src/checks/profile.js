// Profiling, apart from the quality checks: how long each frame and each step of the Character playing take, and each
// part's share of the step (profile.js: a stage's methods, the layers, the rules, the World's queries, the rest of the
// runtime), as a profiler's timers show them. Measured live: a frame kept before one is turned on has none.
import { defineCheck } from './registry.js';
import { FRAME_STAGES } from '../motion/compile.js';

const timed = (id, label, describe, limit) => defineCheck({ id: `profile-${id}`, label, describe, unit: 'ms', group: 'profile', ...(limit && { limit }), make: () => (frame) => frame.profile?.[id] ?? null });
// (a 60 Hz frame's time; a step's share of it)
timed('frame', 'Frame time', "The engine's whole frame: the steps, drawing and the rest of the page", 16.7);
timed('step', 'Step time', "One step of the Character's runtime, all its parts", 4);

const SHARES = [...FRAME_STAGES.map((stage) => [stage, `${stage[0].toUpperCase()}${stage.slice(1)} stage`, `The ${stage} stage's methods`]),
  ['layer', 'Layers', 'The layer stack, every layer'], ['rule', 'Rules', "The rules' situations and checks"],
  ['world', 'World queries', 'The World asked for ground, rays, sweeps and markup'], ['runtime', 'Runtime', 'The rest of the step: the runtime between its parts']];
for (const [id, label, describe] of SHARES) {
  defineCheck({ id: `profile-${id}`, label, describe: `${describe}, as a share of the step's time`, unit: '%', group: 'profile',
    make: () => (frame) => (frame.profile?.step ? 100 * (frame.profile[id] ?? 0) / frame.profile.step : null) });
}
