// Copy bone: one bone takes another's turn
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { boneOf } from '../bones.js';
import { rotationOf } from '../body.js';
import { qconj, qexp, qlog, qmul } from '../kinematics.js';
import { BoneRef, skip } from './target.js';

defineLayer({
  kind: 'copy-bone', category: 'constraint', stage: 'pose',
  describe: "One bone takes another's turn, as Unreal's Copy Bone and Blender's Copy Rotation: in its own frame (the same local turn) or in the world (pointing as the other does), blended by the weight",
  settings: z.object({
    from: BoneRef('spine', 'The bone copied'),
    to: BoneRef('head', 'The bone that copies it'),
    space: z.enum(['local', 'world']).default('world').meta({ description: 'Which turn is copied', descriptions: { local: 'Its turn from its parent', world: 'Its turn in the world' } }),
  }),
  make: (s, { skeleton }) => {
    const from = boneOf(skeleton, s.from), to = boneOf(skeleton, s.to); if (from < 0 || to < 0 || from === to) return skip;
    const parent = skeleton.parents[to], q = new Float64Array(4), r = new Float64Array(4), wanted = new Float64Array(3), [a, b] = [rotationOf(from), rotationOf(to)];
    return (f) => {
      if (!f.weight) return;
      if (s.space === 'local') qmul(q, skeleton.meanQ[from], qexp(q, f.x[a], f.x[a + 1], f.x[a + 2]));
      else { const pose = f.pose.update(f.x, f.body); qmul(q, qconj(q, parent < 0 ? pose.frame : pose.turned[parent]), pose.turned[from]); }
      qlog(wanted, 0, qmul(q, qconj(r, skeleton.meanQ[to]), q));
      for (let k = 0; k < 3; k++) f.x[b + k] += (wanted[k] - f.x[b + k]) * f.weight;
    };
  },
});
