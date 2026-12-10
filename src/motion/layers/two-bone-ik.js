// Two-bone IK: a limb's end to a target in closed form
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf, CHAIN_NAMES } from '../bones.js';
import { twoBoneIk, lerp3, qconj, qmul } from '../kinematics.js';
import { targetOf, targetSettings, directionOf, skip, Vec3, Mix, drawn, mixed } from './target.js';
import { seeAim } from './sees.js';

// (spaces measured from the body itself: a hand placed there is a pose, which a model of other proportions keeps on its
// own body, not a contact it lands in the world)
const BODY_SPACES = ['socket', 'aim'];
// the way a straight limb bends with no pole set, in the character's frame: a knee ahead, an elbow down and back
export const naturalBend = (chain) => (chain.endsWith('_leg') ? [0, 0, 1] : [0, -1, -1]);
// the way a limb bends: its middle joint's offset from the line through its ends, or `natural` when it is straight (off
// it less than a fiftieth of its length)
export function bendOf(out, A, B, C, natural) {
  const u = [0, 1, 2].map((k) => C[k] - A[k]), n = Math.hypot(...u) || 1, along = [0, 1, 2].reduce((t, k) => t + (B[k] - A[k]) * u[k], 0) / n;
  for (let k = 0; k < 3; k++) out[k] = B[k] - A[k] - (along * u[k]) / n;
  return Math.hypot(...out) > 0.02 * n ? out : natural;
}

defineLayer({
  kind: 'two-bone-ik', category: 'constraint', stage: 'pose', solves: true,
  describe: "A limb's end to a target in closed form, as Unreal's Two Bone IK: the law of cosines bends the middle joint toward a pole, then two shortest turns put the end on the target; an unreachable target is reached toward at full stretch",
  settings: z.object({
    chain: z.enum(CHAIN_NAMES).default('right_arm').meta({ description: 'The limb: its last three bones are the root, middle and end joints' }),
    ...targetSettings([0.25, 1.2, 0.45]),
    pole: Vec3.default([0, -1, -1]).meta({ description: "Where the middle joint bends toward, in the character's frame (right, up, ahead), or along the aim's line in space aim: down and back for an elbow, ahead for a knee; all zero keeps the bend the motion has, or bends a straight limb the natural way (a knee ahead, an elbow down and back)" }),
    soft: z.number().min(0).max(0.2).default(0).meta({ description: 'The share of the reach eased near full stretch, so the limb never snaps straight; 0 reaches exactly' }),
    keep: z.boolean().default(false).meta({ description: "Keep the end bone's turn in the world as the motion has it (a hand stays level)" }),
    mix: Mix,
  }),
  make: (s, { skeleton }) => {
    const [a, b, c] = chainOf(skeleton, s.chain).slice(-3), aim = targetOf(s, skeleton), onBody = BODY_SPACES.includes(s.space);
    if (c === undefined || !aim) return skip;
    const goal = new Float64Array(3), pole = new Float64Array(3), poleOf = directionOf(s, skeleton, s.pole), naturalOf = directionOf(s, skeleton, naturalBend(s.chain)), natural = new Float64Array(3), was = new Float64Array(4), q = new Float64Array(4);
    return (f) => {
      if (!f.weight) return;
      const at = aim(f, goal); if (!at) return;
      const pose = f.pose.update(f.x, f.body);
      lerp3(goal, pose.joint[c], at, drawn(f, s.mix));
      const posed = mixed(f, s.mix, s.keep ? [a, b, c] : [a, b], () => {
        if (s.keep) was.set(pose.turned[c]);
        twoBoneIk(pose, f.x, a, b, c, goal, s.pole.some(Boolean) ? poleOf(f, pole) : bendOf(pole, pose.joint[a], pose.joint[b], pose.joint[c], naturalOf(f, natural)), s.soft);
        if (s.keep) pose.turn(f.x, c, qmul(q, was, qconj(q, pose.turned[c])));
      });
      f.held.push({ bone: c, target: Array.from(posed.joint[c]), weight: 1, reach: 2, body: onBody, share: f.weight }); f.marks.push({ at: Array.from(goal), kind: 'target' }); seeAim(f, posed.joint[c], at);
    };
  },
});
