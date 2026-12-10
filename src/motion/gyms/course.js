// The course gym: the town (?world=town) and its course's traversal scenarios (src/motion/gyms/scenarios.js), each a
// tape turned into the Gym's legs and taps, with what it must do, grouped by the action it tests. Every runtime
// plays the same tapes, so the parity scoreboard reads, action by action, what each runtime does.
import { z } from 'zod';
import { defineGenerator } from '../gym.js';
import { COURSE } from './scenarios.js';
import { stylesOf } from '../../input/intent.js';

// the course's traversal scenarios by the action each tests (the rest are locomotion and interaction)
export const COURSE_ACTIONS = {
  vault: ['bench, freerun', 'low wall, freerun', 'rails 0.6, 0.9, 1.0, freerun', 'freerunning crouched into the low wall'],
  onto: ['terrace ledge 0.9, freerun', 'dock 1.2, freerun', 'crate then roof, freerun', 'car, freerun'],
  climb: ['garden wall, freerun'],
  drop: ['off the terrace, walking', 'off the shop roof, freerun'],
  gap: ['gaps from the dock, freerun', 'house roof onto the red roof, freerun'],
  jump: ['jump standing, three times', 'jump walking, twice', 'jump running, twice', 'jump freerunning, twice', 'running past a bench jumps, not sits', 'jumping during a stop'],
  'walking takes steps only': ['terrace ledge, walking stops', 'bench, walking stops', 'through the gate, walking'],
  stairs: ['staircase, walking', 'staircase, running up', 'staircase, running down', 'dock stairs, walking'],
  'ramps and slopes': ['ramp, walking', 'down the street, walking'],
  balance: ['along the garden wall, balancing'],
  tree: ['climbing the tree, letting go'],
  route: ['goal: shop roof, freerun', 'goal: shop roof, walking (out of reach)', 'goal: courtyard, walking (the gate)', 'goal: dock top, walking (its stairs)',
    'goal: block top, freerun', 'goal: high roof across the gaps, freerun', 'goal: lower square, walking', 'goal: out the south gate to the bridge, walking'],
};
// (a gap jump counts as the move its landing makes: a jump, onto or down; a mantle or a high step as
// onto, a drop as down, as the presets name those rules)
const ALIASES = { jump: ['gap'], onto: ['gap', 'mantle', 'step'], down: ['gap', 'drop'] };
const aliased = (moves) => moves && Object.fromEntries(Object.entries(moves).map(([k, n]) => [[k, ...(ALIASES[k] ?? [])].join('|'), n]));

const round = (v) => +v.toFixed(3);
// (a traversal's tape ends with the stick let go for SETTLE s, as the ledges gym's do, so a move under way plays out before
// its end is judged)
const SETTLE = 1.5, SETTLED = ['vault', 'onto', 'climb', 'drop', 'gap'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// a course tape (course.mjs) as a scenario's legs, taps and goal: each run of frames asking the same as one leg
export function scenarioOfTape(id, name, { start, frames }, want, action) {
  const legs = [], taps = []; let t = 0;
  for (const [dt, f] of frames) {
    const style = stylesOf(f), leg = [dt, f.move, style, f.facing ?? null], last = legs.at(-1);
    if (last && same(last.slice(1), leg.slice(1))) last[0] += dt; else legs.push(leg);
    if (f.jump) taps.push([round(t), 'jump']);
    if (f.use) taps.push([round(t), 'use']);
    t += dt;
  }
  const goal = frames.find(([, f]) => f.goal)?.[1].goal, last = legs.at(-1);
  if (SETTLED.includes(action) && last) legs.push([SETTLE, [0, 0], last[2], last[3]]);
  return { id, name, start: start.position, heading: start.heading, legs: legs.map(([s, ...rest]) => [round(s), ...rest]), taps, ...(goal && { goal }), action, want: { ...want, ...(want.moves && { moves: aliased(want.moves) }) } };
}
const idOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

defineGenerator({
  name: 'course', describe: "The town and its course's traversal scenarios, grouped by the action each tests: the parity test",
  settings: z.object({ only: z.string().default('').meta({ description: 'A pattern of scenario names to keep; all when empty' }) }),
  make: ({ only }) => ({
    level: { world: 'town', boxes: [], start: [0, 0, 0] },
    scenarios: Object.entries(COURSE_ACTIONS).flatMap(([action, names]) => names.filter((n) => !only || new RegExp(only).test(n)).map((n) => scenarioOfTape(idOf(n), n, COURSE[n][0], COURSE[n][1], action))),
  }),
});
