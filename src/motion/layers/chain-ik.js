// Chain IK by FABRIK, for spines, tails and arms
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf, CHAIN_NAMES } from '../bones.js';
import { fabrik, lerp3 } from '../kinematics.js';
import { targetOf, targetSettings, skip } from './target.js';
import { seeAim } from './sees.js';

defineLayer({
  kind: 'chain-ik', category: 'constraint', stage: 'pose', solves: true,
  describe: "A chain's end to a target by FABRIK (Aristidou and Lasenby), for spines, tails and arms: its joints move back and forth along their bones until the end meets the target, the chain's root kept, then each bone turns onto its new direction",
  settings: z.object({
    chain: z.enum(CHAIN_NAMES).default('right_arm').meta({ description: 'The chain whose end reaches' }),
    above: z.number().int().min(0).max(6).default(1).meta({ description: 'Bones above the chain that give way too (an arm\'s collar, the chest)' }),
    ...targetSettings([0.3, 1.5, 0.5]),
    iterations: z.number().int().min(1).max(32).default(10).meta({ description: 'Passes back and forth a frame at most' }),
    tolerance: z.number().min(0).max(0.05).default(0.001).meta({ description: 'How near the end is near enough, m' }),
  }),
  make: (s, { skeleton }) => {
    const own = chainOf(skeleton, s.chain), aim = targetOf(s, skeleton), chain = [...own];
    for (let i = 0; i < s.above && skeleton.parents[chain[0]] >= 0; i++) chain.unshift(skeleton.parents[chain[0]]);
    if (own.length < 1 || chain.length < 2 || !aim) return skip;
    const end = chain.at(-1), goal = new Float64Array(3), points = new Float64Array(3 * chain.length + 3), lengths = new Float64Array(chain.length), bones = Int32Array.from(chain);
    return (f) => {
      if (!f.weight) return;
      const at = aim(f, goal); if (!at) return;
      const pose = f.pose.update(f.x, f.body);
      lerp3(goal, pose.joint[end], at, f.weight);
      fabrik(pose, f.x, bones, goal, s.iterations, s.tolerance, points, lengths);
      f.held.push({ bone: end, target: Array.from(pose.joint[end]), weight: 1, reach: chain.length }); f.marks.push({ at: Array.from(goal), kind: 'target' }); seeAim(f, pose.joint[end], at);
    };
  },
});
