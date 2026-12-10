// A move's feet over its own floor where they touch down, as motion warping marks its contacts: each touch down's lowest
// sole (the lower of its touching points over its rest: an ankle `rest`, a toe `toe` m), never under the floor; a touch
// down over MOST m is onto something its recording stood on, not its floor, and is passed over. Lower at the next touch
// down, it is eased there over the flight between, as a root is warped down onto its landing over the fall; higher, it
// is eased there over the touch down before, on the ground, so the flight is never held up against gravity. A root
// lowered by it lands each contact on the ground at its contact time.
import { ModelBody, CONTACT_POINTS, contactOf } from './body.js';

const GRID = 1 / 60, ON = 0.5, MOST = 0.3, kept = new WeakMap(), bodies = new WeakMap();
const smooth = (s) => { const t = Math.max(0, Math.min(1, s)); return t * t * (3 - 2 * t); };

// the lowest touching sole at each GRID s of a move's clock (NaN in the air)
function touches(model, m, rest, toe) {
  const body = bodies.get(model) ?? bodies.set(model, Object.assign(new ModelBody(model.skeleton), { heading: 0, base: 0 })).get(model);
  const C = model.channels, x = new Float64Array(C), bones = CONTACT_POINTS.map((p) => model.skeleton.names.indexOf(p)), n = Math.ceil(m.duration / GRID) + 1;
  return Array.from({ length: n }, (_, i) => {
    m.sample(Math.min(i * GRID, m.duration), x);
    const at = body.fk(x, [0, 0, 0]).at;
    return Math.min(...CONTACT_POINTS.flatMap((p, k) => (x[contactOf(C, k)] >= ON ? [at[bones[k]][1] - (p.endsWith('Toe') ? toe : rest)] : [])));
  });
}

// how far a move's feet stand over its floor at `t` s of its clock, m
export function solesOf(model, m, rest, toe) {
  const key = `${rest} ${toe}`, mine = kept.get(m) ?? kept.set(m, {}).get(m);
  if (mine[key]) return mine[key];
  const sole = touches(model, m, rest, toe), found = [];
  sole.forEach((v, i) => { if (!Number.isFinite(v)) return; const last = found.at(-1); if (last?.to === i - 1) Object.assign(last, { to: i, low: Math.min(last.low, v) }); else found.push({ from: i, to: i, low: v }); });
  const spans = found.filter((s) => s.low <= MOST).map((s) => ({ ...s, low: Math.max(0, s.low) }));
  spans.forEach((s, k) => { s.start = s.low; s.end = Math.min(s.low, spans[k + 1]?.low ?? s.low); });
  const eased = (a, b, i, from, to) => a + (b - a) * smooth((i - from) / Math.max(1, to - from));
  const floor = sole.map((_, i) => {
    const k = spans.findIndex((s) => s.to >= i), on = spans[k], before = spans[k - 1];
    if (!on) return spans.at(-1)?.end ?? 0;
    if (i >= on.from) return eased(on.start, on.end, i, on.from, on.to);
    return before ? eased(before.end, on.start, i, before.to, on.from) : on.start;
  });
  return (mine[key] = (t) => { const u = Math.max(0, Math.min(floor.length - 1, t / GRID)), i = Math.min(floor.length - 2, Math.floor(u)); return floor.length < 2 ? floor[0] ?? 0 : floor[i] + (floor[i + 1] - floor[i]) * (u - i); });
}
