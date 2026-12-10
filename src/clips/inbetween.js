// In-betweens and blends, as Blender's: one rule each for a value, the keys either side of it and the straight line
// between them, by an amount. The same rules move the selected bones at the playhead in pose mode (Pose > In-Betweens)
// and the selected keys in the Graph Editor (Key > Blend), so a breakdown means one thing in both. A value is
// { v, left, right, line, rest }: itself, its neighbours, their line through its time, and its rest.
import { butterworth, gaussian } from './smooth.js';

const lerp = (a, b, k) => a + (b - a) * k;
// (an ease's curve from 0 to 1: slow out of the left key with amount above 0, slow into the right below)
const eased = (u, k) => (k >= 0 ? u ** (1 + 3 * k) : 1 - (1 - u) ** (1 - 3 * k));
export const BLENDS = {
  push: { label: 'Push', range: [0, 1], start: 0, of: ({ v, line }, k) => v + (v - line) * k, describe: 'Push the pose further from the in-between of the keys either side' },
  relax: { label: 'Relax', range: [0, 1], start: 0, of: ({ v, line }, k) => lerp(v, line, k), describe: 'Relax the pose toward the in-between of the keys either side' },
  breakdown: { label: 'Breakdown', range: [0, 1], start: 0.5, of: ({ left, right }, k) => lerp(left, right, k), describe: 'A breakdown between the keys either side, from the one before (0) to the one after (1)' },
  neighbour: { label: 'Blend to Neighbor', range: [-1, 1], start: 0, of: ({ v, left, right }, k) => (k < 0 ? lerp(v, left, -k) : lerp(v, right, k)), describe: 'Blend toward the key before (below 0) or after (above 0)' },
  ease: { label: 'Ease', range: [-1, 1], start: 0, of: ({ left, right, u }, k) => lerp(left, right, eased(u, k)), describe: 'Ease from the key before to the key after: slow out of it above 0, slow into the next below' },
  default: { label: 'Blend to Default', range: [0, 1], start: 0, of: ({ v, rest }, k) => lerp(v, rest, k), describe: 'Blend toward the rest pose' },
  push_pull: { label: 'Push Pull', range: [0, 2], start: 1, of: ({ v, line }, k) => line + (v - line) * k, describe: 'Push the keys away from (above 1) or pull them to (below 1) the line between the keys either side' },
};
// smoothing a run of keys: each moved toward its curve smoothed, by a Gaussian over `sigma` frames or a Butterworth low
// pass at `cutoff` Hz (smooth.js)
export const SMOOTHS = {
  gaussian: { label: 'Smooth (Gaussian)', of: (curve, fps, { sigma }) => gaussian(curve, sigma) },
  butterworth: { label: 'Butterworth Smooth', of: (curve, fps, { cutoff }) => butterworth(curve, cutoff, fps) },
};
// a blend's value: `v` with its neighbours `left` and `right` at times a < t < b, their line through t
export function blended(op, { v, left, right, a, b, t, rest = 0 }, k) {
  const u = b > a ? (t - a) / (b - a) : 0.5;
  return BLENDS[op].of({ v, left, right, u, line: lerp(left, right, u), rest }, k);
}
// a turn (w, x, y, z) blended as its four values on the side of `v`, made unit again
export function blendedTurn(op, { v, left, right, a, b, t }, k) {
  const near = (q) => (q.reduce((s, x, e) => s + x * v[e], 0) < 0 ? q.map((x) => -x) : q), L = near(left), R = near(right), rest = near([1, 0, 0, 0]);
  const out = v.map((x, e) => blended(op, { v: x, left: L[e], right: R[e], a, b, t, rest: rest[e] }, k)), n = Math.hypot(...out) || 1;
  return out.map((x) => x / n);
}
