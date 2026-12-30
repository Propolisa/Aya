// SPDX-License-Identifier: CC0-1.0
// How a leg's muscles go with its joints. A muscle's length is a sum over the joints it crosses; what its length does to its shape are a few
// shares of the shape's own size, so it is the same for any build. Its belly keeps its volume: shorter, it is thicker. How long and those
// shares are read from public/models/muscle-motion.json, which says where each number is from.
import { cross, dot, norm, scale, sub } from './vec.js';

let loading = null;
export const loadMuscleMotion = (url = '/models/muscle-motion.json') => (loading ??= fetch(url).then((r) => r.json()).catch((e) => { loading = null; throw e; }));

/** a round cone's volume, its round ends in it */
export function volumeOf(long, r1, r2) {
  const c = long ? (r1 - r2) / long : 2; if (Math.abs(c) >= 1) return (4 / 3) * Math.PI * Math.max(r1, r2) ** 3;
  const s = Math.sqrt(1 - c * c), [p, q, h] = [r1 * s, r2 * s, long + (r2 - r1) * c], cap = (r, z) => r * r * z - z ** 3 / 3;
  return Math.PI * ((h * (p * p + p * q + q * q)) / 3 + cap(r1, r1 * c) + (2 / 3) * r1 ** 3 + (2 / 3) * r2 ** 3 - cap(r2, r2 * c));
}
/** how much thicker it is at another length, its thickness gone from its far end to its near one by `taper`, for the same volume */
export function thicker(was, now, r1, r2, taper = 1) {
  const whole = volumeOf(was, r1, r2), [p, q] = [taper * r1, r2 / taper], of = (k) => volumeOf(now, k * p, k * q); let k = Math.sqrt(was / Math.max(now, 1e-6));
  for (let i = 0; i < 6; i++) { const v = of(k), slope = (of(1.001 * k) - v) / (0.001 * k); k -= (v - whole) / slope; } return k;
}

const turned = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2]), undone = (M, p) => [0, 1, 2].map((c) => M[4 * c] * p[0] + M[4 * c + 1] * p[1] + M[4 * c + 2] * p[2]);
// (the least turn that takes one way to another, done to a third)
const swung = (from, to, p) => { const v = cross(from, to), c = dot(from, to), a = cross(v, p), b = cross(v, a); return p.map((x, e) => x + a[e] + b[e] / (1 + c)); };
/** how a leg stands: `at` { hip, knee, ankle } where its joints rest, `M` { hips, thigh, shin, foot } the move of each from rest (4 by 4, column-major), `frame` { out, up, ahead } the body's own, out to that leg's side */
export function legOf(at, M, { out, up, ahead }) {
  const down = scale(up, -1), rest = norm(sub(at.knee, at.hip)), shin = norm(sub(at.ankle, at.knee)), told = (p) => [dot(p, out), dot(p, up), dot(p, ahead)], inHips = (p) => undone(M.hips, turned(M.thigh, p));
  const way = inHips(rest), [o, u, a] = told(way), [turnedOut, , turnedAhead] = told(swung(way, down, inHips(swung(down, rest, ahead)))), thigh = turned(M.thigh, rest), calf = turned(M.shin, shin), hinge = turned(M.thigh, out), side = Math.sign(dot(cross(ahead, up), out)) || 1;
  const toes = undone(M.shin, turned(M.foot, ahead));
  return { ahead: a, out: o, up: u + 1, twist: Math.atan2(-turnedOut, turnedAhead), knee: Math.atan2(side * dot(cross(thigh, calf), hinge) * -1, dot(thigh, calf)), foot: Math.atan2(dot(toes, up), dot(toes, ahead)) };
}
// (past what was measured a length goes on as it went there)
const within = (v, [lo, hi], sum) => { const w = Math.max(lo, Math.min(hi, v)), h = 1e-3; return sum(w) + (v === w ? 0 : ((sum(w + h) - sum(w - h)) / (2 * h)) * (v - w)); };
const powers = (by) => (v) => by.reduce((s, c, i) => s + c * v ** (i + 1), 0);
/** how much longer each muscle's path is than on a straight leg, in shares of the bone it lies on */
export function lengthsOf({ hip, reach, groups }, leg) {
  return Object.fromEntries(Object.entries(groups).map(([name, { path }]) => [name, (path.hip ? path.hip.reduce((s, c, i) => { const [x, z, y, t] = hip[i]; return s + c * leg.ahead ** x * leg.out ** z * leg.up ** y * leg.twist ** t; }, 0) : 0) + (path.knee ? within(leg.knee, reach.knee, powers(path.knee)) : 0) + (path.foot ? within(leg.foot, reach.foot, powers(path.foot)) : 0)]));
}
/** how a shape's own numbers go, an amount for each muscle that moves it: its two ends along the bone (metres a metre the muscle is longer), across it, outward and
 * ahead (its own radii a share of the bone it is longer by), and how its thickness goes from its far end to its near one */
export const WAYS = ['nearAlong', 'nearOut', 'nearAhead', 'farAlong', 'farOut', 'farAhead', 'taper'];
/** a shape { a, b, r1, r2 } with its muscles as they are: `longer` { a muscle: its path beside rest, metres }, `goes` { a muscle: WAYS' amounts }, `bone` { along, out, ahead, long } it lies on,
 * `tense` how much further it stands out with effort, of its radius, the way it `faces`; its volume stays */
