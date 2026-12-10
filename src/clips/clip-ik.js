// IK in a Clip, as Blender's IK constraint on a limb (chain length 2): the limb's end held on a target keyed in the Clip,
// its middle joint bending in the plane its keys give. It is the Clip's own graph: a point input per limb, keyed in its
// `points` data, and a Two Bone IK node reading it, so it plays the same wherever the Clip plays. The limb's turns are
// kept solved to the target (ikSynced), so its keys always hold the pose shown and clearing IK keeps it.
import { GAME_SKELETON, chainOf } from '../motion/bones.js';
import { qconj, qmul, qrot } from '../corpus/analysis.js';
import { Layer } from '../motion/stack.js';
import { bendOf, naturalBend } from '../motion/layers/two-bone-ik.js';
import { formatOf, keyPose, keyTimes, keysBody } from './formats.js';
import { curveAt } from './fcurve.js';
import { jointsOf } from './curve-edit.js';
import { setIn } from './clips.commands.js';
import { valueAt } from './library.js';

export const LIMBS = { left_arm: 'Left Arm', right_arm: 'Right Arm', left_leg: 'Left Leg', right_leg: 'Right Leg' };
export const bonesOf = (limb) => chainOf(GAME_SKELETON, limb).map((b) => GAME_SKELETON.names[b]);
// the limb a bone ends, or null
export const limbEndedBy = (bone) => Object.keys(LIMBS).find((limb) => bonesOf(limb).at(-1) === bone) ?? null;

export const ikOf = (clip, limb) => clip.layers?.find((l) => l.kind === 'two-bone-ik' && l.settings?.input === limb && l.settings?.space === 'input') ?? null;
export const ikLimbs = (clip) => Object.keys(LIMBS).filter((limb) => ikOf(clip, limb));

const sub = (a, b) => a.map((v, e) => v - b[e]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const n = Math.hypot(...v); return n > 1e-12 ? v.map((x) => x / n) : null; };
// the shortest turn taking direction a onto b
function fromTo(a, b) {
  const [u, v] = [unit(a), unit(b)]; if (!u || !v) return [1, 0, 0, 0];
  const c = dot(u, v), axis = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (c < -1 + 1e-9) { const side = unit([-u[1], u[0], 0]) ?? [0, 0, 1]; return [0, ...side]; }
  const q = [1 + c, ...axis], n = Math.hypot(...q);
  return q.map((x) => x / n);
}
// a limb's own turns { a, b, c } putting its end on `target`, its middle joint kept in the plane it bends in now, its end
// bone following it or, with `keep`, keeping its turn in the Clip (as the Two Bone IK node's)
export function limbSolved(pose, [a, b, c], parentOf, target, natural, keep) {
  const A = pose.at[a], B = pose.at[b], C = pose.at[c], upper = Math.hypot(...sub(B, A)), lower = Math.hypot(...sub(C, B));
  const toTarget = sub(target, A), far = Math.hypot(...toTarget), u = unit(toTarget);
  if (!u || upper < 1e-6 || lower < 1e-6) return null;
  const reach = Math.max(Math.abs(upper - lower) + 1e-6, Math.min(upper + lower, far));
  const way = bendOf([0, 0, 0], A, B, C, natural), bend = unit(sub(way, u.map((v) => v * dot(way, u)))) ?? [0, -1, 0];
  const cos = Math.max(-1, Math.min(1, (upper * upper + reach * reach - lower * lower) / (2 * upper * reach))), sin = Math.sqrt(1 - cos * cos);
  const middle = A.map((v, e) => v + u[e] * upper * cos + bend[e] * upper * sin), end = A.map((v, e) => v + u[e] * reach);
  const ra = qmul(fromTo(sub(B, A), sub(middle, A)), pose.rot[a]);
  const rb = qmul(fromTo(qrot(qmul(ra, qconj(pose.rot[a])), sub(C, B)), sub(end, middle)), qmul(qmul(ra, qconj(pose.rot[a])), pose.rot[b]));
  return { a: qmul(qconj(pose.rot[parentOf(a)] ?? [1, 0, 0, 0]), ra), b: qmul(qconj(ra), rb), c: qmul(qconj(keep ? rb : pose.rot[b]), pose.rot[c]) };
}

const endOf = (body, limb, t, skeleton) => jointsOf(body, formatOf(body).valuesAt(body, t * body.fps, null), skeleton).at[skeleton.names.indexOf(bonesOf(limb).at(-1))];
// a Clip's points with its limbs' targets keyed where their ends are at times
const targetsKeyed = (clip, limbs, times, skeleton) => times.reduce((d, t) => keyPose(d, t, Object.fromEntries(limbs.map((limb) => [limb, endOf(clip.data.body, limb, t, skeleton)]))), clip.data.points ?? keysBody([], clip.data.body.fps));
// a Clip whose IK targets follow its body at time t on the limbs of `bones` (a pose put there carries its hands and feet)
export function targetsFollow(clip, t, bones, skeleton) {
  const limbs = ikLimbs(clip).filter((limb) => bonesOf(limb).some((b) => bones.includes(b)));
  return limbs.length ? { ...clip, data: { ...clip.data, points: targetsKeyed(clip, limbs, [t], skeleton) } } : clip;
}

