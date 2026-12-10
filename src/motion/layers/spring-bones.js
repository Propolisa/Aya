// Spring bones: secondary motion that lags and settles
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf, CHAIN_NAMES } from '../bones.js';
import { springTo } from '../spring.js';
import { fromTo, inBone, meanPose, rotate, scaled, sub } from '../kinematics.js';
import { skip } from './target.js';

// each bone's tip in its own frame: its children's middle, or a bone's length past a bone with none
function tipsOf(skeleton, bones) {
  const mean = meanPose(skeleton);
  return Array.from(bones, (b) => {
    const kids = skeleton.parents.flatMap((p, c) => (p === b ? [c] : [])), tip = new Float64Array(3), parent = skeleton.parents[b];
    if (kids.length) kids.forEach((c) => { for (let k = 0; k < 3; k++) tip[k] += (mean.joint[c][k] - mean.joint[b][k]) / kids.length; });
    else if (parent >= 0) sub(tip, mean.joint[b], mean.joint[parent]);
    return inBone(skeleton, b, tip);
  });
}

// the springs' offsets off where the motion puts their tips, turned as the character turns and kicked by `inertia` of its
// hips' change in velocity, so they swing with a start, a stop, a turn or a landing, never with the motion itself
function kick(m, hips, heading, inertia, dt) {
  const turn = heading - m.heading, c = Math.cos(turn), s = Math.sin(turn), velocity = m.velocity;
  for (let k = 0; k < 3; k++) { const v = (hips[k] - m.hips[k]) / dt; m.kick[k] = inertia * (v - velocity[k]); velocity[k] = v; }
  for (let i = 0; i < m.offsets.length; i += 3) {
    const x = m.offsets[i], y = m.offsets[i + 1], z = m.offsets[i + 2], dx = x[0], dz = z[0];
    x[0] = c * dx + s * dz; z[0] = -s * dx + c * dz;
    x[1] -= m.kick[0]; y[1] -= m.kick[1]; z[1] -= m.kick[2];
  }
}

defineLayer({
  kind: 'spring-bones', category: 'secondary', stage: 'pose',
  describe: "Secondary motion, as jiggle bones: each bone's tip goes where the motion puts it, swung off it only by a share of the hips' acceleration and brought back on a critically damped spring solved exactly for each frame's time step (Holden's), so it settles without overshoot and stays stable at any frame rate; the bone turns toward its swung tip, within a limit. A start, a stop, a turn or a landing swings it; the motion itself, a steady walk or a stoop, never does",
  settings: z.object({
    chains: z.array(z.enum(CHAIN_NAMES)).default(['head']).meta({ description: 'The chains whose bones spring, root to end' }),
    halflife: z.number().positive().max(2).default(0.06).meta({ description: 'Seconds a tip takes to catch up half way' }),
    limit: z.number().min(0).max(90).default(20).meta({ description: 'The most a bone turns off the motion, degrees' }),
    inertia: z.number().min(0).max(2).default(0.5).meta({ description: "How much of the hips' acceleration the bones feel: 0 none, 1 as if hung from them" }),
  }),
  make: (s, { skeleton }) => {
    const bones = Int32Array.from(s.chains.flatMap((c) => chainOf(skeleton, c)));
    if (!bones.length) return skip;
    const tips = tipsOf(skeleton, bones), swung = new Float64Array(3 * bones.length), from = new Float64Array(3), to = new Float64Array(3), q = new Float64Array(4), limit = s.limit * Math.PI / 180;
    return (f) => {
      const pose = f.pose.update(f.x, f.body), hips = pose.joint[0], m = f.state;
      if (m.offsets) kick(m, hips, f.body.heading, s.inertia, f.dt);
      else Object.assign(m, { offsets: Array.from({ length: 3 * bones.length }, () => [0, 0]), hips: Array.from(hips), velocity: [0, 0, 0], kick: [0, 0, 0] });
      // (every tip swung off where the motion puts it, then each bone turned toward its own from where its parent's turn left
      // it, so a chain swings as far as its last tip does and never the sum of its bones' limits)
      for (let i = 0; i < bones.length; i++) {
        const b = bones[i], tip = swung.subarray(3 * i, 3 * i + 3);
        rotate(tip, pose.turned[b], tips[i]);
        for (let k = 0; k < 3; k++) { springTo(m.offsets[3 * i + k], 0, s.halflife, f.dt); tip[k] += pose.joint[b][k] + m.offsets[3 * i + k][0]; }
      }
      if (f.weight) for (let i = 0; i < bones.length; i++) {
        const b = bones[i], joint = pose.joint[b];
        rotate(from, pose.turned[b], tips[i]);
        pose.turn(f.x, b, scaled(q, fromTo(q, from, sub(to, swung.subarray(3 * i, 3 * i + 3), joint)), f.weight, limit));
      }
      for (let k = 0; k < 3; k++) m.hips[k] = hips[k];
      m.heading = f.body.heading;
    };
  },
});
