// SPDX-License-Identifier: CC0-1.0
// How faces really move (public/models/face-motion.json, learned by scripts/face-basis.mjs from GNM's, Google LLC, Apache 2.0): the few ways a real face's parts go together and how
// far each goes, by which one asked for is kept to what a face can do, and what a face's shapes want besides going with the flesh about them (expression.js goneWith).
let loading = null;
export const loadFaceMotion = (url = '/models/face-motion.json') => (loading ??= fetch(url).then((r) => r.json()).catch((e) => { loading = null; throw e; }));

const EASY = 0.8, add = (to, from, by) => { for (let k = 0; k < to.length; k++) to[k] += by * from[k]; };
// (eased toward the furthest, so it never stops short)
const eased = (v, most) => { const u = Math.abs(v) / most; return u <= EASY ? v : Math.sign(v) * most * (EASY + (1 - EASY) * (1 - Math.exp(-(u - EASY) / (1 - EASY)))); };
// the expression that goes one along each way and none along the others, nearest nothing
const alone = new WeakMap(); function aloneIn(m) {
  if (alone.has(m)) return alone.get(m); const S = m.spokenBy, K = m.ways.length, A = Array.from({ length: K }, (_, a) => Float64Array.from({ length: 2 * K }, (_, b) => (b < K ? S.reduce((s, r) => s + r[a] * r[b], 0) + (a === b ? 1e-9 : 0) : +(b - K === a))));
  for (let a = 0; a < K; a++) { const p = A[a][a]; for (let k = 0; k < 2 * K; k++) A[a][k] /= p; for (let b = 0; b < K; b++) if (b !== a) { const f = A[b][a]; if (f) for (let k = 0; k < 2 * K; k++) A[b][k] -= f * A[a][k]; } }
  const out = A.map((r) => Float64Array.from(S, (s) => s.reduce((t, v, k) => t + v * r[K + k], 0))); alone.set(m, out); return out;
}
/** a face asked for, by its `actions` { a name: how much of it } and a GNM `expression` (383 numbers): { far } how far the way it goes furthest goes, 1 as far as a face does; `asked`, the same with
 * each way eased to that; and how that `corrects` its shapes' numbers */
export function faceAsked(m, { actions = null, expression = null }) {
  const { numbers, reach, ways, spokenBy } = m, z = new Float64Array(ways.length), corrects = new Float64Array(numbers);
  for (const [name, by] of Object.entries(actions ?? {})) if (by && m.actions[name]) { add(z, m.actions[name].far, by); add(corrects, m.actions[name].by, by); }
  if (expression) { const own = new Float64Array(ways.length); expression.forEach((v, j) => { if (v) add(own, spokenBy[j], v); }); ways.forEach((w, k) => add(corrects, w, own[k])); add(z, own, 1); }
  const far = z.reduce((most, v, k) => Math.max(most, Math.abs(v) / reach[k]), 0); if (far <= EASY) return { far, asked: { actions, expression }, corrects };
  const out = Float64Array.from(expression ?? spokenBy.map(() => 0)); z.forEach((v, k) => { const less = eased(v, reach[k]) - v; if (less) { add(out, aloneIn(m)[k], less); add(corrects, ways[k], less); } }); return { far, asked: { actions, expression: out }, corrects };
}
