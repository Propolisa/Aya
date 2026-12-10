// Grip: the hands a move up grips its top with set on it, as contact IK sets a hand on the surface its motion holds: the
// wrist on the top at least `lip` past the face, as high over it as keeps the hand (reaching on along the forearm) out of
// it, as far as the warp's grip has it (f.grip: each arm's weight, the top's height and its face) and as the hand nears
// its place over the top, never while under it; any hand come down past the face into the top is set on it. How far it
// grips eases in and out over a least time, so the shoulder and elbow never swing faster than a person's
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf } from '../bones.js';
import { twoBoneIk } from '../kinematics.js';
import { springTo } from '../spring.js';
import { skip } from './target.js';

// (in the warp's order of the wrists: left, then right; HAND: m the hand reaches past the wrist, as the intersect check
// sizes it; OVER: s a hand risen over the top takes to come half way over it; SOFT: the share of the arm's reach eased near
// full stretch, so a straight arm drawn in never swings its elbow)
const ARMS = ['left_arm', 'right_arm'], HAND = 0.12, OVER = 0.04, SOFT = 0.05;
const unit = (t) => Math.max(0, Math.min(1, t)), smooth = (t) => unit(t) * unit(t) * (3 - 2 * unit(t));

defineLayer({
  kind: 'grip', category: 'contact', stage: 'pose',
  describe: "Grip: a hand the move's recording grips its top with is set on the World's top at its lip, its fingers kept out of it, eased in as the hand nears its place over the top and out as it lets go (the warp's hands: top)",
  settings: z.object({
    palm: z.number().positive().max(0.1).default(0.04).meta({ description: 'How high the wrist lies over the top with the forearm level, m' }),
    lip: z.number().min(0).max(0.3).default(0.06).meta({ description: 'How far past the face the wrist lies at least, m' }),
    near: z.number().positive().max(0.5).default(0.2).meta({ description: "How near its place on the lip the motion's hand comes before it grips fully, m: from twice as far it is drawn in" }),
    ease: z.number().positive().max(1).default(0.25).meta({ description: "Seconds the grip takes at least to come fully in or out, eased, so the elbow bends no faster than a person's" }),
  }),
  make: (s, { skeleton }) => {
    const arms = ARMS.map((c) => chainOf(skeleton, c));
    if (arms.some((a) => a.length < 3)) return skip;
    // (how high the wrist lies over a top to keep the hand, reaching on along the forearm, out of it)
    const keepOf = (pose, b, c) => { const fore = [0, 1, 2].map((k) => pose.joint[c][k] - pose.joint[b][k]); return s.palm + HAND * Math.max(0, -fore[1] / (Math.hypot(...fore) || 1)); };
    return (f) => {
      // (a grip let go eases out on the lip it held)
      const grip = f.grip ?? f.state.gripped ?? null, pose = f.pose.update(f.x, f.body), state = (f.state.arms ??= arms.map(() => ({ in: 0, over: [0, 0], keep: s.palm, shown: -Infinity })));
      if (f.grip?.top != null) f.state.gripped = f.grip;
      arms.forEach(([a, b, c], i) => {
        const arm = state[i], at = Array.from(pose.joint[c]), [fx, fz, ux, uz] = grip?.face ?? [0, 0, 0, 0];
        // (as far in as the warp has it, as the hand nears the lip (fully within `near` of it, none from twice as far) and
        // as it comes up to the top: none while under it, so a hand is never drawn through the face; eased in and out over
        // `ease` s at most)
        const past = (at[0] - fx) * ux + (at[2] - fz) * uz, short = grip ? Math.max(0, s.lip - past) : 0;
        const w = f.grip?.top == null ? 0 : (grip.weights[i] ?? 0) * f.weight * smooth(2 - Math.hypot(short, grip.top + s.palm - at[1]) / s.near) * smooth((at[1] - grip.top) / s.palm);
        arm.in += Math.max(-f.dt / s.ease, Math.min(f.dt / s.ease, w - arm.in));
        // (a hand come down onto the top, its wrist past the face or at it within HAND under the top, is set on it at once,
        // however its recording held it; one lower at the face is reaching up the wall, not onto the top)
        const keep = Math.max(arm.keep, keepOf(pose, b, c)), under = f.grip?.top == null ? 0 : grip.top + keep - at[1], sunk = f.weight * smooth(0.5 + past / s.lip) * smooth(under / s.palm) * (past > 0 ? 1 : smooth(1 - (under - keep) / HAND)), weight = Math.max(smooth(arm.in), sunk);
        if (weight < 1e-3) { Object.assign(arm, { over: [0, 0], shown: at[1] }); return; }
        // (the wrist drawn toward the top's surface point under it, raised off it by the hand's thickness along its normal,
        // and over the lip only once the hand shown is that high)
        springTo(arm.over, unit((arm.shown - grip.top) / keep), OVER, f.dt);
        const over = short * unit(arm.over[0]), goal = [at[0] + ux * over * weight, at[1] + (grip.top + keep - at[1]) * weight, at[2] + uz * over * weight];
        twoBoneIk(pose, f.x, a, b, c, goal, [0, 1, 2].map((k) => pose.joint[b][k] - (pose.joint[a][k] + at[k]) / 2), SOFT);
        arm.keep = keepOf(pose, b, c);
        arm.shown = pose.joint[c][1];
        // (the hand bears the body as far as it grips; limbs-clear still keeps it out of the lip, so it never lets go at once)
        f.held.push({ bone: c, target: Array.from(pose.joint[c]), weight, hold: 0 });
      });
    };
  },
});
