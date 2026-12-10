// How a 3D edit of Motion Curves becomes its Clip's data: the one model every curve tool (curve-tools.js) shares, on
// any format through its contract (formats.js).
//
//   Field      joints' moves over a time window, in the view's world: { window: [t0, t1], at, joints: [{ joint,
//              move(t) -> [x, y, z], turn?(t) -> rotation vector }], holds: [joint] } (no move at the window's ends;
//              `at`: times a key should be, such as the point gripped; `turn`: the joint's own turn, solved with its
//              place; `holds`: joints kept in place). A Field of one joint may give move and turn on itself.
//   solve      the moves taken into the Clip's space (the curve's unturn) and, at each frame, into the change of the
//              channels that moves the joints by them and keeps the held ones (their Jacobians stacked, damped least
//              squares). The channels are chosen once, where the gesture started: those that move each joint most there,
//              or within a brush the turns of the bones it reaches (a format of bones), less those of bones the Clip's
//              influence leaves at 0. The held joints keep them from moving the rest of the body.
//   write      those changes kept in the Clip's own format (format.edited): carried beside its keys as a warp while the
//              gesture is held, and folded into them once let go (fcurve.js settled), keyed only where the curve needs.
//
// A Clip is solved about the data a gesture started on: a drag solves its whole field again from that data at each step,
// so it never drifts; a gesture that adds its steps (a smear) solves each from the data after the last.
import { worldPose, qmul, qconj, qlog, qexp, qrot } from '../corpus/analysis.js';
import { formatOf, editsOf, channelAt, keyPose } from './formats.js';
import { weightOf } from './influence.js';

// (a channel's nudge to measure the Jacobian; the damping of the solve; a channel moves a joint when it moves it at
// least this share of the most any does; metres a radian of the joint's turn weighs as, beside its place)
const NUDGE = 1e-3, DAMP = 1e-4, LEADING = 0.25, REACH = 0.1;
// (a solve's steps: at most this many, each joint's at most STEP metres, until what is left is under DONE metres)
const STEPS = 8, STEP = 0.15, DONE = 0.001;
// (the gripped joint, the first of many, weighs this much more than the others: it lands where asked, they follow)
const GRIP = 10, gripWeight = (joints, k) => (k === 0 && joints.length > 1 ? GRIP : 1);

// a frame's joints and their world turns (the Clip's own place, canonical) from its values on a skeleton; the bones it
// keys not, and its root's place, as the skeleton's base has them (a body's pose), else at rest
const boneIndices = new WeakMap();
const bonesOf = (parts, names) => { const was = boneIndices.get(parts); if (was?.names === names) return was.bones; const bones = parts.map((p) => names.indexOf(p)); boneIndices.set(parts, { names, bones }); return bones; };
export function jointsOf(data, values, skeleton) {
  const q = skeleton.names.map((_, b) => skeleton.base?.q[b] ?? [1, 0, 0, 0]), bones = bonesOf(data.parts, skeleton.names);
  let at = 0, place = skeleton.base?.root ?? [0, 0, 0];
  data.parts.forEach((p, i) => {
    if (p === 'root') { place = Array.from(values.slice(at, at + 3)); at += 3; return; }
    if (bones[i] >= 0) q[bones[i]] = Array.from(values.slice(at, at + 4)); at += 4;
  });
  return worldPose({ root: place, q }, { names: skeleton.names, parents: skeleton.parents, offsets: skeleton.rest });
}

