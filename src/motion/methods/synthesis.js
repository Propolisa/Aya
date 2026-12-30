// Synthesis: the coefficients at the latent point, and the channels they make at a phase. Every cycle atom is on the
// canonical phase (training/fit.js canonicalPhase), so mixing their coefficients mixes like moments of the
// cycle, as src/motion/synth.js blends gaits: never poses. A coefficient record is [log period, each channel's
// mean, then each basis term's re and im].
import { z } from 'zod';
import { defineMethod, stages } from '../stages.js';
import { K } from '../../corpus/analysis.js';
import { channelWeight } from '../../corpus/weights.js';
import { CONTACT_RANGES } from '../model.js';
import { nearestRows, kernelRows } from '../neighbours.js';
import { ROOT, rotationOf } from '../body.js';
import { decoder } from '../learned/networks.js';

// the cycles' spread in the latent space: the root mean square distance of their points from their centre
const spreads = new WeakMap();
const spreadOf = (model) => spreads.get(model) ?? spreads.set(model, (() => {
  const { points, count } = model.cycles, dims = model.dims, centre = Array.from({ length: dims }, (_, i) => { let s = 0; for (let j = 0; j < count; j++) s += points[j * dims + i]; return s / count; });
  let s = 0; for (let j = 0; j < count; j++) for (let i = 0; i < dims; i++) s += (points[j * dims + i] - centre[i]) ** 2; return Math.sqrt(s / count);
})()).get(model);

// Standing: the data's own standing cycles in place of the coefficients at the latent point, which mix whatever stands
// near it. A standing cycle has a foot point of each foot planted all through and next to no travel or turn (STANDS:
// the least contact, m/s, rad/s); each plays `loops` times, then the next crossfades in over a loop.
const STANDS = { contact: 0.8, speed: 0.03, turn: 0.03 };
export const IDLE_CLIP = 'aya/idle';
const Idle = {
  idle: z.enum(['cycles', 'latent', 'clip']).default('cycles').meta({ description: 'What plays while the body stands', descriptions: {
    cycles: "The data's standing cycles, one at a time, the next crossfaded in over a loop: each loops as recorded, and they vary",
    latent: 'The coefficients at the latent point, as walking: a mix of whatever stands near it',
    clip: "A Clip, looped on its own clock: its bones and hips' height over the standing cycles' footing" } }),
  clip: z.string().default(IDLE_CLIP).meta({ ref: 'clips', description: 'The Clip it stands in, when the idle is a Clip' }),
  loops: z.number().int().min(1).max(20).default(3).meta({ description: 'How many times a standing cycle loops before the next' }),
};
// the cycles the body stands in: both feet planted, barely moving or turning, and from the plain gait (the model's gait
// actions hold only plain clips), so a style's stand, a depressed slump, plays only when that style is asked
const standings = new WeakMap();
const stands = (model, j) => {
  const c = model.cycles.coeffs, at = j * model.cycles.stride, r = model.cycles.ranges.subarray(j * CONTACT_RANGES, (j + 1) * CONTACT_RANGES);
  const planted = [0, 1].every((f) => Math.max(r[4 * f], r[4 * f + 2]) >= STANDS.contact);
  return planted && Math.hypot(c[at + 1 + ROOT.forward], c[at + 1 + ROOT.side]) < STANDS.speed && Math.abs(c[at + 1 + ROOT.turn]) < STANDS.turn;
};
export const standingCycles = (model) => standings.get(model) ?? standings.set(model, (() => {
  const all = Array.from({ length: model.cycles.count }, (_, j) => j).filter((j) => stands(model, j));
  const plain = new Set((model.actions ?? []).flatMap((a) => a.cycles ?? [])), kept = all.filter((j) => plain.has(j));
  return kept.length ? kept : all;
})()).get(model);
const idleOf = ({ idle, loops, clip }) => ({ idle: idle === 'latent' ? 0 : loops, ...(idle === 'clip' && { clip }) });

