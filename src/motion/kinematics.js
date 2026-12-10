// Kinematics for the pose layers over typed arrays, so a frame allocates nothing: a skeleton posed in the world from the
// channels as Body.fk poses it (each joint's position and rotation), bones turned in place by a rotation in the world,
// and the solvers the layers share: two-bone IK, FABRIK and a shared aim. Quaternions are [w, x, y, z].
import { rotationOf, ROOT, softReach } from './body.js';

// ---- quaternions and vectors, written into `out`
export function qmul(out, a, b) {
  const w = a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], x = a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2];
  const y = a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], z = a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0];
  out[0] = w; out[1] = x; out[2] = y; out[3] = z;
  return out;
}
export const qconj = (out, q) => { out[0] = q[0]; out[1] = -q[1]; out[2] = -q[2]; out[3] = -q[3]; return out; };
export const qset = (out, w, x, y, z) => { out[0] = w; out[1] = x; out[2] = y; out[3] = z; return out; };
export function qexp(out, x, y, z) {
  const a = Math.hypot(x, y, z), s = a > 1e-12 ? Math.sin(a / 2) / a : 0.5;
  return qset(out, Math.cos(a / 2), x * s, y * s, z * s);
}
// a rotation's vector (axis times angle) into out[k], out[k + 1], out[k + 2]
export function qlog(out, k, q) {
  const s = q[0] < 0 ? -1 : 1, x = q[1] * s, y = q[2] * s, z = q[3] * s, n = Math.hypot(x, y, z), a = 2 * Math.atan2(n, q[0] * s) / Math.max(n, 1e-12);
  out[k] = x * a; out[k + 1] = y * a; out[k + 2] = z * a;
  return out;
}
export const angleOf = (q) => 2 * Math.atan2(Math.hypot(q[1], q[2], q[3]), Math.abs(q[0]));
export function rotate(out, q, v) {
  const tx = 2 * (q[2] * v[2] - q[3] * v[1]), ty = 2 * (q[3] * v[0] - q[1] * v[2]), tz = 2 * (q[1] * v[1] - q[2] * v[0]);
  const x = v[0] + q[0] * tx + q[2] * tz - q[3] * ty, y = v[1] + q[0] * ty + q[3] * tx - q[1] * tz, z = v[2] + q[0] * tz + q[1] * ty - q[2] * tx;
  out[0] = x; out[1] = y; out[2] = z;
  return out;
}
export function axisAngle(out, ax, ay, az, angle) {
  const l = Math.hypot(ax, ay, az), s = l > 1e-12 ? Math.sin(angle / 2) / l : 0;
  return qset(out, Math.cos(angle / 2), ax * s, ay * s, az * s);
}
// the shortest rotation taking direction u to direction v (identity when either is too short to have one)
export function fromTo(out, u, v) {
  const lu = Math.hypot(u[0], u[1], u[2]), lv = Math.hypot(v[0], v[1], v[2]);
  if (lu < 1e-9 || lv < 1e-9) return qset(out, 1, 0, 0, 0);
  const d = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv);
  if (d < -1 + 1e-9) return Math.abs(u[0]) < 0.9 ? axisAngle(out, 0, -u[2], u[1], Math.PI) : axisAngle(out, u[2], 0, -u[0], Math.PI);
  const cx = (u[1] * v[2] - u[2] * v[1]) / (lu * lv), cy = (u[2] * v[0] - u[0] * v[2]) / (lu * lv), cz = (u[0] * v[1] - u[1] * v[0]) / (lu * lv), n = Math.hypot(1 + d, cx, cy, cz);
  return qset(out, (1 + d) / n, cx / n, cy / n, cz / n);
}
// a rotation scaled by t along its own arc (t of its angle), its angle kept within `most` rad
export function scaled(out, q, t, most = Infinity) {
  const s = q[0] < 0 ? -1 : 1, n = Math.hypot(q[1], q[2], q[3]), angle = Math.min(most, 2 * Math.atan2(n, q[0] * s) * t);
  return n < 1e-12 ? qset(out, 1, 0, 0, 0) : axisAngle(out, q[1] * s, q[2] * s, q[3] * s, angle);
}
export const sub = (out, a, b) => { out[0] = a[0] - b[0]; out[1] = a[1] - b[1]; out[2] = a[2] - b[2]; return out; };
export const length = (v) => Math.hypot(v[0], v[1], v[2]);
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const copy3 = (out, v) => { out[0] = v[0]; out[1] = v[1]; out[2] = v[2]; return out; };
export const lerp3 = (out, a, b, t) => { out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t; return out; };
// a vector in the character's frame (right, up, ahead) in the world's axes, for a heading and the skeleton's right side
export function fromCharacter(out, v, heading, right) {
  const c = Math.cos(heading), s = Math.sin(heading), x = v[0] * right;
  out[0] = c * x + s * v[2]; out[1] = v[1]; out[2] = -s * x + c * v[2];
  return out;
}
// a world vector in the character's frame (right, up, ahead)
export function toCharacter(out, v, heading, right) {
  const c = Math.cos(heading), s = Math.sin(heading), x = c * v[0] - s * v[2], z = s * v[0] + c * v[2];
  out[0] = x * right; out[1] = v[1]; out[2] = z;
  return out;
}

