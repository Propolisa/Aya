// The scorers and filters every project has: today's costs (the rule's own, the warp's strain and the speed it loses),
// the measured quality of a move's clip, and how its load-bearing contacts meet the world once warped (contacts.js).
import { z } from 'zod';
import { defineScorer, defineFilter } from './scorers.js';
import { contactFit, runOutOf } from './contacts.js';
import { STEP } from '../synth.js';
import { marksOf } from '../methods/warp.js';

const round = (v) => +v.toFixed(2);

defineScorer({
  kind: 'rule', describe: "The rule's own cost: how well the move's rise, reach or turn fits what its situation found, and its entry speed the body's",
  make: () => ({ move }, { rule, now }) => rule.cost(move, now),
});

defineScorer({
  kind: 'strain', describe: 'The push the warp needs to land the move as far as what was found asks (its strain setting weighs it)',
  make: () => ({ move }, { fit, warp, now, found }) => warp.strain?.(fit, move, now.speed, found) ?? 0,
});

defineScorer({
  kind: 'momentum', describe: 'The speed a traversal loses entering the move, as the warp weighs it (its momentum setting)',
  make: () => ({ move }, { fit, warp, now, rule }) => (rule.aims ? warp.lost?.(fit, move, now.speed) ?? 0 : 0),
});

defineScorer({
  kind: 'quality', describe: "The measured quality of the move's clip (obstacle labels: foot skate, penetration and jerk), 1 less it; unlabelled moves cost `unknown`",
  settings: z.object({ unknown: z.number().min(0).max(1).default(0.5).meta({ description: 'The cost of a move with no labels' }) }),
  make: ({ unknown }) => ({ move }) => (move.labels ? { cost: 1 - move.labels.quality, why: `quality ${round(move.labels.quality)}` } : { cost: unknown, why: 'unlabelled' }),
});

defineScorer({
  kind: 'source', describe: "What the move's dataset costs, so a set judged poorer plays only where no other move comes close",
  settings: z.object({ costs: z.record(z.string(), z.number().min(0)).default({}).meta({ description: 'The cost of each dataset; one left out costs 0' }) }),
  make: ({ costs }) => ({ move }) => { const set = move.source?.clip?.split(' ')[0]; return { cost: costs[set] ?? 0, ...(costs[set] && { why: set }) }; },
});

const Fit = { tolerance: z.number().min(0).default(0.1).meta({ description: 'Gap or depth a contact may have for free, m' }) };

defineScorer({
  kind: 'contact', describe: "How the move's load-bearing contacts meet the world once warped: each one's gap to the surface under it, or its depth into it, past the tolerance, summed in m",
  settings: z.object({ ...Fit, most: z.number().min(0).default(0.5).meta({ description: 'The most one contact may cost, m' }) }),
  make: ({ tolerance, most }) => ({ move }, ctx) => {
    const misses = contactFit(move, ctx), off = misses.map((c) => ({ ...c, cost: Math.min(most, Math.max(0, Math.abs(c.gap) - tolerance)) })).filter((c) => c.cost > 0);
    const worst = off.sort((a, b) => b.cost - a.cost)[0];
    return { cost: off.reduce((a, c) => a + c.cost, 0), ...(worst && { why: `${worst.limb} ${round(Math.abs(worst.gap))} m ${worst.gap > 0 ? 'over' : 'into'} ${worst.surface} at ${round(worst.t)} s` }) };
  },
});

defineFilter({
  kind: 'support', describe: 'Rejects a move with a load-bearing contact over nothing once warped: more than `gap` m above the surface under it',
  settings: z.object({ gap: z.number().min(0).default(0.25).meta({ description: 'The gap under a load-bearing contact that rejects, m' }) }),
  make: ({ gap }) => ({ move }, ctx) => { const c = contactFit(move, ctx).find((x) => x.gap > gap); return c ? `${c.limb} ${round(c.gap)} m over nothing at ${round(c.t)} s` : null; },
});

defineFilter({
  kind: 'room', describe: 'Rejects a leap as a step: one carried further than `stride` m from take-off to landing, or whose recorded run-out ends off the top it steps onto (past its far side or off its sides) once warped',
  settings: z.object({ stride: z.number().min(0).default(1).meta({ description: 'The furthest a step carries the body from take-off to landing, m' }) }),
  make: ({ stride }) => ({ move }, ctx) => {
    if (ctx.found?.depth == null) return null;
    if (move.forward > stride) return `leaps ${round(move.forward)} m`;
    const off = runOutOf(move, ctx); return off > STEP ? `runs out ${round(off)} m below the top` : null;
  },
});

defineFilter({
  kind: 'eligible', describe: 'Rejects a labelled move its labels are not sure of (under 60%: review only)',
  make: () => ({ move }) => (move.labels && !move.labels.eligible ? `labels ${round(move.labels.confidence)} sure` : null),
});

defineFilter({
  kind: 'flight', describe: 'Rejects a jump whose legs run through its flight: its feet passing each other front to back `most` times or more in the air (a stride leap\'s hitch-kick, which reads as running on air)',
  settings: z.object({ most: z.number().int().min(1).default(2).meta({ description: 'How often the feet may pass each other in the air before it rejects' }) }),
  make: ({ most }) => ({ move }, { fit, rule }) => { if (rule.action !== 'jump') return null; const n = marksOf(fit.model, move).passes; return n >= most ? `legs pass ${n} times in the air` : null; },
});