// the channels at `phase` from a coefficient record, into `out`
const cr = new Float64Array(K), ci = new Float64Array(K);
export function evaluate(model, coeffs, phase, out) {
  const C = model.channels, terms = model.terms;
  for (let k = 0; k < K; k++) { cr[k] = Math.cos((k + 1) * phase); ci[k] = Math.sin((k + 1) * phase); }
  for (let c = 0; c < C; c++) out[c] = coeffs[1 + c];
  for (let t = 0; t < terms.length; t++) { const [k, c] = terms[t]; out[c] += coeffs[1 + C + 2 * t] * cr[k] - coeffs[2 + C + 2 * t] * ci[k]; }
  return out;
}

// each cycle's say in each coefficient, by how much its clip measured the joint against its best measured one
// (corpus/weights.js); null for a cycle measured whole
const says = new WeakMap();
const saysOf = (model) => says.get(model) ?? says.set(model, model.cycles.sources.map((source) => {
  if (!source?.weight) return null;
  const B = model.skeleton.names.length, best = Math.max(...source.weight) || 1, say = (c) => Math.min(1, channelWeight(source.weight, c, B) / best);
  return Float64Array.from([1, ...Array.from({ length: model.channels }, (_, c) => say(c)), ...model.terms.flatMap(([, c]) => [say(c), say(c)])]);
})).get(model);

// each cycle's say as a whole, its best measured joint's; null where all are whole
const wholes = new WeakMap();
const wholeOf = (model) => (wholes.has(model) ? wholes : wholes.set(model, model.cycles.sources.some((x) => x?.weight) ? model.cycles.sources.map((x) => (x?.weight ? Math.max(...x.weight) : 1)) : null)).get(model);

// a synthesis that mixes the atoms `near(model, z)` weighs: [[atom, weight]]
function mixing(nearest) {
  const near = (model, z) => {
    const atoms = nearest(model, z), whole = wholeOf(model); if (!whole) return atoms;
    const total = atoms.reduce((a, [j, w]) => a + w * whole[j], 0); return total ? atoms.map(([j, w]) => [j, w * whole[j] / total]) : atoms;
  };
  return {
    near,
    evaluate,
    // the coefficients and contact ranges at z, mixed over its nearest atoms, into `out` ({ coeffs, ranges });
    // `out.atoms` lists [atom, weight]
    blend(model, z, out) {
      const { stride, coeffs, ranges } = model.cycles, say = saysOf(model), total = new Float64Array(stride); out.atoms = near(model, z);
      out.coeffs.fill(0); out.ranges.fill(0);
      for (const [j, w] of out.atoms) {
        for (let s = 0; s < stride; s++) { const share = say[j] ? w * say[j][s] : w; total[s] += share; out.coeffs[s] += share * coeffs[j * stride + s]; }
        for (let s = 0; s < CONTACT_RANGES; s++) out.ranges[s] += w * ranges[j * CONTACT_RANGES + s];
      }
      for (let s = 0; s < stride; s++) if (total[s]) out.coeffs[s] /= total[s];
      return out;
    },
    // the gait's mean forward and sideways speed and turn rate at z
    speeds(model, z) {
      const { coeffs, stride } = model.cycles, out = [0, 0, 0];
      for (const [j, w] of near(model, z)) for (const c of [ROOT.forward, ROOT.side, ROOT.turn]) out[c] += w * coeffs[j * stride + 1 + c];
      return out;
    },
  };
}

// Latent Synthesis muted: every joint at the model's mean pose (its channels 0), the root's travel, height and the
// contacts as synthesis gives them, so the Character still goes where it is steered and the layers act on a still body
function meanPose(model, coeffs) {
  const from = rotationOf(0), to = rotationOf(model.skeleton.names.length), C = model.channels;
  for (let c = from; c < to; c++) coeffs[1 + c] = 0;
  model.terms.forEach(([, c], t) => { if (c >= from && c < to) coeffs[1 + C + 2 * t] = coeffs[2 + C + 2 * t] = 0; });
}
stages.get('synthesis').mute = (made) => ({ ...made, blend: (model, z, out) => { made.blend(model, z, out); meanPose(model, out.coeffs); return out; } });

