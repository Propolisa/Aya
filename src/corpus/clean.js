// A clip's frames as a decision keeps them (src/checks/clips.js Decision): each repaired span rebuilt from the
// frames either side of it, then trimmed. The frames' own fields, such as props, ride along, and the list's own too.
// Repaired spans and the decision's `weights` ([from, to, weight, bone names?], the checks' flagged spans and the
// owner's mask) lower the joints' weights (weights.js); `names`, the skeleton's bones.
import { WEIGHT, weightsOf, lower } from './weights.js';

const slerp = (a, b, t) => {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = d < 0 ? -1 : 1, angle = Math.acos(Math.min(1, d * s));
  if (angle < 1e-6) return a.slice();
  const ka = Math.sin((1 - t) * angle) / Math.sin(angle), kb = s * Math.sin(t * angle) / Math.sin(angle);
  return a.map((x, k) => x * ka + b[k] * kb);
};
export function cleaned(frames, { keep, repair = [], weights = [] }, names = null) {
  const out = frames.slice(), B = frames[0]?.q.length ?? 0, w = frames.weights || repair.length || weights.length ? weightsOf(frames, B).slice() : null;
  for (const [a, b] of repair) lower(w, B, a, b, WEIGHT.repaired);
  for (const [a, b, weight, bones] of weights) lower(w, B, a, b, weight, names && bones?.length ? bones.map((n) => names.indexOf(n)) : null);
  for (const [a, b] of repair) {
    const before = frames[a - 1], after = frames[b + 1]; if (!before || !after) continue;
    for (let i = a; i <= b; i++) { const t = (i - a + 1) / (b - a + 2); out[i] = { ...frames[i], root: before.root.map((v, k) => v + (after.root[k] - v) * t), q: before.q.map((q, j) => slerp(q, after.q[j], t)) }; }
  }
  return Object.assign(out.slice(keep[0], keep[1]), { unmeasured: frames.unmeasured }, frames.strokes && { strokes: frames.strokes }, w && { weights: w.slice(keep[0] * B, keep[1] * B) });
}
