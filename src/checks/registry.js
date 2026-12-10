// Quality checks, registered where they live: each turns the frames of a playing character and its world into one value
// over time (a series). The same checks draw under the Timeline, are saved with recordings, and score the Gym and
// realism.mjs. Plain JavaScript, so Node runs them too.
// A check's value function is made once per run (it may keep the frames before, so call it frame after frame in order,
// each with the frame before as prev; out of order, a check needing older frames reads null until it has them again).
// A frame (the Gym recorders' frames, src/motion/runtimes) provides:
//   skeleton  { names, parents }: the joint names and each joint's parent index (-1 for the root); one object shared by
//             every frame of a character, so what is found from it is found once
//   dt        seconds since the frame before
//   at        the root [x, y, z] (y up, metres); its horizontal travel is the character's speed
//   joints    world [x, y, z] of every joint, in skeleton order
//   contact   { [joint name]: 0 to 1 } for the foot points it knows (LeftToe, LeftAnkle, RightToe, RightAnkle): down at 0.5
//   hands     [right wrist, left wrist] heights over the surface under each (m), or left out
//   move      { kind, clip } while a move (a mantle, a vault, a stop) plays, else null; row: the gait playing, if known
// The world (third argument) is the World an engine adapter answers from its live scene (motion/contracts.js), else
// null: the checks that read the world ask it (ground, ray, overlap). Checks that need no world ignore it.
import { z } from 'zod';
import { defineRefs } from '../core/refs.js';

export const checks = new Map();
/** @param {{ id: string, label: string, describe: string, unit: string, limit?: number, group?: string,
 *            settings?: import('zod').ZodObject, make: (settings: object, scope: object) => (frame: object, prev: object|null, world: object|null) => number|null }} c */
export const defineCheck = (c) => (checks.set(c.id, { settings: z.object({}), ...c }), c);
defineRefs('checks', () => [...checks.values()].map((c) => ({ id: c.id, name: c.label, describe: c.describe, settings: c.settings })));

// the latest value of each check evaluated, by id, for scripts and overlays to read
export const latest = {};
// one frame's values ({ id: number }) for the checks chosen ([{ id, settings }]), each made once with its settings and
// the scope of the frames it reads ({ names }: the joints' names, in the frames' order)
export function evaluator(chosen, scope = {}) {
  const made = chosen.map(({ id, settings }) => { const c = checks.get(id); return c && [id, c.make(c.settings.parse(settings ?? {}), scope)]; }).filter(Boolean);
  return (frame, prev, world) => { const values = Object.fromEntries(made.map(([id, value]) => [id, value(frame, prev, world)])); Object.assign(latest, values); return values; };
}
