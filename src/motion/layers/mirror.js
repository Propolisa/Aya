// Mirror: the body flipped left to right, as Unreal's Mirror node and Blender's Paste Pose Flipped
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { ROOT, rotationOf } from '../body.js';
import { partnerOf } from '../handedness.js';
import { qconj, qexp, qlog, qmul } from '../kinematics.js';

defineLayer({
  kind: 'mirror', category: 'animation', stage: 'pose',
  describe: "The body mirrored left to right: each bone takes its partner's turn reflected in the side to side axis, blended by the weight. A pose operation, not a change of handedness",
  settings: z.object({
    travel: z.boolean().default(false).meta({ description: 'Mirror its travel too, sideways steps and turns, as a mirrored Clip plays; off, the body goes where it is steered' }),
  }),
  make: (s, { skeleton }) => {
    const { names, meanQ } = skeleton, partner = names.map((n) => names.indexOf(partnerOf(n))), turns = names.map(() => new Float64Array(3)), q = new Float64Array(4), r = new Float64Array(4);
    return (f) => {
      if (!f.weight) return;
      // (each bone's turn in its parent, meanQ times its channels', reflected: w and x kept, y and z negated)
      partner.forEach((p, b) => {
        if (p < 0) return;
        const at = rotationOf(p); qmul(q, meanQ[p], qexp(q, f.x[at], f.x[at + 1], f.x[at + 2])); q[2] = -q[2]; q[3] = -q[3];
        qlog(turns[b], 0, qmul(q, qconj(r, meanQ[b]), q));
      });
      partner.forEach((p, b) => { if (p >= 0) for (let k = 0; k < 3; k++) f.x[rotationOf(b) + k] += (turns[b][k] - f.x[rotationOf(b) + k]) * f.weight; });
      if (s.travel) for (const c of [ROOT.side, ROOT.turn]) f.x[c] -= 2 * f.x[c] * f.weight;
    };
  },
});
