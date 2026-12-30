// Balance: how the body keeps its centre of mass over its support. The motion as synthesized is balanced as recorded;
// what the pose layers change (a reach) can move the centre of mass off. The first method restores where the centre of
// mass stood over the planted feet, by the body's prior-weighted solve (src/motion/synth.js Body.solve) under the
// full covariance at the latent point: the covariance chooses which joints give, as people's do together.
import { z } from 'zod';
import { defineMethod } from '../stages.js';

defineMethod('balance', {
  name: 'centre', describe: 'The centre of mass kept over the planted feet as the motion had it, by the covariance at the latent point',
  settings: z.object({
    margin: z.number().nonnegative().default(0.01).meta({ description: 'm the centre of mass may drift before it is corrected' }),
    corrects: z.enum(['all', 'beyond']).default('all').meta({ description: 'How much of a drift past the margin is corrected', descriptions: {
      all: 'All of it, back to where the motion had the centre of mass',
      beyond: 'Only what lies past the margin, so the correction grows from nothing as the drift crosses it and never snaps on' } }),
    steps: z.number().int().min(1).max(8).default(2),
  }),
  make: ({ margin, corrects, steps }) => ({
    // wanted: where the centre of mass belongs (none: nothing to keep); held: what stays where it stands (planted feet, a hand that reached)
    keep({ body, x, wanted, held, prior }) {
      if (!wanted) return;
      body.prior = prior;
      let holds = null;
      for (let i = 0; i < steps; i++) {
        const com = body.centre(x), miss = Math.hypot(wanted[0] - com[0], wanted[2] - com[2]);
        if (miss <= margin) return;
        const share = corrects === 'beyond' ? 1 - margin / miss : 1, target = wanted.map((v, k) => (k === 1 ? v : com[k] + (v - com[k]) * share));
        // (what is held stays where it stands, as firmly as its layer is on: pulled on to a target out of its reach, it would throw the body for a centre hardly off)
        if (!holds) { const { at } = body.fk(x, body.position); holds = held.map((h) => ({ ...h, target: Array.from(at[h.bone]), weight: h.weight * (h.share ?? 1) })); }
        const dx = body.solve(x, [{ com: true, target, weight: 1 }, ...holds], 1);
        prior.channels.forEach((c, k) => (x[c] += dx[k]));
      }
    },
  }),
});
defineMethod('balance', { name: 'none', describe: 'No correction: the pose as the layers leave it', make: () => ({ keep() {} }) });
