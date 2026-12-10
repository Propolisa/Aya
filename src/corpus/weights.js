// How much each joint of each frame of a clip is real data, 0 to 1: measured 1, inferred or generated less, missing 0.
// A clip's frames carry it as `frames.weights` (Float32Array, frames x bones; none: all 1). The sources that set it:
// the retarget's source table (unmeasured and inferred bones), a set's own weight (licences.js), the source checks
// (repaired and flagged frames) and the owner's mask on a clip (a decision's `weights`); mocap takes pass their
// per-landmark confidence the same way. Every fitting stage weighs by it; a move plays its low-weight joints as the
// prior conditioned on the rest (src/motion/methods/analysis.js).

// (inferred: a bone a retarget makes up from others; repaired: a span rebuilt by interpolation; flagged: a span a check
// found wrong and nothing repaired)
export const WEIGHT = { inferred: 0.5, repaired: 0.3, flagged: 0.3 };

// a clip's weights as frames x bones, all 1 where it has none (its `unmeasured` bones 0)
export function weightsOf(frames, bones = frames[0]?.q.length ?? 0) {
  if (frames.weights) return frames.weights;
  const w = new Float32Array(frames.length * bones).fill(1);
  for (const b of frames.unmeasured ?? []) for (let i = 0; i < frames.length; i++) w[i * bones + b] = 0;
  return w;
}
// weights `w` (frames x B) with `bones` (all when none) of frames from..to (inclusive) at most `weight`, in place
export function lower(w, B, from, to, weight, bones = null) {
  for (let i = Math.max(0, from); i <= Math.min(w.length / B - 1, to); i++) for (let b = 0; b < B; b++) if (!bones || bones.includes(b)) w[i * B + b] = Math.min(w[i * B + b], weight);
  return w;
}
// the bones given every frame of a clip a weight of their own: `table` { bone name: weight }
export function boneWeights(frames, names, table) {
  const w = weightsOf(frames, names.length).slice();
  for (const [name, v] of Object.entries(table)) { const b = names.indexOf(name); if (b >= 0) lower(w, names.length, 0, frames.length - 1, v, [b]); }
  return w;
}
// the bones no frame measured (weight 0 throughout), as the clip's `unmeasured` lists them
export const unmeasuredOf = (w, n, B) => Array.from({ length: B }, (_, b) => b).filter((b) => { for (let i = 0; i < n; i++) if (w[i * B + b] > 0) return false; return true; });
export const allOnes = (w) => w.every((x) => x === 1);

// each bone's mean weight over frames from..to (exclusive), as a cycle or a move keeps it; null when all 1
export function spanWeight(w, B, from, to) {
  if (!w) return null;
  const out = new Float64Array(B), n = Math.max(1, to - from);
  for (let i = from; i < to; i++) for (let b = 0; b < B; b++) out[b] += w[i * B + b] / n;
  return out.every((x) => x > 0.999) ? null : Array.from(out, (x) => +x.toFixed(3));
}
// a channel's weight from its bone's (root speeds, height and contacts count as measured)
export const channelWeight = (boneWeight, c, B) => (!boneWeight || c < 4 || c >= 4 + 3 * B ? 1 : boneWeight[Math.floor((c - 4) / 3)]);
// a cycle's or a move's bone weights: its own, else from the channels its clip left unmeasured
export function bonesOf(x, B) {
  if (x.weight) return x.weight;
  if (!x.unmeasured?.length) return null;
  const w = new Array(B).fill(1); for (const c of x.unmeasured) if (c >= 4) w[Math.floor((c - 4) / 3)] = 0;
  return w;
}
