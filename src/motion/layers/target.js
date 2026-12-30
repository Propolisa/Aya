// Where a layer aims: a point in the character's frame (right, up from the ground, ahead), in the world, or at a socket:
// a point held in a bone's frame, so it moves with the bone (hands on a box carried before the chest).
import { z } from 'zod';
import { boneOf } from '../bones.js';
import { CANONICAL_RIGHT } from '../handedness.js';
import { copy3, fromCharacter, meanPose, qconj, qexp, qlog, qmul, rotate } from '../kinematics.js';
import { rotationOf } from '../body.js';

export const Vec3 = z.tuple([z.number(), z.number(), z.number()]);
export const BoneRef = (bone, description) => z.string().default(bone).meta({ description: `${description}: a chain (its end bone) or a bone` });

// a target's settings, aiming at `at` in the character's frame by default
export const targetSettings = (at, socket = 'spine') => ({
  space: z.enum(['character', 'world', 'clip', 'socket', 'found', 'input', 'aim', 'asked']).default('character').meta({ description: 'What the target is measured from',
    names: { clip: 'Clip' },
    descriptions: { character: 'The character: right, up from the ground, ahead', world: "The world's x, y and z",
      clip: "Fixed in the Clip's own space: still in the world wherever the Clip is placed (the world's, outside a Clip)", socket: "A bone: right, up and ahead of it as the mean pose holds it, turning with it",
      found: "What its rule's situation found for its chain (a hold on a trunk); nothing to aim at when it found none",
      input: "An input's point (its Group's or Clip's, or one its player asks), moved by the target in the world's axes",
      aim: "Along the line from the socket's bone toward an input's point: right, up and ahead of that line",
      asked: 'Ahead of the socket\'s bone along the way the body is asked to go, before it has turned there, so the eyes lead a turn; asked nowhere, the way the view looks, level' } }),
  target: Vec3.default(at).meta({ description: 'Where it aims (m)' }),
  socket: BoneRef(socket, 'The bone a socket is held by'),
  input: z.string().default('').meta({ description: 'The point input it aims by (spaces input and aim)' }),
  to: Vec3.optional().meta({ description: 'Where it aims when the input `by` is 1, as the target is measured' }),
  by: z.string().default('').meta({ description: 'A number input, 0 to 1, that moves the target toward `to`' }),
});

