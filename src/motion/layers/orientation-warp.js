// Orientation warping, as Unreal's Animation Warping: legs turned toward the way the body goes, the spine turned back
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf } from '../bones.js';
import { ROOT } from '../body.js';
import { springTo } from '../spring.js';
import { axisAngle } from '../kinematics.js';
import { carryHeld } from './target.js';

const DEG = Math.PI / 180, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// a world velocity's direction in the heading frame: 0 ahead, a quarter turn toward the gait's side
const directionOf = (vx, vz, heading) => Math.atan2(vx * Math.cos(heading) - vz * Math.sin(heading), vx * Math.sin(heading) + vz * Math.cos(heading));

defineLayer({
  kind: 'orientation-warp', category: 'warp', stage: 'pose',
  describe: "Orientation warping, as Unreal's: when the body goes another way than its gait's own direction (sliding along a wall, or asked to strafe where the model has no strafe), the hips and legs turn toward the way it goes and the spine turns back, so the upper body keeps facing ahead; the angle eases on a critically damped spring",
  settings: z.object({
    source: z.enum(['travel', 'asked']).default('travel').meta({ description: 'The way the body goes',
      descriptions: { travel: 'Where the body travels this frame', asked: 'Where the character is asked to go' } }),
    most: z.number().min(0).max(120).default(60).meta({ description: 'The most the legs turn, degrees' }),
    spine: z.number().min(0).max(1).default(1).meta({ description: 'The share of the turn the spine takes back' }),
    least: z.number().min(0).max(3).default(0.5).meta({ description: 'The speed under which it fades out, m/s' }),
    halflife: z.number().positive().max(1).default(0.15).meta({ description: 'Seconds the angle takes to settle half way' }),
  }),
  make: (s, { skeleton }) => {
    const spine = Int32Array.from(chainOf(skeleton, 'spine')), q = new Float64Array(4);
    return (f) => {
      if (!f.weight) return;
      const [vx, vz] = s.source === 'asked' ? f.asked : f.travel, speed = Math.hypot(vx, vz), angle = (f.state.angle ??= [0, 0]);
      const off = speed > 1e-3 ? wrap(directionOf(vx, vz, f.body.heading) - Math.atan2(f.x[ROOT.side], f.x[ROOT.forward])) : 0;
      springTo(angle, clamp(off, -s.most * DEG, s.most * DEG) * clamp(speed / Math.max(s.least, 1e-3), 0, 1), s.halflife, f.dt);
      const turn = angle[0] * f.weight; if (Math.abs(turn) < 1e-6) return;
      const pose = f.pose.update(f.x, f.body);
      pose.turn(f.x, 0, axisAngle(q, 0, 1, 0, turn));
      for (const b of spine) pose.turn(f.x, b, axisAngle(q, 0, 1, 0, -turn * s.spine / spine.length));
      carryHeld(f);
    };
  },
});