const Q1 = new Float64Array(4), V1 = new Float64Array(3), V2 = new Float64Array(3), V3 = new Float64Array(3), P1 = new Float64Array(4), P2 = new Float64Array(4);

// A skeleton posed in the world: `joint[b]` its joint's position and `turned[b]` its rotation (views into `at` and `rot`)
export class Pose {
  constructor(skeleton) {
    const n = skeleton.names.length, views = (array, size) => Array.from({ length: n }, (_, b) => array.subarray(size * b, size * (b + 1)));
    this.parents = skeleton.parents; this.offsets = skeleton.rest.map((o) => Float64Array.from(o)); this.meanQ = skeleton.meanQ.map((q) => Float64Array.from(q));
    this.at = new Float64Array(3 * n); this.rot = new Float64Array(4 * n); this.joint = views(this.at, 3); this.turned = views(this.rot, 4);
    this.frame = new Float64Array(4); this.lean = 1;
    const children = skeleton.parents.map((_, b) => skeleton.parents.flatMap((p, c) => (p === b ? [c] : [])));
    const below = (b) => children[b].flatMap((c) => [c, ...below(c)]);
    this.below = skeleton.parents.map((_, b) => Int32Array.from(below(b)));
  }
  // posed from channels as Body.fk poses them: the hips at the body's place and base, turned to its heading and bank
  update(x, { heading, position, base, bank = 0 }) {
    const yaw = qset(P1, Math.cos(heading / 2), 0, Math.sin(heading / 2), 0);
    qmul(this.frame, yaw, qset(P2, Math.cos(bank / 2), 0, 0, -Math.sin(bank / 2))); this.lean = Math.cos(bank);
    this.parents.forEach((p, b) => {
      const r = rotationOf(b), local = qmul(P2, this.meanQ[b], qexp(P1, x[r], x[r + 1], x[r + 2])), at = this.joint[b];
      if (p < 0) {
        const side = Math.sin(bank) * x[ROOT.height];
        qmul(this.turned[b], this.frame, local); at[0] = position[0] + side * Math.cos(heading); at[1] = x[ROOT.height] * this.lean + (base ?? 0); at[2] = position[2] - side * Math.sin(heading);
        return;
      }
      qmul(this.turned[b], this.turned[p], local); rotate(at, this.turned[p], this.offsets[b]);
      at[0] += this.joint[p][0]; at[1] += this.joint[p][1]; at[2] += this.joint[p][2];
    });
    return this;
  }
  // a bone turned about its joint by `q`, a rotation in the world: its channels, and every bone below it moved with it
  turn(x, bone, q) {
    const own = this.turned[bone], parent = this.parents[bone] < 0 ? this.frame : this.turned[this.parents[bone]];
    qmul(own, q, own);
    qmul(P2, qconj(P1, this.meanQ[bone]), qmul(P2, qconj(P2, parent), own));
    qlog(x, rotationOf(bone), P2);
    const pivot = this.joint[bone];
    for (const d of this.below[bone]) {
      const at = this.joint[d];
      qmul(this.turned[d], q, this.turned[d]); rotate(at, q, sub(at, at, pivot));
      at[0] += pivot[0]; at[1] += pivot[1]; at[2] += pivot[2];
    }
  }
  // the hips raised by `dy` m (lowered when negative), every joint with them
  raise(x, dy) {
    x[ROOT.height] += dy;
    for (let b = 0; b < this.parents.length; b++) this.joint[b][1] += dy * this.lean;
  }
}

// a frame's pose joints where the Character's model draws them (its `drawn`, else as they are), worked out again only
// once the pose has moved
const drawnBy = new WeakMap();
export function drawnJoints(f, pose) {
  if (!f.drawn) return pose.joint;
  const was = drawnBy.get(f), same = (a, b) => a.every((v, k) => v === b[k]);
  if (was && same(was.at, pose.at) && same(was.rot, pose.rot)) return was.joints;
  const joints = f.drawn(pose, f.world);
  drawnBy.set(f, { at: Float64Array.from(pose.at), rot: Float64Array.from(pose.rot), joints });
  return joints;
}

// a skeleton's mean pose (every channel 0) at the origin, heading 0: the frame bone axes and sockets are measured in
const means = new WeakMap();
export const meanPose = (skeleton) => means.get(skeleton) ?? means.set(skeleton, new Pose(skeleton).update(new Float64Array(rotationOf(skeleton.names.length)), { heading: 0, position: [0, 0, 0], base: 0 })).get(skeleton);
// a direction or offset given in the mean pose's world, in a bone's own frame (so it turns with the bone)
export function inBone(skeleton, bone, v) {
  const out = new Float64Array(3);
  return rotate(out, qconj(new Float64Array(4), meanPose(skeleton).turned[bone]), v);
}

