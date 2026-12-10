// Covariance disagreement: how far a frame's pose lies from the corpus's, its Mahalanobis distance under one Gaussian
// learned over every clip's poses (pose-prior.json, made by scripts/pose-prior.mjs), in RMS deviations over the channels
// it measures (1 a typical pose), with each joint's share of it. A pose is each joint's rotation from its parent as a log
// map, the hips' with the facing turned out. Bones a source did not measure are left out (the Gaussian's marginal).
import { z } from 'zod';
import { defineReading } from './reading.js';
import { round } from './frames.js';
import { localsOf, mul } from './rotations.js';
import { joinedSpans, scored } from './spans.js';
import POSE from './pose-prior.json' with { type: 'json' };

const N = POSE.names.length;
export const POSE_VERSION = POSE.version, POSE_NAMES = POSE.names;

// a rotation (x, y, z, w) as its log map, the short way
const logOf = ([x, y, z, w]) => { const s = w < 0 ? -1 : 1, n = Math.hypot(x, y, z), a = n > 1e-12 ? 2 * Math.atan2(n, w * s) / n * s : 2 * s; return [x * a, y * a, z * a]; };
// the root's rotation with its facing (from the hips' line) turned out
function unfaced(q, frame, hips) {
  if (!hips) return q;
  const [r, l] = hips, a = frame.joints[r], b = frame.joints[l], h = -Math.atan2(a[2] - b[2], -(a[0] - b[0])) / 2;
  return mul([0, Math.sin(h), 0, Math.cos(h)], q);
}

// each skeleton's joints in the Gaussian's order (-1 where it has none) and its hips, found once
const mapped = new WeakMap();
function mapOf(skeleton) {
  if (!mapped.has(skeleton)) {
    const at = (n) => skeleton.names.indexOf(n), r = at('RightHip'), l = at('LeftHip');
    mapped.set(skeleton, { joints: POSE.names.map(at), hips: r >= 0 && l >= 0 ? [r, l] : null });
  }
  return mapped.get(skeleton);
}
// a frame's pose channels in the Gaussian's order (NaN where the skeleton has no such joint)
export function poseChannels(frame) {
  const locals = localsOf(frame), { joints, hips } = mapOf(frame.skeleton), x = new Float64Array(3 * N).fill(NaN);
  if (!locals) return null;
  joints.forEach((j, k) => { if (j >= 0) x.set(logOf(frame.skeleton.parents[j] < 0 ? unfaced(locals[j], frame, hips) : locals[j]), 3 * k); });
  return x;
}

// ---- a pose Gaussian ({ mean, covariance, quantiles }) as the check measures by it: its marginal over the channels a
// frame measures (a Cholesky factor, found once per set of channels), the distance and the corpus's quantiles of it
export function gaussian({ mean, covariance, quantiles }) {
  const marginals = new Map();
  function marginalOf(channels) {
    const key = channels.join(','); if (marginals.has(key)) return marginals.get(key);
    const n = channels.length, L = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let v = covariance[channels[i] * 3 * N + channels[j]]; for (let k = 0; k < j; k++) v -= L[i * n + k] * L[j * n + k];
      L[i * n + j] = i === j ? Math.sqrt(Math.max(v, 1e-12)) : v / L[j * n + j];
    }
    marginals.set(key, L);
    return L;
  }
  return {
    // the distance (RMS deviations) of channels x, and each joint's share of its square (summing to it), measured over
    // the channels it has, less the joints `off`
    distanceOf(x, off = new Set()) {
      const channels = []; for (let c = 0; c < 3 * N; c++) if (!Number.isNaN(x[c]) && !off.has(Math.floor(c / 3))) channels.push(c);
      const n = channels.length, L = marginalOf(channels), r = channels.map((c) => x[c] - mean[c]), y = r.slice();
      for (let i = 0; i < n; i++) { let v = y[i]; for (let k = 0; k < i; k++) v -= L[i * n + k] * y[k]; y[i] = v / L[i * n + i]; }
      for (let i = n - 1; i >= 0; i--) { let v = y[i]; for (let k = i + 1; k < n; k++) v -= L[k * n + i] * y[k]; y[i] = v / L[i * n + i]; }
      const joints = new Float64Array(N); channels.forEach((c, i) => (joints[Math.floor(c / 3)] += r[i] * y[i] / n));
      return { value: Math.sqrt(Math.max(0, joints.reduce((a, v) => a + v, 0))), joints };
    },
    // the share of the corpus's frames closer than a distance
    percentileOf(d) {
      const k = quantiles.findIndex(([, v]) => v >= d);
      if (k <= 0) return k < 0 ? quantiles.at(-1)[0] : quantiles[0][0];
      const [p0, v0] = quantiles[k - 1], [p1, v1] = quantiles[k];
      return p0 + (p1 - p0) * (d - v0) / (v1 - v0 || 1);
    },
    distanceAt: (p) => (quantiles.find(([at]) => at >= p) ?? quantiles.at(-1))[1],
  };
}
export const { distanceOf, percentileOf, distanceAt } = gaussian(POSE);

const offOf = (frame) => new Set((frame.unmeasured ?? []).map((b) => POSE.names.indexOf(frame.skeleton.names[b])));
const top = (shares) => [...shares].map((v, k) => [k, v]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
const farther = (p) => (p >= 1 ? 'farther than any corpus pose sampled' : `farther than ${round(100 * p, 2)}% of the corpus's poses`);

defineReading({
  id: 'covariance', version: `2-${POSE_VERSION}`, label: 'Covariance', unit: 'σ', group: 'source',
  describe: "A pose far from the corpus's: its Mahalanobis distance under the covariance learned over every clip's poses (RMS deviations, 1 is typical), each joint's share of it. Reads rotations",
  settings: z.object({ percentile: z.number().min(0.5).max(1).default(0.9999).meta({ description: "Share of the corpus's frames closer than a disagreeing pose" }) }),
  read: () => (frame) => { const x = frame.rotations && poseChannels(frame); return x && distanceOf(x, offOf(frame)); },
  summary: (readings, frames, { percentile }) => {
    const limit = distanceAt(percentile), over = readings.map((r) => (r ? r.value / limit : 0));
    const spans = joinedSpans(over, 2).map(([from, to]) => {
      let at = from; for (let i = from; i <= to; i++) if (over[i] > over[at]) at = i;
      const r = readings[at], parts = top(r.joints).map(([k, v]) => `${POSE.names[k]} ${Math.round(100 * v / r.value ** 2)}%`);
      return { from, to, severity: round(over[at], 2), joints: top(r.joints).map(([k]) => POSE.names[k]), reason: `pose ${round(r.value, 1)}σ from the corpus's at frame ${at} (${farther(percentileOf(r.value))}), most from ${parts.join(', ')}` };
    });
    return scored(spans, over, readings.map((r) => r && Array.from(r.joints, (v) => Math.sqrt(Math.max(0, v) * N) / limit)), POSE.names);
  },
});
