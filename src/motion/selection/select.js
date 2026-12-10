// The select stage: which of a rule's moves plays. Each candidate passes the filters (hard rejects), is costed by the
// weighted scorers, and the least total wins; totals within `near` of the best are a tie, broken by a fixed order so
// two runs always pick the same. Every pick keeps its candidates' costs and reasons, so a debug view can show why it won.
import { z } from 'zod';
import { defineStage, defineMethod } from '../stages.js';
import { ref, settingsOf } from '../../core/refs.js';
import { scorers, filters, explained } from './scorers.js';
import './builtins.js';

defineStage({ name: 'select', when: 'frame', describe: "Which of a rule's moves plays: filters reject, weighted scorers cost, a fixed tie-break settles equal costs" });

const Scorer = z.object({
  kind: ref('scorers', 'What it costs'),
  enabled: z.boolean().default(true).meta({ description: 'Whether it counts' }),
  weight: z.number().min(0).default(1).meta({ description: 'How much its cost counts in the total' }),
  settings: settingsOf('kind'),
});
const Filter = z.object({
  kind: ref('filters', 'What it rejects'),
  enabled: z.boolean().default(true).meta({ description: 'Whether it rejects' }),
  settings: settingsOf('kind'),
});
const on = (kind) => ({ kind, enabled: true, weight: 1, settings: {} });
// (today's selection: the rule's own cost, the warp's strain, the speed it loses and its dataset's cost)
export const SCORERS = ['rule', 'strain', 'momentum', 'source'].map(on);

// tie-breaks: a key per candidate, the least wins
const TIES = {
  order: { describe: 'The order the model lists its moves in', key: (c) => [c.order] },
  id: { describe: "The move's id (its clip and start), which outlasts a rebuild", key: (c) => [c.move.id] },
  quality: { describe: 'The best measured quality first (obstacle labels), then the id', key: (c) => [-(c.move.labels?.quality ?? 0), c.move.id] },
};
const before = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; };

defineMethod('select', {
  name: 'scored', describe: 'Filters, then the least weighted sum of the scorers, ties broken in a fixed order',
  settings: z.object({
    scorers: z.array(Scorer).default(SCORERS).meta({ description: 'What a move costs, summed by weight' }),
    filters: z.array(Filter).default([on('room'), on('flight')]).meta({ description: 'What rejects a move outright' }),
    tie: z.enum(Object.keys(TIES)).default('order').meta({ description: 'How moves of equal cost are told apart', descriptions: Object.fromEntries(Object.entries(TIES).map(([k, t]) => [k, t.describe])) }),
    near: z.number().min(0).default(1e-9).meta({ description: 'Totals this close to the best are a tie' }),
  }),
  make: (settings) => makeSelect(settings),
});

// the stage as the runtime calls it: rank(moves, ctx, keep) gives every candidate { move, order, total, parts, rejected },
// the winner first, kept candidates by total after it, the rejected last; keep: a move that wins any tie it is in
export function makeSelect({ scorers: picked, filters: rejecting, tie, near }) {
  const made = (registry, list) => list.filter((e) => e.enabled !== false && registry.has(e.kind)).map((e) => { const k = registry.get(e.kind); return { kind: e.kind, weight: e.weight ?? 1, run: k.make(k.settings.parse(e.settings ?? {})) }; });
  const costing = made(scorers, picked), rejects = made(filters, rejecting), key = TIES[tie].key;
  const judge = (c, ctx) => {
    const rejected = rejects.reduce((why, f) => why ?? f.run(c, ctx) ?? null, null);
    const parts = costing.map((s) => { const { cost, why } = explained(s.run(c, ctx)); return { kind: s.kind, cost: s.weight * cost, ...(why && { why }) }; });
    return { ...c, total: parts.reduce((a, p) => a + p.cost, 0), parts, ...(rejected && { rejected }) };
  };
  const rank = (moves, ctx, keep = null) => {
    const all = moves.map((move, order) => judge({ move, order }, ctx)), kept = all.filter((c) => !c.rejected).sort((a, b) => a.total - b.total);
    const tied = kept.filter((c) => c.total <= (kept[0]?.total ?? 0) + near), winner = tied.find((c) => c.move === keep) ?? tied.sort((a, b) => before(key(a), key(b)))[0];
    return [...(winner ? [winner] : []), ...kept.filter((c) => c !== winner), ...all.filter((c) => c.rejected)];
  };
  return { rank, cost: (move, ctx) => judge({ move, order: 0 }, ctx).total };
}