export function flexed({ a, b, r1, r2 }, { longer, goes, bone, tense = 0, faces = null }) {
  const x = new Float64Array(WAYS.length), r = (r1 + r2) / 2; for (const [name, by] of Object.entries(goes)) for (let i = 0; i < x.length; i++) x[i] += by[i] * (i % 3 === 0 && i < 6 ? longer[name] : (longer[name] / bone.long) * (i < 6 ? r : 1));
  const moved = (p, i) => p.map((v, e) => v + x[i] * bone.along[e] + x[i + 1] * bone.out[e] + x[i + 2] * bone.ahead[e] + (faces ? tense * r * faces[e] : 0)), [near, far] = [moved(a, 0), moved(b, 3)], t = Math.exp(x[6]), long = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const k = thicker(long(a, b), long(near, far), r1, r2, t); return { a: near, b: far, r1: k * t * r1, r2: (k * r2) / t };
}
/** what an artist sets of how a body's muscles show as it moves: { label, describe, ends, at (where it starts), low, high } */
export const MUSCLES = {
  response: { label: 'Response', describe: 'How far its muscles go with its joints: 1 as anatomy has it, 0 not at all', ends: ['Rigid', 'Strong'], at: 0, low: 0, high: 3 },
  effort: { label: 'Effort', describe: 'How much harder its muscles work than its pose asks of them', ends: ['At ease', 'Full'], at: 0, low: 0, high: 1 },
  relief: { label: 'Relief', describe: 'How clearly each muscle is seen through its skin, at ease and at work; Definition, Muscle by Area and Fat by Area say how lean', ends: ['Smooth', 'Clear'], at: 0, low: 0, high: 1.5 },
  breast: { label: 'Breast', describe: 'How much breast lies over its chest muscle, whose lower half it hides from the Relief; raising Bust hides it too', ends: ['None', 'Full'], at: 0, low: 0, high: 1 },
};
export const MUSCLE_SETS = { Rigid: { response: 0, relief: 0 }, Natural: { response: 1, relief: 1 }, Strong: { response: 1.6, relief: 1.15 }, Heroic: { response: 2.4, relief: 1.3 } };
export const wholeMuscles = (s) => Object.fromEntries(Object.entries(MUSCLES).map(([k, { at }]) => [k, s?.[k] ?? at]));

const THIGH = ['Quadriceps', 'Hamstrings'], SHIN = ['Calf', 'Calf Lower'], REST = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], shapesOf = (n) => (n.children?.length ? n.children.flatMap(shapesOf) : [n]);
// a leg's bone: how it lies in the body, square to `out` and `ahead`, and how long it is
const boneAt = (from, to, { out, ahead }) => { const d = sub(to, from), along = norm(d), square = (v) => norm(sub(v, scale(along, dot(v, along)))); return { along, out: square(out), ahead: square(ahead), long: Math.hypot(...d) }; };
/** a body's shapes at rest changed as its legs' muscles have them, for a pose to turn after: `bones` each shape's joint by its id, `frame` { right, up, forward }, a skeleton { names, parent, at }, goneOf(a joint's
 * name) its move from rest or null, `data` muscle-motion.json, `set` what the artist set (MUSCLES) */
export function muscled(scene, { bones, frame }, { names, parent, at }, goneOf, data, set) {
  const { response, effort } = wholeMuscles(set); if (!response) return scene; const shapes = new Map(shapesOf(scene).map((n) => [n.name, n])), changed = new Map();
  for (const side of ['Left', 'Right']) {
    const joint = (name) => names.indexOf(bones[shapes.get(`${side} ${name}`)?.id]), [thigh, shin, foot] = ['Quadriceps', 'Calf', 'Heel'].map(joint); if ([thigh, shin, foot].some((j) => j < 0)) continue;
    const own = { out: scale(frame.right, side === 'Right' ? 1 : -1), up: frame.up, ahead: frame.forward }, joints = { hip: at[thigh], knee: at[shin], ankle: at[foot] }, gone = (j) => goneOf(names[j]) ?? REST;
    const legged = (of) => lengthsOf(data, legOf(joints, { hips: of(parent[thigh]), thigh: of(thigh), shin: of(shin), foot: of(foot) }, own)), now = legged(gone), rest = legged(() => REST), upper = boneAt(joints.hip, joints.knee, own), lower = boneAt(joints.knee, joints.ankle, own);
    const longer = Object.fromEntries(Object.keys(now).map((m) => [m, response * (now[m] - rest[m]) * (THIGH.includes(m) ? upper : lower).long]));
    for (const [name, goes] of Object.entries(data.goes)) {
      const n = shapes.get(`${side} ${name}`), high = THIGH.includes(name); if (!n) continue; const bone = high ? upper : { ...lower, long: SHIN.includes(name) ? lower.long : upper.long }, mid = scale([0, 1, 2].map((e) => n.args.a[e] + n.args.b[e] - 2 * (high ? joints.hip : joints.knee)[e]), 0.5);
      changed.set(n.id, flexed(n.args, { longer, goes, bone, tense: response * effort * (data.groups[name]?.tense ?? 0), faces: norm(sub(mid, scale(bone.along, dot(mid, bone.along)))) }));
    }
  }
  const visit = (n) => (n.children?.length ? { ...n, children: n.children.map(visit) } : changed.has(n.id) ? { ...n, args: { ...n.args, ...changed.get(n.id) } } : n); return visit(scene);
}
