// A Character's profile: how long each part of a step takes, as engines' scoped timers measure (Unreal's stat scopes,
// Insights' timers). Each part counts its own time, what it calls counted to the callee, so the parts add up to the step:
// a stage's world queries count as World, not the stage. Off until asked (as Unreal's stat commands), when a scope costs
// nothing but its call; on, a clock read at each scope's ends.
export const PART_GROUPS = { stage: 'Stages', layer: 'Layers', rule: 'Rules', world: 'World', runtime: 'Runtime' };

export function profiler(now = () => performance.now()) {
  let on = false, parts = new Map(), open = [], began = 0, last = { ms: 0, parts: [] };
  const close = () => {
    const [name, group, start, inner] = open.pop(), took = now() - start, part = parts.get(name) ?? parts.set(name, { group, ms: 0 }).get(name);
    part.ms += took - inner;
    if (open.length) open.at(-1)[3] += took;
  };
  // `f` timed as part `name` of `group`
  const time = (name, group, f) => function timed(...args) { if (!on) return f.apply(this, args); open.push([name, group, now(), 0]); try { return f.apply(this, args); } finally { close(); } };
  return {
    time,
    // `object` with each of its functions timed as part `name` of `group` (a view of it: its fields read through)
    each(name, group, object) {
      if (!object) return object;
      const timed = new Map();
      return new Proxy(object, { get(o, k) { const v = o[k]; if (typeof v !== 'function') return v; return timed.get(v) ?? timed.set(v, time(name, group, v.bind(o))).get(v); } });
    },
    enable(v) { on = v; },
    begin() { if (!on) return; parts = new Map(); open = [['runtime', 'runtime', now(), 0]]; began = open[0][2]; },
    end() { if (!on) return last; close(); last = { ms: now() - began, parts: [...parts].map(([name, { group, ms }]) => ({ name, group, ms })) }; return last; },
    // the last step's: its time (ms) and its parts' own times, [{ name, group, ms }]
    last: () => last,
  };
}