// joints a (the root), b and c (the end) turned so c reaches `target`, or as near as the limb reaches; b bends toward
// `pole` (a direction in the world), else in the plane it bends in now. `soft` eases the last share of the reach past the
// limb's reach as posed, so it never snaps straight (body.js softReach); 0 reaches exactly. Analytic: law of cosines, then two shortest turns,
// each taken `weight` of the way: the limb eases from its pose to the solved one, so a weight from 0 never jumps.
export function twoBoneIk(pose, x, a, b, c, target, pole, soft = 0, weight = 1) {
  const A = pose.joint[a], B = pose.joint[b], C = pose.joint[c], upper = distance(A, B), lower = distance(B, C);
  const toTarget = sub(V1, target, A), far = length(toTarget);
  if (far < 1e-6 || upper < 1e-6 || lower < 1e-6) return;
  const most = upper + lower, least = Math.abs(upper - lower) + 1e-6, eased = soft > 0 ? softReach(far, most, soft * most, distance(A, C)) : far, reach = Math.max(least, Math.min(most, eased));
  const ux = toTarget[0] / far, uy = toTarget[1] / far, uz = toTarget[2] / far;
  // (the bend: the pole, or the middle joint's offset now, less its part along the reach)
  const bend = pole && length(pole) > 1e-9 ? copy3(V2, pole) : sub(V2, B, A), along = bend[0] * ux + bend[1] * uy + bend[2] * uz;
  bend[0] -= along * ux; bend[1] -= along * uy; bend[2] -= along * uz;
  let lb = length(bend);
  if (lb < 1e-9) { sub(bend, B, A); const a2 = bend[0] * ux + bend[1] * uy + bend[2] * uz; bend[0] -= a2 * ux; bend[1] -= a2 * uy; bend[2] -= a2 * uz; lb = length(bend); }
  if (lb < 1e-9) return;
  const cos = Math.max(-1, Math.min(1, (upper * upper + reach * reach - lower * lower) / (2 * upper * reach))), sin = Math.sqrt(1 - cos * cos);
  const middle = V3;
  for (let k = 0; k < 3; k++) middle[k] = A[k] + (k === 0 ? ux : k === 1 ? uy : uz) * upper * cos + bend[k] / lb * upper * sin;
  pose.turn(x, a, scaled(Q1, fromTo(Q1, sub(V1, B, A), sub(V2, middle, A)), weight));
  for (let k = 0; k < 3; k++) V2[k] = A[k] + (k === 0 ? ux : k === 1 ? uy : uz) * reach - middle[k];
  pose.turn(x, b, scaled(Q1, fromTo(Q1, sub(V1, C, B), V2), weight));
}

// FABRIK (Aristidou and Lasenby): a chain's joints (root to end) moved back and forth along its bones until its end
// meets the target or `iterations` pass, its root kept; then each bone turned onto its new direction. `points` holds 3
// numbers a joint and the root's place after them, `lengths` one a bone.
export function fabrik(pose, x, chain, target, iterations, tolerance, points, lengths) {
  const n = chain.length, last = n - 1, root = 3 * n;
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) points[3 * i + k] = pose.joint[chain[i]][k];
  for (let k = 0; k < 3; k++) points[root + k] = points[k];
  for (let i = 0; i < last; i++) lengths[i] = distance(pose.joint[chain[i]], pose.joint[chain[i + 1]]);
  for (let step = 0; step < iterations; step++) {
    if (Math.hypot(points[3 * last] - target[0], points[3 * last + 1] - target[1], points[3 * last + 2] - target[2]) <= tolerance) break;
    for (let k = 0; k < 3; k++) points[3 * last + k] = target[k];
    for (let i = last - 1; i >= 0; i--) placeAlong(points, i, i + 1, lengths[i]);
    for (let k = 0; k < 3; k++) points[k] = points[root + k];
    for (let i = 1; i < n; i++) placeAlong(points, i, i - 1, lengths[i - 1]);
  }
  for (let i = 0; i < last; i++) {
    const bone = pose.joint[chain[i]];
    sub(V1, pose.joint[chain[i + 1]], bone); for (let k = 0; k < 3; k++) V2[k] = points[3 * (i + 1) + k] - bone[k];
    pose.turn(x, chain[i], fromTo(Q1, V1, V2));
  }
}
// point i placed `l` from point `from`, toward where it is
function placeAlong(points, i, from, l) {
  const d = Math.hypot(points[3 * i] - points[3 * from], points[3 * i + 1] - points[3 * from + 1], points[3 * i + 2] - points[3 * from + 2]) || 1e-9;
  for (let k = 0; k < 3; k++) points[3 * i + k] = points[3 * from + k] + (points[3 * i + k] - points[3 * from + k]) * l / d;
}

// a rotation from Euler angles in degrees, X then Y then Z (Blender's XYZ)
export function fromEuler(out, [x, y, z]) {
  const r = Math.PI / 360, cx = Math.cos(x * r), sx = Math.sin(x * r), cy = Math.cos(y * r), sy = Math.sin(y * r), cz = Math.cos(z * r), sz = Math.sin(z * r);
  return qset(out, cx * cy * cz + sx * sy * sz, sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz);
}
