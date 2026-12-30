// SPDX-License-Identifier: CC0-1.0
import { compile, distanceOf } from '@propolisa/sdf';
import { add, cross, dot, norm, scale, sub } from './vec.js';

// ---- no knobs: a shape's end that stands bare of the body, where a body has no tip, is drawn in and tapered until it lies
// in it, as a muscle ends in its tendon
const TIPS = /Tip|Thumb|Index|Middle|Ring|Pinky|Finger|Palm|Foot|Heel/, BARE = 0.56, CAP = 60, PASSES = 14;
/** how bare an end shows as a knob. A fit is settled well below it, which leaves a slider room to turn */
export const SEEN = 0.66;
export const round = (v) => Math.round(v * 1e5) / 1e5;
export const shapesOf = (n) => (n.children ? n.children.flatMap(shapesOf) : [n]);
const LEGS = 'Legs', OF_LEG = /^(Left|Right) (Leg|Foot)$/, joining = (name, op, args, children) => ({ op, name, args, material: {}, modifiers: [], children });
/** a body's regions with its legs in a group of their own, joined hard: the pelvis blends by `k` with the nearer of the two, which is what blending with each and taking the nearer comes to, and leg with leg not at all */
export function legsApart(regions, k) {
  const legs = ['Left', 'Right'].map((side) => regions.filter((n) => OF_LEG.exec(n.name)?.[1] === side)); if (!legs.every((l) => l.length)) return regions;
  return [...regions.filter((n) => !OF_LEG.test(n.name)), joining(LEGS, 'opUnion', {}, legs.map((l, i) => joining(`${['Left', 'Right'][i]} Leg And Foot`, 'opSmoothUnion', { k }, l)))];
}
const THIGH = /^(Left|Right) (Hamstrings|Quadriceps)$/, CLEAR = 0.002, SHIFTS = 0.012, SHIFTED = 0.6;
/** a body's thighs kept each on its own side of its middle, for two that cross it are one skin far down and fold where they part: a thigh's shape that reaches past goes out by most of that, SHIFTS at most, and is slimmer by the rest.
 * `at` and `right` the body's own middle and side, `tall` its height */
