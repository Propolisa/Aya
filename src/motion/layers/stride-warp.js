// Stride warping, as Unreal's Animation Warping: strides scaled with speed, the cadence kept
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { ROOT } from '../body.js';
import { springTo } from '../spring.js';
import { legsOf, legSettings, placeLegs } from './legs.js';
import { skip } from './target.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

defineLayer({
  kind: 'stride-warp', category: 'warp', stage: 'pose',
  describe: "Stride warping, as Unreal's: each foot's reach ahead of or behind the hips along the way the body travels is scaled, so strides grow or shrink with speed without changing the cadence; the legs solve in closed form and the hips lower as far as a stretched leg needs",
  settings: z.object({
    scale: z.number().min(0.25).max(3).default(1).meta({ description: 'The stride scale, before matching the speed' }),
    match: z.boolean().default(true).meta({ description: "Also scale by the body's speed over the speed the gait's channels carry it at, so feet keep their place when the root is held back or pushed" }),
    shortest: z.number().min(0.25).max(1).default(0.6).meta({ description: 'The least stride scale' }),
    longest: z.number().min(1).max(3).default(1.5).meta({ description: 'The most stride scale' }),
    ...legSettings,
  }),
  make: (s, { skeleton }) => {
    const legs = legsOf(skeleton); if (legs.length < 2) return skip;
    const goals = legs.map(() => new Float64Array(3)), down = new Float64Array(legs.length);
    return (f) => {
      if (!f.weight) return;
      const pose = f.pose.update(f.x, f.body), [vx, vz] = f.travel, speed = Math.hypot(vx, vz), gait = Math.hypot(f.x[ROOT.forward], f.x[ROOT.side]);
      const ratio = s.match && gait > 0.3 ? speed / gait : 1, scale = (f.state.scale ??= [1, 0]);
      springTo(scale, clamp(s.scale * ratio, s.shortest, s.longest), s.halflife, f.dt);
      const ux = speed > 0.1 ? vx / speed : Math.sin(f.body.heading), uz = speed > 0.1 ? vz / speed : Math.cos(f.body.heading), hips = pose.joint[0], stretch = (scale[0] - 1) * f.weight;
      legs.forEach((leg, i) => {
        const ankle = pose.joint[leg.ankle], ahead = (ankle[0] - hips[0]) * ux + (ankle[2] - hips[2]) * uz;
        goals[i].set(ankle); goals[i][0] += ux * ahead * stretch; goals[i][2] += uz * ahead * stretch;
      });
      placeLegs(f, legs, goals, down, null, s, f.state);
    };
  },
});
