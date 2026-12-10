// Joint rotations as the checks read them: a frame's world rotations (x, y, z, w a joint, frame.rotations), each
// joint's own relative to its parent, the turn between two, and a joint's swing and twist about its bone.
const DEG = 180 / Math.PI;
export const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const conj = (q) => [-q[0], -q[1], -q[2], q[3]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const rotate = (q, v) => mul(mul(q, [v[0], v[1], v[2], 0]), conj(q)).slice(0, 3);
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

// the angle between two rotations, degrees, whichever sign each quaternion has
export const turn = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(dot(a, b)))) * DEG;
// the rotation a share t of the way from a to b, the short way
export function slerp(a, b, t) {
  const d = dot(a, b), s = d < 0 ? -1 : 1, c = Math.min(1, d * s), angle = Math.acos(c);
  if (angle < 1e-6) return a.slice();
  const ka = Math.sin((1 - t) * angle) / Math.sin(angle), kb = s * Math.sin(t * angle) / Math.sin(angle);
  return a.map((x, k) => x * ka + b[k] * kb);
}

// each joint's rotation relative to its parent's (the root's in the world), or null for a frame without rotations
const locals = new WeakMap();
export function localsOf(frame) {
  if (!frame?.rotations) return null;
  if (!locals.has(frame)) { const { parents } = frame.skeleton, r = frame.rotations; locals.set(frame, r.map((q, j) => (parents[j] < 0 ? q : mul(conj(r[parents[j]]), q)))); }
  return locals.get(frame);
}

// each joint's bone in its own frame, the axis it twists about: toward its child (one on its own side), or for a
// leaf the bone into it; found once per skeleton from the first frame read
const axes = new WeakMap();
const sideOf = (name) => /^(Left|Right)/.exec(name)?.[1] ?? '';
function axesOf(frame) {
  const { names, parents } = frame.skeleton;
  if (!axes.has(frame.skeleton)) axes.set(frame.skeleton, names.map((name, j) => {
    const children = parents.flatMap((p, c) => (p === j ? [c] : [])), child = children.find((c) => sideOf(names[c]) === sideOf(name)) ?? children[0];
    const [from, to] = child !== undefined ? [j, child] : [parents[j], j];
    return from < 0 ? null : unit(rotate(conj(frame.rotations[j]), frame.joints[to].map((v, k) => v - frame.joints[from][k])));
  }));
  return axes.get(frame.skeleton);
}
// a joint's swing (how far its bone has turned from rest, degrees) and twist (about the bone, signed degrees)
export function swingTwist(frame, j) {
  const q = localsOf(frame)?.[j], axis = axesOf(frame)[j]; if (!q || !axis) return null;
  const s = q[3] < 0 ? -1 : 1, along = (q[0] * axis[0] + q[1] * axis[1] + q[2] * axis[2]) * s, w = q[3] * s;
  const swung = rotate(q, axis);
  return { swing: Math.acos(Math.max(-1, Math.min(1, swung[0] * axis[0] + swung[1] * axis[1] + swung[2] * axis[2]))) * DEG, twist: 2 * Math.atan2(along, w) * DEG };
}