defineMethod('synthesis', {
  name: 'smooth', describe: 'Adaptive kernel regression: the atoms around the latent point by a Gaussian as wide as the distance to its k-th nearest, a smooth field dense or sparse',
  settings: z.object({
    neighbours: z.number().int().min(1).max(64).default(3).meta({ description: 'Which nearest atom sets the width' }),
    most: z.number().int().min(2).max(256).default(48).meta({ description: 'The most atoms mixed' }),
    width: z.number().min(0).max(2).default(0.25).meta({ description: "The kernel's least width, as a share of the cycles' spread: wider crosses sparse stretches more smoothly" }),
    ease: z.number().min(0).max(0.5).default(0).meta({ description: 'Seconds the coefficients take to follow half way to those at the latent point, so a point crossing between clusters of the data never jerks the pose (0: at once)' }),
    pace: z.number().min(0).max(0.5).default(0).meta({ description: "Seconds, with `ease`, the root's mean travel and turn take to follow half way (0: at once, so the pace never lags what is asked)" }),
    stride: z.boolean().default(false).meta({ description: "With `ease`, the cycle's period follows over `pace` as the travel does, so the stride keeps to the pace (off: over `ease`, as the pose)" }),
    eases: z.enum(['all', 'upper']).default('all').meta({ description: 'What `ease` eases', descriptions: {
      all: "Every coefficient but the root's travel: the joints, the hips' height, the contacts",
      upper: "The turns of the joints above the hips alone (spine, head, arms), so the upper body never jerks while the hips, the legs and the contacts keep to the latent point, the feet planting where and when it has them; a move hands back to the gait's phase as the latent point has it" } }),
    ...Idle,
  }),
  make: (s) => ({ ...mixing((model, z) => kernelRows(model.cycles.index, z, s.neighbours, s.most, s.width * spreadOf(model))), ...idleOf(s), ease: s.ease, pace: s.pace, stride: s.stride, eases: s.eases }),
});
defineMethod('synthesis', {
  name: 'blend', describe: 'The nearest cycle atoms around the latent point, mixed by a compact kernel that fades each out before it is dropped',
  settings: z.object({
    neighbours: z.number().int().min(1).max(64).default(8),
    width: z.number().min(0).max(2).default(0.25).meta({ description: "The kernel's least reach, as a share of the cycles' spread: wider crosses sparse stretches more smoothly" }),
    ...Idle,
  }),
  make: (s) => ({ ...mixing((model, z) => nearestRows(model.cycles.index, z, s.neighbours, s.width * spreadOf(model))), ...idleOf(s) }),
});
defineMethod('synthesis', {
  name: 'tracks', describe: 'One recorded cycle at a time, kept while it carries the body as asked, then warped into the cycle near the ask that best goes on from it, the least lately played first, so every cycle near an ask comes round',
  settings: z.object({
    neighbours: z.number().int().min(1).max(64).default(12).meta({ description: 'How many cycles nearest the asked travel set the travel the ask is read from' }),
    width: z.number().min(0).max(2).default(0.25).meta({ description: "The asked travel's least reach, as a share of the cycles' spread" }),
    tolerance: z.number().min(0).max(1).default(0.25).meta({ description: "How far from the best fit a cycle may be and still play, as a share of the best's fit: lower plays more of the recorded cycles, higher keeps closer to the ask" }),
    plays: z.number().int().min(1).max(20).default(1).meta({ description: 'How many times a cycle loops before the next near the ask warps in (1: once, as it was recorded, the stroke its recording plays next the nearest)' }),
    fade: z.number().min(0.05).max(2).default(0.5).meta({ description: 'Loops the warp into the next cycle takes' }),
    resting: z.array(z.string()).default([]).meta({ description: 'The strokes a body let go in water rests in, by id (its clip @ its start, s), picked by eye; none: the calmest by their numbers' }),
    weights: z.string().nullable().default(null).meta({ description: 'In water, the trained ranking that picks which strokes to try next (tools/learn/rank.py), from the repository root; none: a fit made by hand' }),
    ...Idle,
  }),
  make: (s) => ({ ...mixing((model, z) => nearestRows(model.cycles.index, z, s.neighbours, s.width * spreadOf(model))), ...idleOf(s), tracks: { tolerance: s.tolerance, plays: s.plays, fade: s.fade, resting: s.resting } }),
});
defineMethod('synthesis', { name: 'nearest', describe: 'The single nearest cycle atom, as motion matching plays one row', settings: z.object(Idle), make: (s) => ({ ...mixing((model, z) => nearestRows(model.cycles.index, z, 1)), ...idleOf(s) }) });

