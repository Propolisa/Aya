// Brace: a hand put out to a wall the body stops against at speed (the steer method reads it out as `f.brace`: a point on
// the wall, its outward normal and how hard the stop, 0 to 1): the hand nearer the wall reaches it a little under the
// shoulder, the palm on its surface and never into it (the wrist kept off by as much of the hand as points at it), the
// upper body leaning toward the wall where the arm alone falls short; eased in and out, and held while it braces
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf } from '../bones.js';
import { springTo } from '../spring.js';
import { axisAngle, distance, lerp3, twoBoneIk } from '../kinematics.js';
import { skip } from './target.js';
import { seeAim } from './sees.js';

// (HAND: m the hand reaches past the wrist, and how thick it is, as the intersect check sizes it; STRETCH: the share of
// the arm's length it reaches to before the body leans)
const HAND = { reach: 0.12, radius: 0.035 }, STRETCH = 0.96, DEG = Math.PI / 180;

defineLayer({
  kind: 'brace', category: 'contact', stage: 'pose',
  describe: 'A hand braced on a wall: as the steer method reads the body stopping against a wall at speed, the hand nearer it reaches the wall a little under the shoulder, its fingers never passing into it, eased in fast and out as the body leaves',
  settings: z.object({
    hand: z.enum(['nearer', 'right', 'left']).default('nearer').meta({ description: 'The hand that braces' }),
    drop: z.number().min(0).max(0.6).default(0.15).meta({ description: 'How far under the shoulder the hand meets the wall, m' }),
    clear: z.number().min(0).max(0.1).default(0.01).meta({ description: 'How far the palm keeps off the wall, m' }),
    lean: z.number().min(0).max(60).default(35).meta({ description: 'The most the upper body leans toward the wall where the arm alone falls short of it, degrees' }),
    rise: z.number().positive().max(1).default(0.1).meta({ description: 'Seconds it takes to come half way in' }),
    fall: z.number().positive().max(2).default(0.25).meta({ description: 'Seconds it takes to ease half way out' }),
  }),
  make: (s, { skeleton }) => {
    const arms = ['right_arm', 'left_arm'].map((c) => chainOf(skeleton, c)), usable = arms.filter((a) => a.length === 3), spine = chainOf(skeleton, 'spine');
    if (!usable.length) return skip;
    const goal = new Float64Array(3), at = new Float64Array(3), pole = new Float64Array(3), q = new Float64Array(4);
    return (f) => {
      const m = f.state, amount = (m.amount ??= [0, 0]), want = f.brace?.amount ?? 0;
      if (f.brace) m.wall = f.brace;
      springTo(amount, want, want > amount[0] ? s.rise : s.fall, f.dt);
      const w = f.weight * Math.max(0, Math.min(1, amount[0]));
      if (w < 1e-3 || !m.wall) { m.arm = m.lean = undefined; return; }
      const pose = f.pose.update(f.x, f.body), { at: wall, normal: [nx, nz] } = m.wall, off = (p) => (p[0] - wall[0]) * nx + (p[2] - wall[2]) * nz;
      // (the hand kept while it braces)
      m.arm ??= s.hand === 'left' ? 1 : s.hand === 'right' || arms[1].length < 3 ? 0 : +(off(pose.joint[arms[1][0]]) < off(pose.joint[arms[0][0]]));
      const [a, b, c] = arms[m.arm];
      if (c === undefined) return;
      // (leaned toward the wall as far as the arm, near full stretch, falls short of the palm's place, the spine sharing it)
      const keep0 = s.clear + HAND.radius + HAND.reach, arm = STRETCH * (distance(pose.joint[a], pose.joint[b]) + distance(pose.joint[b], pose.joint[c]));
      const short = off(pose.joint[a]) - keep0 - Math.sqrt(Math.max(0, arm * arm - s.drop * s.drop)), high = spine.length ? pose.joint[a][1] - pose.joint[spine[0]][1] : 0;
      const lean = (m.lean ??= [0, 0]);
      springTo(lean, high > 0 ? Math.asin(Math.min(Math.sin(s.lean * DEG), Math.max(0, short) / high)) : 0, s.rise, f.dt);
      if (lean[0] > 1e-4) { axisAngle(q, -nz, 0, nx, lean[0] * w / spine.length); for (const bone of spine) pose.turn(f.x, bone, q); }
      // (the elbow bent down and back from the wall, from the way the motion bends it as the brace comes in)
      for (let k = 0; k < 3; k++) pole[k] = (pose.joint[b][k] - (pose.joint[a][k] + pose.joint[c][k]) / 2) * (1 - w) + [nx * 0.5, -1, nz * 0.5][k] * w;
      // (the wrist as far off the wall as the hand points at it, solved again as the forearm's slant becomes known)
      let keep = keep0;
      const from = Float64Array.from(pose.joint[c]);
      for (let pass = 0; pass < 3; pass++) {
        const shoulder = pose.joint[a], out = off(shoulder) - keep;
        at[0] = shoulder[0] - nx * out; at[1] = shoulder[1] - s.drop; at[2] = shoulder[2] - nz * out;
        twoBoneIk(pose, f.x, a, b, c, lerp3(goal, from, at, w), pole);
        const fore = [0, 1, 2].map((k) => pose.joint[c][k] - pose.joint[b][k]), l = Math.hypot(...fore) || 1;
        keep = s.clear + HAND.radius + HAND.reach * Math.max(0, -(fore[0] * nx + fore[2] * nz) / l);
      }
      if (w > 0.5) f.held.push({ bone: c, target: Array.from(pose.joint[c]), weight: 1, reach: 2 });
      // (the hand on the wall bears the body: the balance pulls its centre of mass back only as far as the brace is off)
      if (f.centre?.at) { const now = f.body.centre(f.x); f.centre.at = f.centre.at.map((v, k) => v + (now[k] - v) * w); }
      f.marks.push({ at: Array.from(goal), kind: 'target' }); seeAim(f, pose.joint[c], goal);
    };
  },
});