// the joints given after values change from `base` (whose pose is `start`): one bone's turn turns its subtree about its
// joint, the root's place shifts them all, more changes pose the whole skeleton again
function movedPose(data, skeleton, start, base, values, joints) {
  const bones = bonesOf(data.parts, skeleton.names), changed = [];
  let at = 0;
  data.parts.forEach((p, i) => { const size = p === 'root' ? 3 : 4; for (let e = 0; e < size; e++) if (values[at + e] !== base[at + e]) { changed.push([i, at]); break; } at += size; });
  if (changed.length !== 1) return changed.length ? jointsOf(data, values, skeleton) : start;
  const [[i, from]] = changed, b = bones[i], out = { at: [...start.at], rot: [...start.rot] };
  if (data.parts[i] === 'root') { const by = [0, 1, 2].map((e) => values[from + e] - base[from + e]); for (const j of joints) out.at[j] = start.at[j].map((v, e) => v + by[e]); return out; }
  if (b < 0) return start;
  const p = skeleton.parents[b], turn = qmul(qmul(p < 0 ? [1, 0, 0, 0] : start.rot[p], Array.from(values.slice(from, from + 4))), qconj(start.rot[b])), pivot = start.at[b];
  const under = (j) => { for (let q = j; q >= 0; q = skeleton.parents[q]) if (q === b) return true; return false; };
  for (const j of joints) if (under(j)) { const d = qrot(turn, start.at[j].map((v, e) => v - pivot[e])); out.at[j] = pivot.map((v, e) => v + d[e]); out.rot[j] = qmul(turn, start.rot[j]); }
  return out;
}
// data's joints at frame f on a skeleton, posed once (a drag's solves meet the same data and frames again)
const posed = new WeakMap();
function poseOn(data, f, skeleton) {
  const bySkeleton = posed.get(data) ?? posed.set(data, new WeakMap()).get(data), byFrame = bySkeleton.get(skeleton) ?? bySkeleton.set(skeleton, new Map()).get(skeleton);
  if (!byFrame.has(f)) byFrame.set(f, jointsOf(data, formatOf(data).valuesAt(data, f, null), skeleton));
  return byFrame.get(f);
}
// how much each of the channels given moves each joint given at a frame: its place and its turn (a rotation vector,
// scaled by REACH), [joint][channel] -> [dx, dy, dz, rx, ry, rz]
function jacobian(data, skeleton, joints, f, ids) {
  const format = formatOf(data), base = format.valuesAt(data, f, null), start = jointsOf(data, base, skeleton);
  const nudged = ids.map((id) => movedPose(data, skeleton, start, base, format.valuesAt(data, f, { [id]: channelAt(data, id, f) + NUDGE }), joints));
  return joints.map((j) => nudged.map(({ at, rot }) => [...at[j].map((v, i) => (v - start.at[j][i]) / NUDGE), ...qlog(qmul(rot[j], qconj(start.rot[j]))).map((v) => (REACH * v) / NUDGE)]));
}
// (of the channels, those that move a joint's place at least LEADING of the most any does, most first, and with `turns`
// those that turn it as much of the most any turns it, so its own twist leads beside what moves it)
const leadingBy = (ids, sizes) => { const most = Math.max(...sizes); return ids.map((id, i) => [id, sizes[i]]).filter(([, s]) => s > 0 && s >= LEADING * most).sort((a, b) => b[1] - a[1]).map(([id]) => id); };
const ranked = (ids, rows, turns) => [...new Set([...leadingBy(ids, rows.map((m) => Math.hypot(...m.slice(0, 3)))), ...(turns ? leadingBy(ids, rows.map((m) => Math.hypot(...m.slice(3)))) : [])])];
const ownOf = ({ channel, component }) => channel ?? component;
// (a channel plays unless its bone's influence is 0: `part[index]`; a component of many bones always does)
const partOf = (id) => /^(.+)\[\d+\]$/.exec(id)?.[1];
const plays = (influence) => (id) => { const part = partOf(id); return !part || weightOf(influence, part) > 0; };

// the channels that move a curve's joint at a frame, most first (a curve of one channel: that one alone); with
// `turns`, those that turn it count too
export function leading(data, skeleton, curve, f, turns = false) {
  if (ownOf(curve) != null) return [ownOf(curve)];
  const all = formatOf(data).channels(data).map((c) => c.id);
  return ranked(all, jacobian(data, skeleton, [curve.joint], f, all)[0], turns);
}

