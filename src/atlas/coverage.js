// An action's coverage of two measured axes: its clips' values binned on a grid of round steps over their range, and
// the bins no clip fills. Gaps with the most filled neighbours come first: a hole inside what was recorded is the
// clearest missing recording.
import { MEASURES } from './measures.js';

// (bins across each axis, at most; gaps listed)
const BINS = 5, LISTED = 6;
const STEPS = [1, 2, 2.5, 5, 10];
const roundStep = (span) => { const p = 10 ** Math.floor(Math.log10(span / BINS || 1)); return p * STEPS.find((s) => s * p * BINS >= span); };

// an axis over values: round edges from below the least to above the most
export function axisOf(values) {
  const lo = Math.min(...values), hi = Math.max(...values), step = roundStep(hi - lo || Math.abs(lo) || 1);
  const from = Math.floor(lo / step) * step, n = Math.max(1, Math.ceil((hi - from) / step - 1e-9));
  return { from, step, n, edges: Array.from({ length: n + 1 }, (_, i) => +(from + i * step).toPrecision(6)) };
}
const binOf = (axis, v) => Math.min(axis.n - 1, Math.floor((v - axis.from) / axis.step + 1e-9));

// points [{ x, y, clip }] as { x, y (axes), counts (per bin, x fastest), gaps: [{ i, j, near }] most surrounded first }
export function coverage(points) {
  if (!points.length) return null;
  const x = axisOf(points.map((p) => p.x)), y = axisOf(points.map((p) => p.y)), counts = new Uint32Array(x.n * y.n);
  for (const p of points) counts[binOf(y, p.y) * x.n + binOf(x, p.x)]++;
  const filled = (i, j) => i >= 0 && j >= 0 && i < x.n && j < y.n && counts[j * x.n + i] > 0;
  const gaps = [];
  for (let j = 0; j < y.n; j++) for (let i = 0; i < x.n; i++) if (!filled(i, j)) gaps.push({ i, j, near: [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([di, dj]) => filled(i + di, j + dj)).length });
  return { x, y, counts, gaps: gaps.sort((a, b) => b.near - a.near) };
}

const unitOf = (id) => MEASURES.find((m) => m.id === id)?.unit ?? '';
const range = (axis, k, id) => `${axis.edges[k]} to ${axis.edges[k + 1]} ${unitOf(id)}`.trim();
// the gaps as a shopping list: "Rise 0.5 to 1 m at Approach Speed 2 to 3 m/s"
export const missing = (cov, [xId, yId], labelOf) => cov.gaps.filter((g) => g.near).slice(0, LISTED)
  .map((g) => `${labelOf(yId)} ${range(cov.y, g.j, yId)} at ${labelOf(xId)} ${range(cov.x, g.i, xId)}`);

// the two axes to chart: the action's own (its axes name measures), else the measures most of its clips have
export function axesFor(action, measures, clips) {
  const known = Object.values(action.axes ?? {}).filter((id) => measures[id]);
  const had = (id) => clips.filter((c) => measures[id][c] !== null).length;
  const rest = MEASURES.map((m) => m.id).filter((id) => measures[id] && !known.includes(id)).sort((a, b) => had(b) - had(a));
  return [...known, ...rest].slice(0, 2);
}
