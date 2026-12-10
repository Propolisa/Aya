// Slope warping, as Unreal's Animation Warping: feet onto the ground's plane under the body
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { springTo } from '../spring.js';
import { legsOf, legSettings, placeLegs, feetOf, groundNormal, rises } from './legs.js';
import { skip } from './target.js';

defineLayer({
  kind: 'slope-warp', category: 'warp', stage: 'pose',
  describe: "Slope warping, as Unreal's: the ground's plane under the body (its height and grade there, not each bump) lifts or lowers each foot by the plane's height at it over its height at the planted foot, the hips lower as far as the downhill foot needs, the legs solve in closed form and the feet tilt to the slope; offsets ease on a critically damped spring",
  settings: z.object({
    span: z.number().min(0.1).max(2).default(0.5).meta({ description: 'How far either side of the body the ground is traced for its slope, m' }),
    ...legSettings,
  }),
  make: (s, { skeleton }) => {
    const legs = legsOf(skeleton); if (legs.length < 2) return skip;
    const goals = legs.map(() => new Float64Array(3)), down = new Float64Array(legs.length), feet = feetOf(legs), normal = new Float64Array(3), floors = new Float64Array(legs.length), rise = new Float64Array(legs.length);
    return (f) => {
      if (!f.weight) return;
      const pose = f.pose.update(f.x, f.body), [px, , pz] = f.body.position, floor = f.ground(px, pz), springs = (f.state.feet ??= legs.map(() => [0, 0]));
      groundNormal(normal, f.ground, px, pz, s.span);
      legs.forEach((leg, i) => { const ankle = pose.joint[leg.ankle]; floors[i] = floor - (normal[0] * (ankle[0] - px) + normal[2] * (ankle[2] - pz)) / normal[1]; });
      rises(rise, f, legs, floors);
      legs.forEach((leg, i) => {
        springTo(springs[i], rise[i], s.halflife, f.dt);
        goals[i].set(pose.joint[leg.ankle]); goals[i][1] += springs[i][0] * f.weight; down[i] = -springs[i][0] * f.weight;
        feet[i].floor = floors[i]; feet[i].normal.set(normal);
      });
      placeLegs(f, legs, goals, down, feet, s, f.state);
    };
  },
});