// x with A x = b (A square, by Gaussian elimination), or null when A is singular
function solve(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    const p = M.reduce((best, row, r) => (r >= c && Math.abs(row[c]) > Math.abs(M[best][c]) ? r : best), c);
    if (Math.abs(M[p][c]) < 1e-18) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let e = c; e <= n; e++) M[r][e] -= k * M[c][e]; }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// The bones whose turns move a joint, as Blender's Auto IK: up from its parent to the limb's base (the bone under the
// first branch with two bones above it, as one bone only swings its end about a sphere), `more` branches further; the
// hips' joint moves by the root's place; `more` below 0, its parent bone alone (Auto IK off)
export function chainOf({ names, parents }, joint, more = 0) {
  if (parents[joint] < 0) return ['root'];
  if (more < 0) return [names[parents[joint]]];
  const out = [];
  for (let q = parents[joint]; q >= 0; q = parents[q]) {
    out.push(names[q]);
    const up = parents[q]; if (up >= 0 && out.length > 1 && parents.filter((p) => p === up).length > 1 && more-- <= 0) break;
  }
  return out;
}

// An elbow or knee of `bones` near straight at frame f leant HINGE toward the way it bends in the mean pose, so Auto IK
// folds it the way a body does: at full reach a straight limb bends either way alike (keys data; other data as it is)
const HINGE = 12 * Math.PI / 180, HINGES = /(Elbow|Knee)$/;
export function hingesLeant(data, bones, f, skeleton) {
  if (formatOf(data).id !== 'keys' || !skeleton.meanQ) return data;
  const { names, parents } = skeleton, at = jointsOf(data, formatOf(data).valuesAt(data, f), skeleton).at;
  const bendOf = (b) => { const c = parents.indexOf(b), u = at[b].map((v, e) => v - at[parents[b]][e]), w = at[c].map((v, e) => v - at[b][e]); return Math.acos(Math.max(-1, Math.min(1, u.reduce((s, v, e) => s + v * w[e], 0) / Math.hypot(...u) / Math.hypot(...w)))); };
  const leant = Object.fromEntries(bones.filter((n) => HINGES.test(n)).flatMap((n) => {
    const b = names.indexOf(n); if (b < 0 || parents.indexOf(b) < 0 || bendOf(b) >= HINGE) return [];
    const q = [0, 1, 2, 3].map((e) => channelAt(data, `${n}[${e}]`, f)), toward = qlog(qmul(qconj(q), skeleton.meanQ[b])), a = Math.hypot(...toward);
    return a < 1e-6 ? [] : [[n, qmul(q, qexp(toward.map((v) => (v * Math.min(1, HINGE / a)))))]];
  }));
  return Object.keys(leant).length ? keyPose(data, f / data.fps, leant) : data;
}

