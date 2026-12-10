// Tremor: bones trembling a little, as muscles do under effort
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf, CHAIN_NAMES } from '../bones.js';
import { rotationOf } from '../body.js';
import { fromEuler, qexp, qlog, qmul } from '../kinematics.js';
import { skip } from './target.js';

// (the partials of each bone's noise, as shares of its pace: uneven, so it never reads as a beat)
const PARTIALS = [1, 1.37, 2.13];
// smooth noise from -1 to 1 at `hz`, its own for each bone and axis (`k`)
const noise = (t, hz, k) => PARTIALS.reduce((sum, p, i) => sum + Math.sin(2 * Math.PI * hz * p * t + 1.9 * k + 2.7 * i), 0) / PARTIALS.length;

defineLayer({
  kind: 'tremor', category: 'secondary', stage: 'pose',
  describe: 'Bones trembling a little, as muscles do under effort: a bow held drawn, a weight held up, a ledge hung from. Each bone of its chains turns by smooth noise of its own, in its own frame, as much as the layer is weighted, so its input can set how hard the Character strains',
  settings: z.object({
    chains: z.array(z.enum(CHAIN_NAMES)).default(['left_arm', 'right_arm']).meta({ description: 'The chains whose bones tremble' }),
    degrees: z.number().min(0).max(10).default(1).meta({ description: 'The most a bone turns at full weight, degrees' }),
    hz: z.number().positive().max(30).default(9).meta({ description: 'How fast it trembles, times a second' }),
  }),
  make: (s, { skeleton }) => {
    const bones = s.chains.flatMap((c) => chainOf(skeleton, c));
    if (!bones.length) return skip;
    const turn = new Float64Array(4), own = new Float64Array(4), angles = [0, 0, 0];
    return (f) => {
      const m = f.state;
      m.t = (m.t ?? 0) + f.dt;
      if (!f.weight) return;
      bones.forEach((b, i) => {
        for (let a = 0; a < 3; a++) angles[a] = s.degrees * f.weight * noise(m.t, s.hz, 3 * i + a);
        const r = rotationOf(b);
        qmul(own, qexp(own, f.x[r], f.x[r + 1], f.x[r + 2]), fromEuler(turn, angles));
        qlog(f.x, r, own);
      });
    };
  },
});
