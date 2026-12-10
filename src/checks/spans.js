// Problem spans from a source check's readings, and what a clip's table row keeps of a check: its worst reading over
// its limit (1 fires) and a sparkline of it.
import { round } from './frames.js';

// runs of frames where `bad` holds, joined across gaps of up to `gap` frames: [from, to], inclusive
export function runsOf(n, bad, gap = 0) {
  const runs = [];
  for (let i = 0; i < n; i++) if (bad(i)) { const last = runs.at(-1); if (last && i - last[1] <= gap + 1) last[1] = i; else runs.push([i, i]); }
  return runs;
}
// runs of frames whose reading over its limit passes 1
export const joinedSpans = (over, gap = 0) => runsOf(over.length, (i) => over[i] > 1, gap);

// the most of each of `bins` stretches of a clip, two digits
export const SPARK = 24;
export function sparkOf(over, bins = SPARK) {
  const out = new Array(Math.min(bins, over.length)).fill(0);
  over.forEach((v, i) => { const b = Math.floor(i * out.length / over.length); out[b] = Math.max(out[b], v ?? 0); });
  return out.map((v) => round(v, 2));
}
// a summary of spans with the clip's worst reading over its limit, its sparkline, and for a check that reads joints
// (`byJoint`: each frame's readings over the limit, by joint index) the worst of its worst few joints, by name
const JOINTS = 4, NOTED = 0.25;
export function scored(spans, over, byJoint = null, names = []) {
  const out = { spans, worst: round(over.reduce((a, v) => Math.max(a, v ?? 0), 0), 3), spark: sparkOf(over), over: Float32Array.from(over, (v) => v ?? 0) };
  if (!byJoint) return out;
  const most = new Float64Array(names.length); for (const r of byJoint) r?.forEach((v, j) => (most[j] = Math.max(most[j], v)));
  out.joints = Object.fromEntries([...most].map((v, j) => [names[j], round(v, 3)]).filter(([, v]) => v >= NOTED).sort((a, b) => b[1] - a[1]).slice(0, JOINTS));
  return out;
}