// A solver from the frame a gesture starts at, for the joints a Field moves (the curve's own by default) and those it
// holds: its channels, and at any frame the change of each of them (by id) moving each joint by its d in the Clip's
// space, with `turns` turning it by its r too, the held ones kept: δc = Jᵀ (J Jᵀ + λ I)⁻¹ [d; r; ...; 0]
export function solverFor(data, skeleton, curve, f0, { turns = false, joints = [curve.joint], holds: edge = [], influence = null, within = false, chain = null, ids: given = null } = {}) {
  const all = formatOf(data).channels(data).map((c) => c.id).filter(plays(influence)), { names, parents } = skeleton;
  // (within a brush: the turns that move the joints it reaches from inside it or just above it, a held child's turn from
  // above it so it can stay, the root's place where it reaches the root)
  const inside = new Set(joints.flatMap((j) => [parents[j] < 0 ? 'root' : names[parents[j]], ...(turns || edge.some((h) => parents[h] === j) ? [names[j]] : [])]));
  const brushed = within ? all.filter((id) => inside.has(partOf(id))) : [];
  // (with a chain, Auto IK's: the turns up each joint's chain, its own with `turns`)
  const chains = chain == null || within ? null : new Set(joints.flatMap((j) => [...chainOf(skeleton, j, chain), ...(turns ? [names[j]] : [])]));
  const chained = chains ? all.filter((id) => chains.has(partOf(id))) : [];
  // (channels of no bone, such as components, move the whole body: within a brush or a chain every joint outside holds)
  const holds = (within && !brushed.length) || (chains && !chained.length) ? names.map((_, j) => j).filter((j) => !joints.includes(j)) : edge, every = [...joints, ...holds];
  const own = (j) => (j === curve.joint ? ownOf(curve) : null), measured = !given && !brushed.length && !chained.length && joints.some((j) => own(j) == null) ? jacobian(data, skeleton, joints, f0, all) : [];
  const ids = given ?? (brushed.length ? brushed : chained.length ? chained : [...new Set(joints.flatMap((j, k) => (own(j) != null ? [own(j)] : ranked(all, measured[k], turns))))]);
  const last = formatOf(data).frames(data) - 1, kept = new Map(), moved = turns ? 6 : 3, rows = joints.length * moved + holds.length * 3;
  const at = (f) => {
    if (!kept.has(f)) {
      const each = jacobian(data, skeleton, every, f, ids), J = ids.map((_, c) => every.flatMap((_, k) => each[k][c].slice(0, k < joints.length ? moved : 3).map((v) => v * gripWeight(joints, k))));
      kept.set(f, { J, A: [...Array(rows).keys()].map((a) => [...Array(rows).keys()].map((b) => J.reduce((s, m) => s + m[a] * m[b], 0) + (a === b ? DAMP : 0))) });
    }
    return kept.get(f);
  };
  // (moves: each joint's { d, r? } in order, then the held ones', still by default)
  const solveAt = (f, moves) => {
    const { J, A } = at(Math.max(0, Math.min(last, f))), out = Object.fromEntries(ids.map((id) => [id, 0]));
    const b = [...moves.slice(0, joints.length).flatMap(({ d, r = [0, 0, 0] }, k) => (turns ? [...d, ...r.map((v) => REACH * v)] : d).map((v) => v * gripWeight(joints, k))), ...holds.flatMap((_, k) => moves[joints.length + k]?.d ?? [0, 0, 0])];
    const u = solve(A, b); if (!u) return out;
    ids.forEach((id, k) => { out[id] = J[k].reduce((s, v, e) => s + v * u[e], 0); });
    return out;
  };
  // (the same channels about other data, and its joints at a frame)
  const again = (d) => solverFor(d, skeleton, curve, f0, { turns, joints, holds, influence, ids });
  return { ids, components: ids, turns, joints, holds, solveAt, again, poseAt: (d, f) => poseOn(d, f, skeleton) };
}