// a target as a function of a frame writing its world position into `out` (null when the frame gives it none); null when
// its socket's bone is missing
export function targetOf({ space, target, socket, chain, input, to, by }, skeleton) {
  const right = CANONICAL_RIGHT;
  if (to && by) {
    const offset = new Float64Array(3), from = targetOf({ space, socket, input, target: offset }, skeleton);
    return from && ((f, out) => { const u = f.inputs?.[by] ?? 0; for (let k = 0; k < 3; k++) offset[k] = target[k] + (to[k] - target[k]) * u; return from(f, out); });
  }
  if (space === 'input') return (f, out) => { const at = f.inputs?.[input]; if (!at) return null; for (let k = 0; k < 3; k++) out[k] = at[k] + target[k]; return out; };
  if (space === 'aim') {
    const frame = aimFrame(skeleton, socket, input); if (!frame) return null;
    return (f, out) => {
      const line = frame(f); if (!line) return null;
      fromAim(out, target, line);
      for (let k = 0; k < 3; k++) out[k] += line.from[k];
      return out;
    };
  }
  if (space === 'asked') {
    const bone = boneOf(skeleton, socket); if (bone < 0) return null;
    return (f, out) => { if (!f.going) return null; const at = f.pose.update(f.x, f.body).joint[bone]; for (let k = 0; k < 3; k++) out[k] = at[k] + f.going[k] * target[2]; return out; };
  }
  if (space === 'world') return (f, out) => copy3(out, target);
  if (space === 'clip') return (f, out) => (f.clip ? f.clip.toWorld(out, target) : copy3(out, target));
  if (space === 'found') return (f, out) => { const at = f.found?.targets?.[chain]; return at ? copy3(out, at) : null; };
  if (space === 'socket') {
    const bone = boneOf(skeleton, socket); if (bone < 0) return null;
    // (measured again each frame, as a target moved by an input moves)
    const toBone = qconj(new Float64Array(4), meanPose(skeleton).turned[bone]), v = new Float64Array(3), local = new Float64Array(3);
    return (f, out) => { rotate(local, toBone, fromCharacter(v, target, 0, right)); rotate(out, f.pose.turned[bone], local); for (let k = 0; k < 3; k++) out[k] += f.pose.joint[bone][k]; return out; };
  }
  return (f, out) => {
    fromCharacter(out, target, f.body.heading, right);
    out[0] += f.body.position[0]; out[1] += f.body.base; out[2] += f.body.position[2];
    return out;
  };
}
// the line from a socket's bone toward an input's point, for a frame: where it starts, its heading and its pitch
function aimFrame(skeleton, socket, input) {
  const bone = boneOf(skeleton, socket), line = { from: null, heading: 0, pitch: 0 }; if (bone < 0) return null;
  return (f) => {
    const at = f.inputs?.[input]; if (!at) return null;
    const from = f.pose.update(f.x, f.body).joint[bone], dx = at[0] - from[0], dz = at[2] - from[2];
    return Object.assign(line, { from, heading: Math.atan2(dx, dz), pitch: Math.atan2(at[1] - from[1], Math.hypot(dx, dz)) });
  };
}
// (a vector right, up and ahead of an aim's line, in the world's axes)
const V = new Float64Array(3);
function fromAim(out, [r, u, a], { heading, pitch }) {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  V[0] = r; V[1] = u * c + a * s; V[2] = a * c - u * s;
  return fromCharacter(out, V, heading, CANONICAL_RIGHT);
}
// a direction as a target's space measures it, in the world's axes, for a frame: along an aim's line in space aim, else
// in the character's frame
export function directionOf({ space, socket, input }, skeleton, v) {
  const frame = space === 'aim' && aimFrame(skeleton, socket, input);
  return (f, out) => { const line = frame && frame(f); return line ? fromAim(out, v, line) : fromCharacter(out, v, f.body.heading, CANONICAL_RIGHT); };
}
// a frame's held points (the planted feet, a reach) moved to where this layer left their bones, so a later solve keeps them there
export function carryHeld(f) {
  for (const h of f.held) if (h.bone !== undefined) h.target = Array.from(f.pose.joint[h.bone]);
}
export const skip = () => {};
// how a limb layer's weight applies, as a setting
export const Mix = z.enum(['target', 'pose']).default('target').meta({ description: "What the layer's weight mixes", descriptions: {
  target: 'The target, drawn from where the joint is toward where it aims; the limb solved onto that in full',
  pose: "The limb's turns: solved onto the target in full, then mixed with the motion's by the weight (as Unreal's IK alpha), so it never swings over as the layer blends in or out" } });
const Q = new Float64Array(4), T = new Float64Array(4);
// the weight a layer's target is drawn by, as it mixes
export const drawn = (f, mix) => (mix === 'pose' ? 1 : f.weight);
// some bones' turns, after `solve` set them, mixed back toward the motion's by the layer's weight (mix pose); the pose
export function mixed(f, mix, bones, solve) {
  if (mix !== 'pose' || f.weight >= 1) { solve(); return f.pose; }
  const was = bones.map((b) => { const r = rotationOf(b); return qexp(new Float64Array(4), f.x[r], f.x[r + 1], f.x[r + 2]); });
  solve();
  // (each turn mixed along the shortest way from the motion's to the solved, so a turn past half a circle never wraps)
  bones.forEach((b, i) => {
    const r = rotationOf(b), d = qlog(T, 0, qmul(Q, qconj(Q, was[i]), qexp(T, f.x[r], f.x[r + 1], f.x[r + 2])));
    qlog(f.x, r, qmul(Q, was[i], qexp(T, d[0] * f.weight, d[1] * f.weight, d[2] * f.weight)));
  });
  return f.pose.update(f.x, f.body);
}