// Learned Motion Matching's decompressor (Holden et al. 2020): the model's network from the latent point straight to the
// coefficients and contact ranges there (from a network that answers no ranges, its curves'), trained with the 'learned'
// latent's compressor (tools/learn/train.py). No atoms are searched or mixed, so it costs the same wherever the point is.
const NONE = [];
defineMethod('synthesis', {
  name: 'decompressor', describe: "Learned Motion Matching's decompressor (Holden et al. 2020): a small network from the latent point to its coefficients; the 'learned' latent builds it",
  settings: z.object({ backend: z.enum(['auto', 'simd', 'js']).default('auto').meta({ description: 'Where it runs: WebAssembly SIMD where the platform has it, or plain JavaScript' }), ...Idle }),
  make: ({ backend, ...s }) => {
    const decoders = new WeakMap(), decode = (model, z) => (decoders.get(model) ?? decoders.set(model, decoderOf(model, backend)).get(model))(z);
    return {
      evaluate, ...idleOf(s),
      blend(model, z, out) {
        const y = decode(model, z), { stride } = model.cycles;
        for (let s = 0; s < stride; s++) out.coeffs[s] = y[s];
        if (y.length >= stride + CONTACT_RANGES) for (let s = 0; s < CONTACT_RANGES; s++) out.ranges[s] = y[stride + s];
        else rangesOf(model, out.coeffs, out.ranges);
        out.atoms = NONE;
        return out;
      },
      speeds: (model, z) => { const y = decode(model, z); return [y[1 + ROOT.forward], y[1 + ROOT.side], y[1 + ROOT.turn]]; },
    };
  },
});
// each contact point's least and most over the cycle the coefficients make, so a contact is read against its own curve:
// its terms (kept per model) at SAMPLES phases, their cosines and sines tabled once
const SAMPLES = 32, COS = Float64Array.from({ length: SAMPLES * K }, (_, i) => Math.cos((i % K + 1) * 2 * Math.PI * Math.floor(i / K) / SAMPLES));
const SIN = Float64Array.from({ length: SAMPLES * K }, (_, i) => Math.sin((i % K + 1) * 2 * Math.PI * Math.floor(i / K) / SAMPLES));
const contactTerms = new WeakMap(), termsOf = (model) => contactTerms.get(model) ?? contactTerms.set(model, Array.from({ length: CONTACT_RANGES / 2 }, (_, p) => {
  const c = model.channels - CONTACT_RANGES / 2 + p, own = model.terms.flatMap(([k, channel], t) => (channel === c ? [[k, 1 + model.channels + 2 * t]] : []));
  return { k: Int32Array.from(own, ([k]) => k), at: Int32Array.from(own, ([, at]) => at) };
})).get(model);
function rangesOf(model, coeffs, out) {
  termsOf(model).forEach(({ k, at }, p) => {
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < SAMPLES; j++) {
      let v = coeffs[1 + model.channels - CONTACT_RANGES / 2 + p];
      for (let t = 0; t < k.length; t++) v += coeffs[at[t]] * COS[j * K + k[t]] - coeffs[at[t] + 1] * SIN[j * K + k[t]];
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    out[2 * p] = lo; out[2 * p + 1] = hi;
  });
  return out;
}
const decoderOf = (model, backend) => {
  if (!model.networks?.decompressor) throw new Error("this model has no decompressor: build it with the 'learned' latent");
  return decoder(model.networks.decompressor, backend);
};

// Rest: no learned motion. The latent point is the root's travel (a control model's: model.js controlModel), every joint
// at its rest pose and the hips at their height at rest, so the Character goes where it is steered and its nodes animate
// it (a State Machine of Clips, IK, scripts). Its model is built from the Character's own Skeleton, not the corpus.
defineMethod('synthesis', {
  name: 'rest', describe: "No learned motion: the rest pose carried where travel asks, for the Character's nodes to animate on its own skeleton",
  make: () => ({
    learned: false, evaluate, idle: 0,
    blend(model, z, out) {
      out.coeffs.fill(0); out.ranges.fill(0); out.atoms = [];
      [ROOT.forward, ROOT.side, ROOT.turn].forEach((c, k) => (out.coeffs[1 + c] = z[k]));
      out.coeffs[1 + ROOT.height] = model.skeleton.height;
      return out;
    },
    speeds: (model, z) => [z[0], z[1], z[2]],
  }),
});
