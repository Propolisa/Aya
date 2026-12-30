// A player's Input Actions for one frame, as Enhanced Input evaluates them: each of its maps' bindings read on each of
// its devices of the map's kind, through the binding's modifiers and trigger, then the bindings of an action combined.
// Maps of a higher priority come first and claim their controls: a lower map's binding on a claimed control is
// skipped, so a context stacked on top (a seat, a menu) takes the buttons it binds. Maps of one priority share theirs, as a
// Skillset's Input Maps stack beside the Character's own.
import { actions, ZERO } from './actions.js';
import { lengthOf, modifiers, scaled } from './modifiers.js';
import { triggers } from './triggers.js';

const parsed = new WeakMap();
// a modifier's or trigger's settings with its kind's defaults filled in
export function settingsOf(registry, step) {
  if (!parsed.has(step)) parsed.set(step, registry.get(step.kind)?.settings.safeParse(step.settings ?? {}).data ?? {});
  return parsed.get(step);
}

const strongest = (values) => values.reduce((a, v) => (lengthOf(v) > lengthOf(a) ? v : a));
// the bindings' values summed, no longer than the longest: two keys asking one way ask it once, opposite ones cancel
export function combine(values, zero) {
  if (!values.length) return zero;
  const sum = values.reduce((a, v) => (typeof a === 'number' ? a + v : a.map((x, i) => x + v[i])));
  const most = Math.max(...values.map(lengthOf)), l = lengthOf(sum);
  return l > most ? scaled(sum, most / l) : sum;
}
// a value as an action of a type holds it
const asType = (v, type) => (type === 'axis2' ? (typeof v === 'number' ? [v, 0] : v) : typeof v === 'number' ? v : type === 'button' ? lengthOf(v) : v[0]);

// the bindings each action has on these devices, those on controls a higher map claimed left out
function bindingsOf(maps, devices) {
  const bound = new Map(), claimed = new Set();
  let level = null, claims = [];
  for (const map of [...maps].sort((a, b) => b.priority - a.priority)) {
    if (map.priority !== level) { claims.forEach((p) => claimed.add(p)); claims = []; level = map.priority; }
    for (const device of devices.filter((d) => d.kind === map.device)) {
      for (const binding of map.bindings) {
        const paths = binding.controls.map((c) => `${device.id} ${c}`);
        if (paths.some((p) => claimed.has(p))) continue;
        claims.push(...paths);
        (bound.get(binding.action) ?? bound.set(binding.action, []).get(binding.action)).push({ binding, device, key: `${map.id} ${binding.name} ${device.id}` });
      }
    }
  }
  return bound;
}

/** maps: the player's Input Maps; devices: [{ id, kind, frame: { value(path), presses(path), repeats(path) } }], each
 * frame read once for this frame; state: a Map the player keeps between frames; ctx: { dt, speeds, camera }.
 * @returns {Record<string, number|number[]>} each action's value */
export function evaluate(maps, devices, state, ctx) {
  const bound = bindingsOf(maps, devices), values = new Map(), within = new Set();
  // an action on offer now (ctx.claims) takes its controls: other actions bound to them stay quiet, as a context button
  const claimed = new Set([...bound].filter(([id]) => ctx.claims?.has(id)).flatMap(([, list]) => list.flatMap((e) => e.binding.controls)));
  const heard = (id) => (bound.get(id) ?? []).filter((e) => ctx.claims?.has(id) || !e.binding.controls.some((c) => claimed.has(c)));
  const value = (id) => {
    const type = actions.get(id)?.type ?? ctx.types?.[id] ?? 'button';
    if (values.has(id) || within.has(id)) return values.get(id) ?? ZERO[type];
    within.add(id);
    values.set(id, combine(heard(id).map((e) => asType(bindingValue(e), type)), ZERO[type]));
    return values.get(id);
  };
  const modifierCtx = { ...ctx, held: (id) => lengthOf(value(id)) > 0 };
  function bindingValue({ binding, device: { frame }, key }) {
    const parts = binding.controls.map((c) => frame.value(c) ?? 0);
    let v = parts.length > 1 ? { parts } : parts[0];
    for (const step of binding.modifiers) {
      const m = modifiers.get(step.kind);
      if (!m) continue;
      if (v.parts && !m.parts) v = strongest(v.parts);
      v = m.apply(v.parts ?? (m.parts ? [v] : v), settingsOf(modifiers, step), modifierCtx);
    }
    if (v.parts) v = strongest(v.parts);
    const trigger = triggers.get(binding.trigger.kind) ?? triggers.get('held'), count = (f) => binding.controls.reduce((n, c) => n + (f(c) ?? 0), 0);
    const kept = state.get(key) ?? state.set(key, {}).get(key);
    return trigger.step(kept, { value: v, actuation: lengthOf(v), presses: count(frame.presses), repeats: count(frame.repeats), dt: ctx.dt ?? 0,
      rest: (path, most) => lengthOf(frame.value(path) ?? 0) <= most, stick: (path) => frame.value(path) ?? [0, 0] }, settingsOf(triggers, binding.trigger));
  }
  for (const id of new Set([...actions.keys(), ...bound.keys()])) value(id);
  return Object.fromEntries(values);
}
