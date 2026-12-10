// Stance width: steps narrowed onto a line or widened to a brace, the stride and cadence kept
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { legsOf, legSettings, placeLegs } from './legs.js';
import { skip } from './target.js';

defineLayer({
  kind: 'stance-width', category: 'contact', stage: 'pose',
  describe: "Stance width: each foot's offset to the side of the line the hips travel along is scaled, so steps narrow onto a line (a balance walk, one foot before the other) or widen to a brace; the legs solve in closed form",
  settings: z.object({
    scale: z.number().min(0).max(2).default(0.3).meta({ description: "The share of each foot's offset to the side it keeps: 0 sets the feet on the line, 1 leaves them" }),
    ...legSettings,
  }),
  make: (s, { skeleton }) => {
    const legs = legsOf(skeleton); if (legs.length < 2) return skip;
    const goals = legs.map(() => new Float64Array(3)), down = new Float64Array(legs.length);
    return (f) => {
      if (!f.weight) return;
      const pose = f.pose.update(f.x, f.body), [vx, vz] = f.travel, speed = Math.hypot(vx, vz), hips = pose.joint[0], narrow = (1 - s.scale) * f.weight;
      const nx = speed > 0.1 ? vz / speed : Math.cos(f.body.heading), nz = speed > 0.1 ? -vx / speed : -Math.sin(f.body.heading);
      legs.forEach((leg, i) => {
        const ankle = pose.joint[leg.ankle], aside = (ankle[0] - hips[0]) * nx + (ankle[2] - hips[2]) * nz;
        goals[i].set(ankle); goals[i][0] -= nx * aside * narrow; goals[i][2] -= nz * aside * narrow;
      });
      placeLegs(f, legs, goals, down, null, s, f.state);
    };
  },
});
