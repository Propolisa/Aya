// The body the channels drive: the channel layout, local poses from channels, and the centre of mass. Channels are the
// analysis's (src/corpus/analysis.js tracks): the root's forward and sideways speed, turn rate and height, each bone's
// rotation vector off its orient rotation, then each contact point's contact. Quaternions are [w, x, y, z] inside the
// core, as the analysis writes them, and xyzw in the files and frames it hands out.
import { qmul, qexp, qlog, qconj, qrot, CONTACT_POINTS } from '../corpus/analysis.js';
import { Body } from './synth.js';

export { CONTACT_POINTS };
export const ROOT = { forward: 0, side: 1, turn: 2, height: 3 }, JOINTS = 4;
export const rotationOf = (bone) => JOINTS + 3 * bone;
export const contactOf = (channels, point) => channels - CONTACT_POINTS.length + point;
export const boneOfChannel = (c) => (c < JOINTS ? 0 : Math.floor((c - JOINTS) / 3));

export const toXyzw = ([w, x, y, z]) => [x, y, z, w];
export const toWxyz = ([x, y, z, w]) => [w, x, y, z];

// each bone's local rotation, xyzw into `out`; the hips' within the character's heading frame
export function localPose(skeleton, x, out = new Float32Array(4 * skeleton.names.length)) {
  skeleton.names.forEach((_, b) => {
    const r = rotationOf(b), q = qmul(skeleton.meanQ[b], qexp([x[r], x[r + 1], x[r + 2]]));
    out[4 * b] = q[1]; out[4 * b + 1] = q[2]; out[4 * b + 2] = q[3]; out[4 * b + 3] = q[0];
  });
  return out;
}

// a share of the body's mass per bone, carried by the segment from its joint toward its children (Winter's table, lumped)
const MASS = { Hips: 0.142, Chest: 0.07, Chest2: 0.07, Chest3: 0.07, Chest4: 0.07, Neck: 0.02, Head: 0.07, Collar: 0.01, Shoulder: 0.028, Elbow: 0.016, Wrist: 0.006, Hip: 0.1, Knee: 0.0465, Ankle: 0.0145, Toe: 0 };
const massOf = (name) => MASS[name.replace(/^(Right|Left)/, '')] ?? 0;
export function massModel(skeleton) {
  const children = skeleton.names.map((_, b) => skeleton.parents.flatMap((p, c) => (p === b ? [c] : [])));
  const mass = skeleton.names.map(massOf), total = mass.reduce((a, m) => a + m, 0);
  return { children, mass: mass.map((m) => m / total) };
}
// the centre of mass of joint positions `at`, each bone's mass at the middle of its segment
export function centreOfMass({ children, mass }, at) {
  const c = [0, 0, 0];
  at.forEach((p, b) => {
    if (!mass[b]) return;
    const ends = children[b], end = ends.length ? ends.reduce((s, k) => s.map((v, i) => v + at[k][i] / ends.length), [0, 0, 0]) : p;
    for (let i = 0; i < 3; i++) c[i] += mass[b] * (p[i] + end[i]) / 2;
  });
  return c;
}

// the physical body (synth.js) on a model's skeleton, for its forward kinematics and its prior-weighted constraint
// solve, which here also takes the centre of mass as a constraint ({ com: true, target, weight }, its height left free)
export class ModelBody extends Body {
  constructor(skeleton) { super({ ...skeleton, offsets: skeleton.rest, tips: [] }); this.mass = massModel(skeleton); }
  centre(x) { return centreOfMass(this.mass, this.fk(x, this.position).at); }
  residual(pose, c) {
    if (!c.com) return super.residual(pose, c);
    const m = centreOfMass(this.mass, pose.at); return [(c.target[0] - m[0]) * c.weight, 0, (c.target[2] - m[2]) * c.weight];
  }
}

// ---- limbs solved in closed form (Holden, "Simple Two Joint IK"): world positions `at` and rotations `rot` (wxyz) as
// Body.fk answers them; a bone's channels are turned by a rotation in its own frame
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v); return l > 1e-9 ? v.map((c) => c / l) : null; };
const angle = (u, v) => Math.acos(Math.max(-1, Math.min(1, dot(unit(u), unit(v)))));
const about = (axis, by, rotation) => { const a = qrot(qconj(rotation), axis), s = Math.sin(by / 2); return [Math.cos(by / 2), a[0] * s, a[1] * s, a[2] * s]; };
function turn(x, meanQ, bone, r) {
  const k = rotationOf(bone), v = qlog(qmul(qconj(meanQ[bone]), qmul(qmul(meanQ[bone], qexp([x[k], x[k + 1], x[k + 2]])), r)));
  x[k] = v[0]; x[k + 1] = v[1]; x[k + 2] = v[2];
}
// joints a (hip) and b (knee) turned so c (ankle) reaches `target`, the limb bending in the plane it bends in now, leaning
// toward `pole` as it straightens (POLE m of it), so the bend never flips (within a few mm of the target then); near
// full reach the reach eases past what the limb reaches as posed (SOFT of the limb, softReach), so it never snaps straight
const POLE = 0.05, SOFT = 0.03;
// a reach `far` eased over the last `soft` m of the limb's `most` (Nicholas' soft IK), never short of what the limb
// reaches as posed (`posed`): the ease softens only the stretch the IK adds, never what the motion poses
export const softReach = (far, most, soft, posed) => Math.max(Math.min(far, posed), far > most - soft ? most - soft * Math.exp(-(far - (most - soft)) / soft) : far);
export function twoBone(x, meanQ, { at, rot }, [a, b, c], target, pole, eased = SOFT) {
  const A = at[a], B = at[b], Cc = at[c], lab = Math.hypot(...sub(B, A)), lcb = Math.hypot(...sub(B, Cc));
  const far = Math.max(1e-4, Math.hypot(...sub(target, A))), lat = softReach(far, lab + lcb, eased * (lab + lcb), Math.hypot(...sub(Cc, A)));
  const bend = unit(cross(sub(Cc, A), sub(B, A).map((v, k) => v + POLE * pole[k]))); if (!bend) return;
  const hip = Math.acos(Math.max(-1, Math.min(1, (lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat)))) - angle(sub(Cc, A), sub(B, A));
  const knee = Math.acos(Math.max(-1, Math.min(1, (lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb)))) - angle(sub(A, B), sub(Cc, B));
  const swing = unit(cross(sub(Cc, A), sub(target, A)));
  turn(x, meanQ, a, swing ? qmul(about(swing, angle(sub(Cc, A), sub(target, A)), rot[a]), about(bend, hip, rot[a])) : about(bend, hip, rot[a]));
  turn(x, meanQ, b, about(bend, knee, rot[b]));
}
// a bone turned so its child joint points toward `target`
export function aim(x, meanQ, { at, rot }, bone, child, target) {
  const from = sub(at[child], at[bone]), to = sub(target, at[bone]), axis = unit(cross(from, to));
  if (axis) turn(x, meanQ, bone, about(axis, angle(from, to), rot[bone]));
}
