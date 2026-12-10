// The checks on a live character, as the 3D Viewport plays it or the Timeline's history replays it: made once with the
// checks enabled, then called each frame with the character's frame and its world (registry.js says what both carry).
import { checks } from './registry.js';

// each frame, what every check enabled ([{ id, settings }]) reads, by id: a reading's value is the check's value
export function liveChecks(chosen) {
  const made = chosen.flatMap(({ id, settings }) => {
    const c = checks.get(id); if (!c) return [];
    const parsed = c.settings.parse(settings ?? {}), read = c.read?.(parsed), value = !read && c.make(parsed);
    return [[id, read ?? ((f, p, w) => { const v = value(f, p, w); return v === null ? null : { value: v }; })]];
  });
  let prev = null;
  return (frame, world) => { const out = Object.fromEntries(made.map(([id, read]) => [id, read(frame, prev, world)])); prev = frame; return out; };
}