export function thighsApart(scene, { at, right }, tall = 1) {
  const sided = shapesOf(scene).filter((n) => THIGH.test(n.name ?? '') && n.args?.a), out = new Map(sided.map((n) => { const a = sub(n.args.a, at), s = Math.sign(dot(add(a, sub(n.args.b, at)), right)) || 1; return [n, scale(right, s)]; }));
  for (const [n, way] of out) for (const [end, r] of [['a', 'r1'], ['b', 'r2']]) { const over = CLEAR * tall + n.args[r] - dot(sub(n.args[end], at), way); if (over <= 0) continue; const by = Math.min(SHIFTED * over, SHIFTS * tall); n.args[end] = add(n.args[end], scale(way, by)).map(round); n.args[r] = round(n.args[r] - (over - by)); }
  return scene;
}
/** a body's regions, each leg's and foot's among them */
export const regionsOf = (scene) => scene.children.flatMap((n) => (n.name === LEGS ? n.children.flatMap((leg) => leg.children) : [n]));
/** a shape as the line it lies along and how thick it is about each end { a, b, r1, r2 }: a round cone's own, a placed box's through its middle */
export function lineOf({ op, args, modifiers }) {
  if (op !== 'sdTaperedBox') return args; const { b1, b2, o, h, r } = args, T = modifiers[0].args.transform, out = ([x, y, z]) => { const d = [x - T[12], y - T[13], z - T[14]]; return [0, 1, 2].map((e) => dot(T.slice(4 * e, 4 * e + 3), d)); }, thick = ([w, d]) => (w + d) / 2 + r;
  return { a: out([0, 0, 0]), b: out([o[0], h, o[1]]), r1: thick(b1), r2: thick(b2) };
}
/** the same for what holds to it: a box wider than it is high by a line along each side of it */
export function rodsOf(n) {
  const l = lineOf(n); if (n.op !== 'sdTaperedBox') return [l]; const { b1, b2, r } = n.args, x = n.modifiers[0].args.transform.filter((_, i) => i % 4 === 0).slice(0, 3), by = (p, [w, h], s) => add(p, scale(x, s * Math.max(0, w - h)));
  return [-1, 1].map((s) => ({ a: by(l.a, b1, s), b: by(l.b, b2, s), r1: Math.min(...b1) + r, r2: Math.min(...b2) + r }));
}
/** the shapes of a scene of Aya's but her head's, which is whole as it is drawn */
export const bodyOf = (scene) => scene.children.filter((n) => n.name !== 'Head').flatMap(shapesOf);
/** how much of a shape's cap at an end ('a' or 'b') stands out of a body given as a distance, 0 to 1 */
export function bareness(distance, { args }, end) {
  const [c, other, r] = end === 'a' ? [args.a, args.b, args.r1] : [args.b, args.a, args.r2], way = norm(sub(c, other)), x = norm(cross(way, Math.abs(way[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), z = cross(way, x); let bare = 0;
  for (let i = 0; i < CAP; i++) { const u = (i + 0.5) / CAP, h = Math.sqrt(1 - u * u), q = i * 2.39996323, p = add(c, scale(add(scale(way, u), add(scale(x, h * Math.cos(q)), scale(z, h * Math.sin(q)))), r)); if (distance(...p) > -0.1 * r) bare++; }
  return bare / CAP;
}
export function settled(settings, bare = BARE) {
  // (each kept as it was barest least, should drawing it in lay it no deeper)
  const ends = bodyOf(settings.scene).filter((n) => !TIPS.test(n.name)).flatMap((n) => ['a', 'b'].map((end) => ({ n, end, r: end === 'a' ? 'r1' : 'r2', best: Infinity, kept: null }))).filter(({ n, end }) => !(/Pelvis/.test(n.name) && end === 'a')); let left = ends;
  for (let pass = 0; pass <= PASSES && left.length; pass++) {
    const f = distanceOf(compile(settings.scene)); for (const e of left) { e.bare = bareness(f, e.n, e.end); if (e.bare < e.best - 0.02) { e.best = e.bare; e.kept = [e.n.args[e.end], e.n.args[e.r]]; e.worse = 0; } else e.worse = (e.worse ?? 0) + 1; }
    left = left.filter((e) => e.bare > bare && e.worse < 3); if (pass === PASSES) break;
    for (const { n: { args }, end, r } of left) { args[end] = add(args[end], scale(sub(args[end === 'a' ? 'b' : 'a'], args[end]), 0.05)).map(round); args[r] = round(0.93 * args[r]); }
  }
  for (const { n, end, r, best, bare, kept } of ends) if (kept && bare > best) [n.args[end], n.args[r]] = kept;
  return settings;
}
// ---- a body cut down to a part of it
const REACH = 0.015, UNION = /^op(Smooth)?Union$/;
// (how near a ball a node's surface may come: a round cone's own, a box's no nearer than one about it, a union's nearest, and anywhere at all for the rest)
const nearest = (n, [x, y, z, r]) => {
  const box = n.op === 'sdTaperedBox' && n.modifiers?.length === 1; if (n.modifiers?.length && !box) return -Infinity; if (UNION.test(n.op)) return n.children.reduce((s, c) => Math.min(s, nearest(c, [x, y, z, r])), Infinity); if (n.op !== 'sdRoundCone' && !box) return -Infinity;
  const { a, b } = lineOf(n), [r1, r2] = box ? [n.args.b1, n.args.b2].map((s) => Math.hypot(...s) + n.args.r) : [n.args.r1, n.args.r2], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [x - a[0], y - a[1], z - a[2]], l = u[0] ** 2 + u[1] ** 2 + u[2] ** 2, t = l ? Math.max(0, Math.min(1, (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / l)) : 0; return Math.hypot(w[0] - t * u[0], w[1] - t * u[1], w[2] - t * u[2]) - Math.max(r1, r2) - r;
};
/** a scene less what cannot reach its surface within a ball [x, y, z, r]: the same there to REACH either side of its skin. `ever`, a set, keeps what once did, so a body that moves goes on having the same shapes there */
export function reaching(n, region, blend = 0, ever = null) {
  if (!UNION.test(n.op) || n.modifiers?.length) return n; const k = blend + (n.args?.k ?? 0), kept = n.children.filter((c) => ever?.has(c.id) || (nearest(c, region) < k + REACH && (ever?.add(c.id), true))).map((c) => reaching(c, region, k, ever)); return { ...n, children: kept.length ? kept : n.children.slice(0, 1) };
}