// 1 where a linear map keeps handedness, -1 where it mirrors
const handedness = (map) => { const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(map); return Math.sign(x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0])); };
// A Field's solve on a curve's Clip, over data (where the gesture started, or its last step), as a damped least-squares
// IK does: each step solves what is left from where the last one left the joints, each joint's step kept within STEP and
// halved when what is left would not fall (the first step from data aside), until it is under DONE or the step is under
// DONE too (done). `from`, a solve's last data, starts it warm, as a drag's next frame does.
// -> { data, done, step() }
export function fieldSolve(data, solver, curve, field, from = null) {
  const sign = handedness(curve.unturn), of = new Map((field.joints ?? [{ joint: curve.joint, move: field.move, turn: field.turn }]).map((j) => [j.joint, j]));
  // (a turn is an axial vector: taken into the Clip's space it changes sign where the curve's unturn mirrors)
  const asked = (t) => solver.joints.map((j) => { const m = of.get(j); return m ? { d: curve.unturn(m.move(t)), r: m.turn ? curve.unturn(m.turn(t)).map((v) => v * sign) : [0, 0, 0] } : { d: [0, 0, 0], r: [0, 0, 0] }; });
  const every = [...solver.joints, ...solver.holds], start = new Map(), poseOf = (d, f) => solver.poseAt(d, f), last = formatOf(data).frames(data) - 1;
  const startAt = (f) => start.get(f) ?? start.set(f, poseOf(data, f)).get(f);
  // (what is left at a time on data: each moved joint's asked move and turn less what it has done, each held one's undone)
  const leftOn = (d) => { const memo = new Map(); return (t) => {
    const f = Math.max(0, Math.min(last, Math.round(t * data.fps)));
    if (memo.has(f)) return memo.get(f);
    const was = startAt(f), now = d === data ? was : poseOf(d, f), want = asked(f / data.fps);
    return memo.set(f, every.map((j, k) => {
      const d0 = now.at[j].map((v, e) => v - was.at[j][e]), r0 = solver.turns ? qlog(qmul(now.rot[j], qconj(was.rot[j]))) : [0, 0, 0], w = want[k] ?? { d: [0, 0, 0], r: [0, 0, 0] };
      return { d: w.d.map((v, e) => v - d0[e]), r: w.r.map((v, e) => v - r0[e]) };
    })).get(f);
  }; };
  // (what is left at every frame the window changes, as it plays: its root mean square, the measure least squares
  // lowers, and its most)
  const [w0, w1] = field.window.map((t, k) => Math.max(0, Math.min(last, (k ? Math.floor : Math.ceil)(t * data.fps))));
  const times = Array.from({ length: Math.max(0, w1 - w0 + 1) }, (_, k) => (w0 + k) / data.fps);
  const sizes = (left) => times.flatMap((t) => left(t).map(({ d, r }, k) => gripWeight(solver.joints, k) * Math.hypot(...d, ...r.map((v) => REACH * v))));
  const sizeOf = (left) => { const all = sizes(left); return Math.sqrt(all.reduce((s, v) => s + v * v, 0) / Math.max(1, all.length)); };
  const within = (v, most) => { const n = Math.hypot(...v); return n > most ? v.map((x) => (x * most) / n) : v; };
  // (solved at frames, blended between the two nearest so the change, and a key's slope from it, is continuous in time)
  const next = (d, by, left, most) => {
    const memo = new Map(), atFrame = (f) => memo.get(f) ?? memo.set(f, by.solveAt(f, left(f / data.fps).map(({ d: m, r }) => ({ d: within(m, most), r: within(r, most / REACH) })))).get(f);
    const times = new Map(), solved = (t) => times.get(t) ?? times.set(t, (() => {
      const x = t * data.fps, f = Math.floor(x + 1e-6), u = x - f; if (u < 1e-6) return atFrame(f);
      const a = atFrame(f), b = atFrame(f + 1); return Object.fromEntries(Object.keys(a).map((id) => [id, a[id] + (b[id] - a[id]) * u]));
    })()).get(t);
    return formatOf(d).edited(d, solved, field, solver.ids);
  };
  let by = from ? solver.again(from) : solver, left = leftOn(from ?? data), most = STEP, forced = !from;
  const self = { data: from ?? data, done: false };
  const finished = () => (self.done = Math.max(0, ...sizes(left)) <= DONE || most < DONE);
  self.step = () => {
    if (self.done || finished()) return self;
    const d = next(self.data, by, left, most), dLeft = leftOn(d);
    if (!forced && sizeOf(dLeft) >= sizeOf(left)) { most /= 2; finished(); return self; }
    forced = false; self.data = d; left = dLeft; by = solver.again(d); finished();
    return self;
  };
  return self;
}
// the Clip's data after a Field, solved to the end (fieldSolve)
export function fieldEdited(data, solver, curve, field) {
  const solve = fieldSolve(data, solver, curve, field);
  for (let k = 0; k < STEPS && !solve.done; k++) solve.step();
  return solve.data;
}
// the same as the format's edits it keeps (components' and samples' Bezier differences, a keys body's F-curves)
export const fieldEdits = (data, solver, curve, field) => editsOf(fieldEdited(data, solver, curve, field));
