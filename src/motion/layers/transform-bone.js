// Transform bone: a bone turned by a set rotation
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { boneOf } from '../bones.js';
import { rotationOf } from '../body.js';
import { fromEuler, meanPose, qconj, qexp, qlog, qmul, qset, scaled } from '../kinematics.js';
import { BoneRef, Vec3, skip } from './target.js';

defineLayer({
  kind: 'transform-bone', category: 'constraint', stage: 'pose',
  describe: "A bone turned by a set rotation, as Unreal's Transform (Modify) Bone: in its own frame, the character's or the world's, added to the motion's turn or in place of it. Bones keep their lengths, so it turns and never moves them",
  settings: z.object({
    bone: BoneRef('head', 'The bone turned'),
    rotation: Vec3.default([0, 0, 0]).meta({ description: 'The turn, Euler XYZ degrees' }),
    space: z.enum(['local', 'character', 'world']).default('local').meta({ description: 'The frame the turn is in',
      descriptions: { local: 'The bone\'s own', character: 'The character\'s: right, up, ahead', world: 'The world\'s axes' } }),
    mode: z.enum(['add', 'replace']).default('add').meta({ description: 'How it meets the motion', descriptions: { add: 'On top of the motion\'s turn', replace: 'In place of it: from the mean pose' } }),
  }),
  make: (s, { skeleton }) => {
    const bone = boneOf(skeleton, s.bone); if (bone < 0) return skip;
    const turn = fromEuler(new Float64Array(4), s.rotation), r = rotationOf(bone), q = new Float64Array(4), yaw = new Float64Array(4), own = new Float64Array(4), wanted = new Float64Array(3);
    const mean = meanPose(skeleton).turned[bone];
    return (f) => {
      if (!f.weight) return;
      if (s.space === 'local') {
        if (s.mode === 'add') { qmul(own, qexp(own, f.x[r], f.x[r + 1], f.x[r + 2]), scaled(q, turn, f.weight)); qlog(f.x, r, own); return; }
        qlog(wanted, 0, turn); for (let k = 0; k < 3; k++) f.x[r + k] += (wanted[k] - f.x[r + k]) * f.weight;
        return;
      }
      const pose = f.pose.update(f.x, f.body), h = f.body.heading;
      // (the turn in the world: about the character's axes, the heading's yaw around it)
      if (s.space === 'character') qmul(q, qmul(q, qset(yaw, Math.cos(h / 2), 0, Math.sin(h / 2), 0), turn), qconj(yaw, yaw));
      else q.set(turn);
      // (in place of the motion's: the turn from the mean pose, then from where the motion has it)
      if (s.mode === 'replace') {
        if (s.space === 'character') qmul(own, qset(yaw, Math.cos(h / 2), 0, Math.sin(h / 2), 0), mean); else own.set(mean);
        qmul(q, qmul(q, q, own), qconj(own, pose.turned[bone]));
      }
      pose.turn(f.x, bone, scaled(q, q, f.weight));
    };
  },
});
