// Drivers, as Blender's: a value of a Character (a layer's weight, a setting, a rule's input) set each frame by a small
// expression of what it does and is asked, eased over `smooth` seconds. An expression reads the runtime's values (speed,
// asked, latent, turn, jump, use, held, air, time), gameplay's (set with driver.set_var) and its own variables, each the
// number at a data path of the project. Parsed, never run as code (ui/props/expression.js).
import { z } from 'zod';
import { evaluate } from '../ui/props/expression.js';
import { getAt, parsePath, setAt } from '../core/paths.js';

export const Driver = z.object({
  path: z.string().meta({ description: 'The data path it drives: characters["hero"].layers[0].weight, rules["ledge"].height' }),
  expr: z.string().default('1').meta({ description: 'Its expression: + - * / ^, min, max, clamp, sin and its variables' }),
  smooth: z.number().min(0).max(5).default(0.15).meta({ description: 'Seconds it eases toward its expression over' }),
  vars: z.record(z.string(), z.string()).default({}).meta({ description: 'Variables it reads, each the value at a data path' }),
});
export const DRIVER_VALUES = { speed: 'm/s it travels', asked: 'm/s it is asked to travel', latent: 'how fast its latent point moves', turn: 'rad/s it turns',
  jump: '1 while jump is asked', use: '1 while use is asked', held: 'contact points held', air: '1 in the air', time: 's played' };

// what an expression reads now: the runtime's values, gameplay's, and each variable's data path
export function scopeOf(driver, live, data, game = {}) {
  const intent = live?.intent ?? {}, own = Object.fromEntries(Object.entries(driver.vars).map(([name, path]) => [name, +getAt(data, parsePath(path)) || 0]));
  return { speed: live?.speed ?? 0, asked: Math.hypot(...(intent.velocity ?? [0, 0])), latent: live?.latentSpeed ?? 0, turn: live?.turnRate ?? 0,
    jump: +(intent.action === 'jump'), use: +(intent.action === 'use'), held: live?.held ?? 0, air: +!!live?.airborne, time: live?.time ?? 0, ...game, ...own };
}
// a driver's value now: its expression eased from where it was (none: at once); an expression that fails keeps it
export function driverValue(driver, scope, was, dt) {
  let goal; try { goal = evaluate(driver.expr, scope); } catch { return was ?? null; }
  return was == null || !driver.smooth ? goal : was + (goal - was) * (1 - Math.exp(-dt / driver.smooth));
}
// the project's data with each driven path set to its value; a path that holds nothing now (its layer gone) is left
export const drivenData = (data, drivers, values) => drivers.reduce((d, driver, i) => {
  const keys = parsePath(driver.path);
  return values[i] == null || getAt(d, keys) === undefined ? d : setAt(d, keys, values[i]);
}, data);
