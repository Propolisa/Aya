// What a script imports as 'aya': small helpers for points, turns and easing, plain functions of plain data.
export { springTo } from '../motion/spring.js';
export { qmul, qconj, qrot, qexp, qlog } from '../corpus/analysis.js';
// how slowly a Time Warp's keys play at t (1 normal, 3 a third as fast): its motion asks ctx.time.scale(1 / that)
export { scaleAt } from '../clips/time-warp.js';

export const add = (a, b, s = 1) => a.map((v, k) => v + b[k] * s);
export const sub = (a, b) => a.map((v, k) => v - b[k]);
export const scale = (a, s) => a.map((v) => v * s);
export const dot = (a, b) => a.reduce((sum, v, k) => sum + v * b[k], 0);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a) => Math.hypot(...a);
export const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
export const lerp = (a, b, t) => (Array.isArray(a) ? a.map((v, k) => v + (b[k] - v) * t) : a + (b - a) * t);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// the turn [w, x, y, z] taking the unit `from` to the unit `to`
export function turnFromTo(from, to) {
  const w = 1 + dot(from, to);
  if (w < 1e-6) { const axis = unit(Math.abs(from[0]) < 0.9 ? cross(from, [1, 0, 0]) : cross(from, [0, 1, 0])); return [0, ...axis]; }
  const q = [w, ...cross(from, to)], l = Math.hypot(...q);
  return q.map((v) => v / l);
}
