// Triggers, as Enhanced Input's: when a binding's value reaches its action. Each binding keeps its trigger's state
// from frame to frame. A step sees the binding's value, how far it is pushed (`actuation`), the presses its controls
// had since the last frame (a key tapped between two frames still counts), key repeats, dt, rest(path): whether
// another control of the same device is at rest, and stick(path): where a stick of the same device points.
import { z } from 'zod';

export const triggers = new Map();
/** @param {{ kind: string, label: string, describe: string, settings: import('zod').ZodObject, step: (state: object, input: object, settings: object) => number|number[] }} t */
export const defineTrigger = (t) => (triggers.set(t.kind, t), t);

const THRESHOLD = z.number().min(0).max(1).default(0.5).meta({ description: 'How far the control is pushed before it counts' });
// (a press this frame: a down event since the last, or the push crossing the threshold)
const pressedNow = (state, { actuation, presses }, threshold) => { const on = actuation > threshold, now = presses > 0 || (on && !state.on); state.on = on; return now; };

defineTrigger({
  kind: 'held', label: 'Held', describe: 'Its value, while the control is pushed past the threshold',
  settings: z.object({ threshold: THRESHOLD.default(0) }),
  step: (_, { value, actuation }, { threshold }) => (actuation > threshold ? value : 0),
});

defineTrigger({
  kind: 'pressed', label: 'Pressed', describe: 'On the frame the control is pressed',
  settings: z.object({ threshold: THRESHOLD, repeat: z.boolean().default(false).meta({ description: "A held key's repeats count as presses too" }) }),
  step: (state, input, { threshold, repeat }) => +(pressedNow(state, input, threshold) || (repeat && input.repeats > 0)),
});

defineTrigger({
  kind: 'toggle', label: 'Toggle', describe: 'Each press turns it on or off; it turns off too when the off control comes to rest',
  settings: z.object({ threshold: THRESHOLD, off: z.string().default('').meta({ description: 'A control of the same device that turns it off at rest (the stick whose click sprints)' }),
    rest: z.number().min(0).max(1).default(0.15).meta({ description: 'How far the off control is pushed at most at rest' }) }),
  step: (state, input, { threshold, off, rest }) => {
    if (pressedNow(state, input, threshold)) state.toggled = !state.toggled;
    if (off && input.rest(off, rest)) state.toggled = false;
    return +!!state.toggled;
  },
});

defineTrigger({
  kind: 'tap', label: 'Tap', describe: 'On release, when the control was held no longer than the time',
  settings: z.object({ threshold: THRESHOLD, time: z.number().min(0.05).max(2).default(0.2).meta({ description: 's' }) }),
  step: (state, { actuation, presses, dt }, { threshold, time }) => {
    const on = actuation > threshold, held = state.held ?? (presses ? 0 : undefined), tapped = !on && held !== undefined && held <= time;
    state.held = on ? (state.held ?? 0) + dt : undefined;
    return +tapped;
  },
});

defineTrigger({
  kind: 'buffered', label: 'Buffered Press', describe: 'A press kept on for the time after it, as action games buffer the next input',
  settings: z.object({ threshold: THRESHOLD, time: z.number().min(0).max(1).default(0.2).meta({ description: 's' }) }),
  step: (state, input, { threshold, time }) => {
    state.left = pressedNow(state, input, threshold) ? time : Math.max(0, (state.left ?? 0) - input.dt);
    return +(state.left > 0);
  },
});

// a wheel's slot a stick points into, the first straight up, counting clockwise; -1 at rest
export const slotOf = ([x, y], slots, least = 0.5) => (Math.hypot(x, y) < least ? -1 : Math.round((Math.atan2(x, y) / (2 * Math.PI)) * slots + slots) % slots);

defineTrigger({
  kind: 'wheel', label: 'Wheel', describe: "A slot of a radial wheel, as games pick items and emotes: the control held opens the wheel, the stick points at a slot, and letting go on this one picks it",
  settings: z.object({
    threshold: THRESHOLD,
    stick: z.string().default('gamepad/rightStick').meta({ description: 'The stick that points at a slot: a control of the same device' }),
    slot: z.number().int().min(0).default(0).meta({ description: 'Its slot: the first straight up, counting clockwise' }),
    slots: z.number().int().min(2).max(12).default(8).meta({ description: 'How many slots the wheel has' }),
    hold: z.number().min(0).max(5).default(0).meta({ description: 'How long a pick stays on, s: none for a press, longer for what its action does held' }),
    toggle: z.boolean().default(false).meta({ description: 'Each pick turns it on or off instead' }),
    icon: z.string().default('').meta({ description: 'The icon over its name on the wheel, a Lucide icon by name (none: the name alone)' }),
  }),
  step: (state, { actuation, dt, stick }, { threshold, stick: path, slot, slots, hold, toggle }) => {
    const on = actuation > threshold, at = on ? slotOf(stick(path), slots) : -1;
    if (at >= 0) state.pick = at;
    const picked = !on && !!state.open && state.pick === slot;
    if (!on) state.pick = -1;
    state.open = on;
    if (toggle) return +!!(state.toggled = picked !== !!state.toggled);
    state.left = picked ? Math.max(hold, dt) : Math.max(0, (state.left ?? 0) - dt);
    return +(state.left > 0);
  },
});
