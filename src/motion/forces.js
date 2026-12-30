// What a body's joints bear: the moment its muscles must make about each, from the weight and swing of all beyond it and from whatever pushes on it. Every outside push
// is told one way, { bone, at, force }: a place in the world, m, on the bone it presses, and the newtons it presses with. A crate, a ledge, a wall and water differ in
// nothing else, and one that nobody tells is none.
import { qconj, qrot } from '../corpus/analysis.js';
import { massModel } from './masses.js';
import { LIMBS, WATER } from './water.js';

const GRAVITY = 9.81, UP = [0, GRAVITY, 0], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], plus = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];

// (a rod's middle of mass)
const lying = ([a, b], along) => plus(a, sub(b, a), along);
/** a skeleton's segments, each a rod from its joint to the middle of its children's, `mass` kg in all: { bone, m, along (where on it its middle of mass lies), ends(joints) } */
export function segmentsOf(skeleton, mass) {
  const { children, mass: share, along } = massModel(skeleton); return share.flatMap((s, bone) => (s ? [{ bone, m: s * mass, along: along[bone], ends: (at) => { const c = children[bone]; return [at[bone], c.length ? c.reduce((sum, k) => plus(sum, at[k], 1 / c.length), [0, 0, 0]) : at[bone]]; } }] : []));
}
/** how each segment is flung about: from its joints in three moments `dt` s apart, the last first: { at: its middle, away: how fast that speeds up, spun: how fast its turning about it grows, N m } */
export function swungBy(segments, [now, was, before], dt) {
  const change = (f) => { const [a, b, c] = [now, was, before].map(f); return [0, 1, 2].map((e) => (a[e] - 2 * b[e] + c[e]) / dt ** 2); };
  return segments.map(({ m, along, ends }) => { const middle = (at) => lying(ends(at), along), rod = (at) => { const [a, b] = ends(at); return sub(b, a); }; return { at: middle(now), away: change(middle), spun: cross(rod(now), change(rod)).map((v) => (m * v) / 12) }; });
}
/** the moment, N m in the world, that muscles make about each joint of `joints` to hold and move what is beyond it: `at` where joints are now, `swung` as swungBy tells (null: at rest) */
export function momentsOf({ parents }, segments, at, swung, forces, joints) {
  const beyond = (bone, joint) => { for (let b = bone; b >= 0; b = parents[b]) if (b === joint) return true; return false; };
  return joints.map((j) => {
    let sum = [0, 0, 0]; segments.forEach(({ bone, m, along, ends }, i) => { if (!beyond(bone, j)) return; const s = swung?.[i] ?? { at: lying(ends(at), along), away: [0, 0, 0], spun: [0, 0, 0] }; sum = plus(plus(sum, cross(sub(s.at, at[j]), plus(s.away, UP).map((v) => m * v))), s.spun); });
    for (const f of forces) if (beyond(f.bone, j)) sum = plus(sum, cross(sub(f.at, at[j]), f.force), -1); return sum;
  });
}
/** what a thing of `mass` kg, speeding up by `away`, presses the hands { bone, at } that hold it with, each its even share */
export const carriedBy = (hands, mass, away = [0, 0, 0]) => hands.map((h) => ({ ...h, force: plus(away, UP).map((v) => (-mass * v) / hands.length) }));
/** what a hold presses the hands that hang from it with, for a body of `mass` kg whose middle speeds up by `away` and that nothing else bears */
export const hungBy = (hands, mass, away = [0, 0, 0]) => hands.map((h) => ({ ...h, force: plus(away, UP).map((v) => (mass * v) / hands.length) }));
/** what the water presses each of a swimmer's bones with as it now goes, no stroke exaggerated: [{ bone, at, force }] in the world (forces.js), `hips` where its hips are, `was` its pose `dt` s before `pose`, `turn` the
 * stroke's own turning, rad/s in the hips' frame */
export function waterOn(body, s, was, pose, turn, dt, hips = [0, 0, 0]) {
  const { area, limb, bone, count, far } = body, into = qconj(s.q), v = qrot(into, s.velocity), w = qrot(into, s.turning).map((c, e) => c + turn[e]), by = new Map(), about = (b) => by.get(b) ?? by.set(b, { bone: b, force: [0, 0, 0], near: [0, 0, 0], all: 0 }).get(b);
  const put = (b, p, f, much) => { const o = about(b); for (let e = 0; e < 3; e++) { o.force[e] += f[e]; o.near[e] += much * p[e]; } o.all += much; };
  for (let k = 0, i = 0; k < count; k++, i += 3) {
    const p = [pose.at[i], pose.at[i + 1], pose.at[i + 2]], n = [pose.normal[i], pose.normal[i + 1], pose.normal[i + 2]], turned = cross(w, p), u = [0, 1, 2].map((e) => v[e] + turned[e] + (p[e] - was.at[i + e]) / dt), speed = dot(u, n), aside = u.map((c, e) => c - speed * n[e]), grip = limb[k] < LIMBS.length ? s.grips[limb[k]] : 1;
    const press = speed > 0 ? -0.5 * WATER.density * WATER.drag * area[k] * speed * speed : 0, rub = -0.5 * WATER.density * WATER.friction * area[k] * Math.hypot(...aside), f = n.map((c, e) => grip * (press * c + rub * aside[e])); put(bone[k], p, f, Math.hypot(...f));
  }
  // (a pitched palm or sole's push aside, at its own middle)
  for (let l = 0; l < LIMBS.length; l++) for (let k = 0, all = far.reduce((c, is, q) => c + (is && limb[q] === l), 0); k < count; k++) if (far[k] && limb[k] === l) { const f = [0, 1, 2].map((e) => s.lifts[3 * l + e] / all); put(bone[k], [pose.at[3 * k], pose.at[3 * k + 1], pose.at[3 * k + 2]], f, Math.hypot(...f)); }
  return [...by.values()].filter((o) => o.all > 0).map((o) => ({ bone: o.bone, at: qrot(s.q, o.near.map((c) => c / o.all)).map((c, e) => c + hips[e]), force: qrot(s.q, o.force) }));
}
