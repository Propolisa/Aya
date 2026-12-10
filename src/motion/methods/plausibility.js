// Plausibility: how the poses the solving layers leave (a reach, IK, foot placement, balance, push-out) are kept to what
// the corpus does near the latent point. A pose is measured by its Mahalanobis distance under the covariance at the
// latent point (covariance.js `distance`: RMS deviations over the channels, 1 a typical pose). The first method leaves
// each layer's solve as it is; projected is an option (on the town's stairs it eases the feet but adds knee snaps).
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import { boneOfChannel, twoBone, aim } from '../body.js';
import { boneNamed } from '../bones.js';

defineMethod('plausibility', { name: 'free', describe: "No constraint model: each layer's solve as it leaves the pose", make: () => ({ solving: null }) });

// (ENDS: the limb ends set back exactly where a layer left them: a wrist or ankle by its limb in closed form, a toe by
// its foot; MOVED: rad a channel turns by for its bone to count as the layer's; EXACT: m a kept
// joint may end from where the layer left it)
const ENDS = ['RightWrist', 'LeftWrist', 'RightAnkle', 'LeftAnkle', 'RightToe', 'LeftToe'], MOVED = 1e-6, EXACT = 0.001, SHARES = [1, 0.5, 0.25];
// (LIMB: joints up from a kept joint the solve may turn, so a correction stays in its limb and never swings the arms)
const LIMB = 3;
// (the layer kinds that solve toward targets, layers.js and layers/)
const SOLVING = ['reach', 'push-out', 'balance', 'two-bone-ik', 'chain-ik', 'foot-placement'];

defineMethod('plausibility', {
  name: 'projected',
  describe: "The covariance field as the constraint model, by a soft clamp: a pose a solving layer takes past `limit` (or past where it was before the layer, if further) has the channels the layer turned drawn toward the mean of the Gaussian at the latent point (the distance's natural gradient), by the share its Mahalanobis distance is over; the prior-weighted solve then carries the correction through each limb, keeping the joints held and the layer's limb ends where the layer left them, and each limb end is set back exactly, a wrist or ankle by two-bone IK, a toe by its foot (a projection into the targets' null space). Should one end farther than EXACT from there, half the pull is tried, then a quarter, then the layer's pose stands",
  settings: z.object({
    limit: z.number().min(0.5).max(10).default(1.2).meta({ description: 'The distance (RMS deviations) a layer may take a pose to before it is drawn back' }),
    steps: z.number().int().min(0).max(12).default(2).meta({ description: 'Prior-weighted solver steps that carry the correction through each limb before its end is set back' }),
    kinds: z.array(z.enum(SOLVING)).default(['foot-placement']).meta({ description: "The layer kinds it keeps to the plausible set: by default foot placement (a reach needs its torso's bend to land its hand, so its pose would stand anyway)" }),
  }),
  make: ({ limit, steps, kinds }) => {
    let limbs = null, was = null;
    // each limb end by bone: the joints its closed form turns (wrist or ankle: the two above it and it; toe: its foot)
    const limbsOf = (skeleton) => new Map(ENDS.map((name) => boneNamed(skeleton, name)).filter((b) => b >= 0).map((b) => {
      const p = skeleton.parents[b];
      return [b, /Toe$/.test(skeleton.names[b]) ? [p, b] : [skeleton.parents[p], p, b]];
    }));
    return {
      // a solving layer of a kind run (`run`), its pose then kept within the plausible set
      solving(f, run, kind) {
        if (!kinds.includes(kind)) { run(); return; }
        (was ??= new Float64Array(f.x.length)).set(f.x);
        run();
        if (f.x.every((v, c) => Math.abs(v - was[c]) <= MOVED)) return;
        const prior = f.prior(), far = prior.distance(f.x);
        if (far <= limit) return;
        const bound = Math.max(limit, prior.distance(was)), { skeleton } = f.model;
        if (far <= bound) return;
        limbs ??= limbsOf(skeleton);
        const pull = 1 - bound / far, moved = prior.channels.flatMap((c, i) => (Math.abs(f.x[c] - was[c]) > MOVED ? [[c, i]] : [])), turned = new Set(moved.map(([c]) => boneOfChannel(c)));
        // (kept where the layer left them, so the correction grows from nothing with the pull: the joints held, its own
        // targets among them, and its own limbs' ends)
        const at = f.body.fk(f.x, f.body.position).at, ends = [...limbs].filter(([, joints]) => joints.some((b) => turned.has(b))).map(([b]) => b);
        const keep = [...new Set([...f.held.map((h) => h.bone), ...ends])].filter((b) => b !== undefined).map((bone) => ({ bone, target: [...at[bone]], weight: 1, reach: LIMB }));
        const misses = () => { const now = f.body.fk(f.x, f.body.position).at; return keep.map(({ bone, target }) => Math.hypot(...target.map((v, k) => v - now[bone][k]))); };
        const left = Float64Array.from(f.x), forward = [Math.sin(f.body.heading), 0, Math.cos(f.body.heading)], order = [...keep].sort((a, b) => (limbs.get(a.bone)?.length === 2) - (limbs.get(b.bone)?.length === 2));
        f.body.prior = prior;
        // (the whole pull, else half, else a quarter: the most of it that leaves every kept joint where the layer left it)
        for (const share of SHARES) {
          f.x.set(left);
          for (const [c, i] of moved) f.x[c] -= share * pull * (f.x[c] - prior.mean[i]);
          for (let i = 0; i < steps && keep.length; i++) { const dx = f.body.solve(f.x, keep, 1); prior.channels.forEach((c, k) => (f.x[c] += dx[k])); }
          for (const { bone, target } of order) {
            const joints = limbs.get(bone); if (!joints) continue;
            const pose = f.body.fk(f.x, f.body.position);
            if (joints.length === 3) twoBone(f.x, skeleton.meanQ, pose, joints, target, forward, 0); else aim(f.x, skeleton.meanQ, pose, joints[0], bone, target);
          }
          if (misses().every((m) => m <= EXACT)) return;
        }
        f.x.set(left);
      },
    };
  },
});
