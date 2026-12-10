// Modifiers, as Enhanced Input's (Unity's processors): each turns a binding's value on its way to its action, in the
// order the binding lists them. A value is a number or [x, y]. `parts` takes a binding's controls one by one (four
// keys as one stick), where the others take the strongest of them. ctx: { speeds, camera: { ahead, right }, held(action) }.
import { z } from 'zod';

export const modifiers = new Map();
/** @param {{ kind: string, label: string, describe: string, settings: import('zod').ZodObject, parts?: boolean, apply: (value: number|number[], settings: object, ctx: object) => number|number[] }} m */
export const defineModifier = (m) => (modifiers.set(m.kind, m), m);

export const lengthOf = (v) => (typeof v === 'number' ? Math.abs(v) : Math.hypot(...v));
export const scaled = (v, k) => (typeof v === 'number' ? v * k : v.map((x) => x * k));
const perAxis = (v, f) => (typeof v === 'number' ? f(v, 0) : v.map(f));
const clamp01 = (x) => Math.min(1, Math.max(0, x));

defineModifier({
  kind: 'deadzone', label: 'Dead Zone', describe: 'Ignores a push under lower and counts one over upper as full, rescaling between, as a stick rests a little off its centre',
  settings: z.object({ lower: z.number().min(0).max(1).default(0.15), upper: z.number().min(0).max(1).default(1),
    radial: z.boolean().default(true).meta({ description: "A stick's push measured as its length (true) or each axis on its own" }) }),
  apply: (v, { lower, upper, radial }) => {
    const rescale = (x) => clamp01((Math.abs(x) - lower) / (upper - lower || 1));
    if (radial || typeof v === 'number') { const l = lengthOf(v); return l ? scaled(v, rescale(l) / l) : v; }
    return v.map((x) => Math.sign(x) * rescale(x));
  },
});

defineModifier({
  kind: 'curve', label: 'Response Curve', describe: 'Raises the push to a power, so a light push asks for less (over 1) or more (under 1)',
  settings: z.object({ exponent: z.number().min(0.1).max(5).default(2) }),
  apply: (v, { exponent }) => { const l = lengthOf(v); return l ? scaled(v, l ** (exponent - 1)) : v; },
});

defineModifier({
  kind: 'scale', label: 'Scale', describe: 'Multiplies each axis',
  settings: z.object({ x: z.number().default(1), y: z.number().default(1) }),
  apply: (v, { x, y }) => perAxis(v, (a, i) => a * (i ? y : x)),
});

defineModifier({
  kind: 'invert', label: 'Invert', describe: 'Flips the axes asked, as an inverted look',
  settings: z.object({ x: z.boolean().default(false), y: z.boolean().default(true) }),
  apply: (v, { x, y }) => perAxis(v, (a, i) => ((i ? y : x) ? -a : a)),
});

defineModifier({
  kind: 'wasd', label: 'WASD to Axis2', parts: true, describe: 'Four keys, up, down, left and right, as one stick: opposite keys cancel, and a diagonal is as long as a straight push',
  settings: z.object({ normalize: z.boolean().default(true) }),
  apply: (parts, { normalize }) => {
    const [up = 0, down = 0, left = 0, right = 0] = parts.map(lengthOf), v = [right - left, up - down], l = Math.hypot(...v);
    return normalize && l ? scaled(v, 1 / l) : v;
  },
});

defineModifier({
  kind: 'camera', label: 'Camera Relative', describe: "Turns a stick's push into the ground plane of the camera's view: up is the way it looks",
  settings: z.object({}),
  apply: ([u, v], _, { camera: { ahead, right } }) => [ahead[0] * v + right[0] * u, ahead[1] * v + right[1] * u],
});

const SPEED = z.enum(['walk', 'run', 'fastest']);
defineModifier({
  kind: 'speed', label: 'Speed', describe: 'Turns a push into m/s: a full push asks the full speed, or the chorded one while the chord action is held',
  settings: z.object({ full: SPEED.default('run').meta({ description: 'The speed a full push asks: walk (the Walk speed setting), run or fastest' }),
    chord: z.string().default('freerun').meta({ description: 'An action that, held, asks the chorded speed instead' }),
    chorded: SPEED.default('fastest') }),
  apply: (v, { full, chord, chorded }, { speeds, held }) => scaled(v, speeds[chord && held(chord) ? chorded : full]),
});
