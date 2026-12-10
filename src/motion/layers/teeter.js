// Teeter: a balance recovery as the body's momentum carries it toward an edge it barely stops short of (the steer
// method reads it out as `f.teeter`: the way off the edge and how near, 0 to 1): the arms thrown out to the sides, their
// elbows bending as the motion bends them, and the upper body leaned back from the edge, in fast, out slowly
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf } from '../bones.js';
import { CANONICAL_RIGHT } from '../handedness.js';
import { springTo } from '../spring.js';
import { axisAngle, fromCharacter, lerp3, twoBoneIk } from '../kinematics.js';
import { skip, Vec3 } from './target.js';

const DEG = Math.PI / 180;

defineLayer({
  kind: 'teeter', category: 'contact', stage: 'pose',
  describe: "A teeter at an edge: as the steer method reads the body's momentum toward an edge it barely stops short of, the arms are thrown out to the sides and the upper body leans back from the edge, eased in fast and out slowly",
  settings: z.object({
    arms: Vec3.default([0.7, 1.45, 0.15]).meta({ description: "Where the right hand is thrown out to, in the character's frame (right, up from the ground, ahead); the left mirrors it" }),
    lean: z.number().min(0).max(45).default(15).meta({ description: 'How far the upper body leans back from the edge, degrees' }),
    rise: z.number().positive().max(1).default(0.15).meta({ description: 'Seconds it takes to come half way in' }),
    fall: z.number().positive().max(2).default(0.3).meta({ description: 'Seconds it takes to ease half way out' }),
  }),
  make: (s, { skeleton }) => {
    const spine = chainOf(skeleton, 'spine'), arms = ['right_arm', 'left_arm'].map((c) => chainOf(skeleton, c)).filter((a) => a.length === 3), right = CANONICAL_RIGHT;
    if (!spine.length && !arms.length) return skip;
    const goal = new Float64Array(3), at = new Float64Array(3), q = new Float64Array(4);
    return (f) => {
      const m = f.state, amount = (m.amount ??= [0, 0]), want = f.teeter?.amount ?? 0;
      if (f.teeter) m.off = f.teeter.off;
      springTo(amount, want, want > amount[0] ? s.rise : s.fall, f.dt);
      const w = f.weight * Math.max(0, Math.min(1, amount[0]));
      if (w < 1e-3 || !m.off) return;
      const pose = f.pose.update(f.x, f.body), [ox, oz] = m.off;
      // (leaned back from the edge, the spine sharing it)
      axisAngle(q, -oz, 0, ox, s.lean * DEG * w / spine.length);
      for (const b of spine) pose.turn(f.x, b, q);
      arms.forEach(([a, b, c], i) => {
        fromCharacter(at, [s.arms[0] * (i ? -1 : 1), s.arms[1], s.arms[2]], f.body.heading, right);
        at[0] += f.body.position[0]; at[1] += f.body.base; at[2] += f.body.position[2];
        twoBoneIk(pose, f.x, a, b, c, lerp3(goal, pose.joint[c], at, w), null, 0.05);
      });
    };
  },
});