// a limb's target at time t, in the Clip's space
export const targetAt = (points, limb, t) => [0, 1, 2].map((index) => curveAt(points.fcurves.find((c) => c.part === limb && c.index === index), t, points.fps));
// a Clip's points with a limb's target moved by move(t) in the Clip's space (an edit: { window, at })
export function targetMoved(points, limb, move, edit) {
  const ids = [0, 1, 2].map((e) => `${limb}[${e}]`);
  return formatOf(points).edited(points, (t) => { const d = move(t); return Object.fromEntries(ids.map((id, e) => [id, d[e]])); }, edit, ids);
}

// a Clip with IK on a limb: its target keyed where its end is at each of the body's keys, read by a Two Bone IK node
export function withIk(clip, limb, skeleton) {
  const body = clip.data.body;
  if (formatOf(body ?? {})?.id !== 'keys') throw new Error('IK keys a body kept as keys: pose-mode commands keep it so first (keysToEdit)');
  const times = keyTimes(body).length ? keyTimes(body) : [0], points = targetsKeyed(clip, [limb], times, skeleton);
  const input = { name: limb, type: 'point', default: endOf(body, limb, times[0], skeleton), description: `Where the ${LIMBS[limb].toLowerCase()}'s end reaches, keyed` };
  const layer = Layer.parse({ kind: 'two-bone-ik', name: `${LIMBS[limb]} IK`, settings: { chain: limb, space: 'input', input: limb, target: [0, 0, 0], pole: [0, 0, 0], keep: limb.endsWith('_leg') } });
  return { ...clip, data: { ...clip.data, points }, inputs: [...(clip.inputs ?? []).filter((i) => i.name !== limb), input], layers: [...(clip.layers ?? []).filter((l) => l !== ikOf(clip, limb)), layer] };
}
// a Clip without IK on a limb, its keys as they were solved
export function withoutIk(clip, limb) {
  const points = clip.data.points && { ...clip.data.points, parts: clip.data.points.parts.filter((p) => p !== limb), fcurves: clip.data.points.fcurves.filter((c) => c.part !== limb) };
  const { points: _, ...rest } = clip.data;
  return { ...clip, data: points?.parts.length ? { ...rest, points } : rest, inputs: (clip.inputs ?? []).filter((i) => i.name !== limb), layers: (clip.layers ?? []).filter((l) => l !== ikOf(clip, limb)) };
}
// a Clip's IK influence on a limb, 0 to 1
export const withInfluence = (clip, limb, weight) => ({ ...clip, layers: clip.layers.map((l) => (l === ikOf(clip, limb) ? { ...l, weight } : l)) });

// the Clip's body with each IK limb's turns solved to its target at every time either is keyed, mixed by the IK's
// influence; the body as it was when no limb has IK
export function ikSynced(clip, skeleton) {
  let body = clip.data.body;
  const limbs = ikLimbs(clip).filter((limb) => clip.data.points?.parts.includes(limb)); if (!limbs.length || formatOf(body ?? {})?.id !== 'keys') return body;
  const parentOf = (b) => skeleton.parents[b];
  for (const limb of limbs) {
    const names = bonesOf(limb), joints = names.map((n) => skeleton.names.indexOf(n)), { weight, settings } = ikOf(clip, limb);
    for (const t of [...new Set([...keyTimes(body), ...keyTimes(clip.data.points, [limb])])].sort((x, y) => x - y)) {
      const pose = jointsOf(body, formatOf(body).valuesAt(body, t * body.fps, null), skeleton), aim = targetAt(clip.data.points, limb, t);
      const goal = pose.at[joints[2]].map((v, e) => v + (aim[e] - v) * weight), solved = limbSolved(pose, joints, parentOf, goal, naturalBend(limb), settings.keep);
      if (solved) body = keyPose(body, t, { [names[0]]: solved.a, [names[1]]: solved.b, [names[2]]: solved.c });
    }
  }
  return body;
}

// the Character a Clip is shown on, whose proportions its IK is solved with (set by the interface; none in Node)
export const shownRig = { skeleton: () => null };
// after a change to a Clip at data path `at`: its IK limbs' turns solved again to their targets
export function keepIk(ctx, at) {
  const clip = valueAt(ctx.doc.data, at), skeleton = shownRig.skeleton(); if (!clip?.data || !skeleton) return;
  const body = ikSynced(clip, skeleton);
  if (body !== clip.data.body) setIn(ctx, [...at, 'data', 'body'], body);
}
