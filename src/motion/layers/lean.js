// Lean: the body leans into turns and speed changes
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { chainOf, CHAIN_NAMES } from '../bones.js';
import { springTo } from '../spring.js';
import { axisAngle, qmul } from '../kinematics.js';
import { skip } from './target.js';

// (STRIDE: s the pose's own lean is averaged over, about a stride, so the top-up never fights the gait's sway)
// (DRAG: still air's drag on a runner over their mass, 1/m: half its density times 0.45 m2 over 65 kg)
const GRAVITY = 9.81, DRAG = 0.0042, DEG = Math.PI / 180, STRIDE = 0.3;

defineLayer({
  kind: 'lean', category: 'secondary', stage: 'pose',
  describe: "A lean from the body's own motion, as runners lean: into a turn by a share of the angle that balances its pull, atan(speed times turn rate over g), and forward or back by atan(acceleration over g) as it speeds up or slows down; shared along the chains so the feet stay, on a critically damped spring. Over the data, it tops up only what the pose does not already lean",
  settings: z.object({
    chains: z.array(z.enum(CHAIN_NAMES)).default(['spine']).meta({ description: 'The chains that lean, sharing it evenly' }),
    turn: z.number().min(0).max(2).default(0.5).meta({ description: "The share of a turn's balancing angle it leans into the turn: about half is the corpus's own trunk lean" }),
    accel: z.number().min(0).max(2).default(0.6).meta({ description: 'The share of the angle an acceleration balances it leans forward or back' }),
    against: z.number().min(0).max(30).default(0).meta({ description: "The air it runs against, in still airs: it leans ahead by the angle that balances the drag, which grows with the speed's square, its head with it (1: still air's, under a degree; more: as into a wind)" }),
    most: z.number().min(0).max(45).default(15).meta({ description: 'The most it leans either way, degrees' }),
    halflife: z.number().positive().max(1).default(0.15).meta({ description: 'Seconds the lean takes to settle half way' }),
    over: z.enum(['data', 'all']).default('data').meta({ description: 'What its lean into a turn adds to', descriptions: {
      data: "Only what the pose (the data) does not already lean into the turn, averaged over a stride: a top-up where the corpus leans less, nothing where it leans as far",
      all: 'All of it, over whatever the pose leans' } }),
    centre: z.enum(['leaned', 'motion']).default('leaned').meta({ description: 'Where the balance stage keeps the centre of mass', descriptions: {
      leaned: 'Where the lean moves it, as a body leaning into a turn balances its pull, so the feet stay held',
      motion: 'Where the motion had it, so the balance pulls the lean partly back' } }),
    speeds: z.tuple([z.number().min(0), z.number().min(0)]).default([0, 0]).meta({ description: 'The speeds it eases in between, m/s: no lean under the first, all of it past the second (a sprint the data never turns at)' }),
  }),
  make: (s, { skeleton }) => {
    const bones = Int32Array.from(s.chains.flatMap((c) => chainOf(skeleton, c))); if (!bones.length) return skip;
    const base = skeleton.parents[bones[0]] < 0 ? bones[0] : skeleton.parents[bones[0]], tip = bones.at(-1);
    const most = s.most * DEG, [slow, fast] = s.speeds, clamp = (v) => Math.max(-most, Math.min(most, v)), side = new Float64Array(4), bank = new Float64Array(4), q = new Float64Array(4);
    // the pose's own lean into a turn: its chains' line off the vertical across the heading, + toward the turn's left
    const leanOf = (pose, h) => { const a = pose.joint[base], b = pose.joint[tip], left = (b[0] - a[0]) * Math.cos(h) - (b[2] - a[2]) * Math.sin(h); return Math.atan2(left, b[1] - a[1]); };
    return (f) => {
      const m = f.state, [vx, vz] = f.travel, h = f.body.heading, was = (m.travel ??= [vx, vz]), forward = (m.forward ??= [0, 0]), banked = (m.bank ??= [0, 0]), own = (m.own ??= [0, 0]);
      const ahead = ((vx - was[0]) * Math.sin(h) + (vz - was[1]) * Math.cos(h)) / f.dt, pose = f.pose.update(f.x, f.body), speed = Math.hypot(vx, vz);
      const gate = fast > slow ? Math.max(0, Math.min(1, (speed - slow) / (fast - slow))) : +(speed >= slow);
      springTo(forward, clamp(Math.atan(ahead / GRAVITY) * s.accel * gate + Math.atan(DRAG * s.against * speed * Math.max(0, vx * Math.sin(h) + vz * Math.cos(h)) / GRAVITY)), s.halflife, f.dt);
      let into = Math.atan(speed * f.turnRate / GRAVITY) * s.turn;
      if (s.over === 'data') { springTo(own, leanOf(pose, h), STRIDE, f.dt); into = Math.sign(into) * Math.max(0, Math.abs(into) - Math.max(0, own[0] * Math.sign(into))); }
      springTo(banked, clamp(into) * gate, s.halflife, f.dt);
      was[0] = vx; was[1] = vz;
      if (!f.weight) return;
      const share = f.weight / bones.length, kept = s.centre === 'leaned' && f.centre?.at && f.body.centre(f.x);
      // (forward about the side axis, into the turn about the backward axis)
      qmul(q, axisAngle(side, Math.cos(h), 0, -Math.sin(h), forward[0] * share), axisAngle(bank, -Math.sin(h), 0, -Math.cos(h), banked[0] * share));
      for (const b of bones) pose.turn(f.x, b, q);
      if (kept) { const now = f.body.centre(f.x); f.centre.at = [f.centre.at[0] + now[0] - kept[0], f.centre.at[1], f.centre.at[2] + now[2] - kept[2]]; }
    };
  },
});
