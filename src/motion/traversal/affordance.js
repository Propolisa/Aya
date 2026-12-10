// Affordance: the parkour method whose ranges come from the data. An index says per move what obstacle it fits, read
// from its own measures (its rise, the box it clears, how far it carries the body and how fast it enters, coded in the
// model from the training data) and, where the model carries labels (built with them, or written by
// src/corpus/obstacles/label-model.mjs from the corpus labels by clip and span), its labelled kind and the depth of the box
// it clears. Each rule takes the envelope of its moves (each measure's least and most, widened by its tolerance) in place
// of its hand-set ranges, kept within them while designer limits are on, and one fit function decides both what the
// planner takes ahead and which moves are candidates once there, so plan and execution agree.
import { z } from 'zod';
import { defineMethod } from '../stages.js';
import './parkour.js';
import { compileRule } from '../rules.js';
import { STEP } from '../synth.js';

// (m a leap takes off before a lip and lands past the far side, as the gap situation has them; m/s² gravity)
const TAKEOFF = 0.3, LAND = 0.5, G = 9.81;
// s a leap stays up past its level landing when what it lands on is `fall` m lower
const longer = (up, fall) => (fall > 0 ? (Math.sqrt(up ** 2 + 2 * G * fall) - up) / G : 0);

// what a move affords: { over: it clears an obstacle and lands level beyond, height: m it rises onto or clears, depth: m deep what it clears,
// fall: m it drops, reach: m it carries the body, flight: s, speed and exit: m/s it enters and leaves at }
export function affordanceOf(m) {
  // (a box's depth only where its labels are sure the move vaults it: inferred boxes under other kinds are often a rail)
  const sure = m.labels?.kind === 'vault' && m.labels.eligible, fit = m.labels?.fit, over = m.rise < STEP && (m.height > STEP || m.labels?.kind === 'vault');
  const height = over ? (m.height > STEP ? m.height : fit?.height ?? m.height) : m.rise;
  return { over, height, ...(over && sure && fit?.depth != null && { depth: fit.depth }), fall: Math.max(0, -m.rise), reach: m.forward, flight: m.flight, speed: m.entry, exit: m.exit };
}
const kept = new WeakMap();
export const affordancesOf = (moves) => moves.map((m) => kept.get(m) ?? kept.set(m, affordanceOf(m)).get(m));

// per situation: the moves it considers, how far a move misses what was found (m by measure), the found a face ahead
// stands for (the planner's), the rule's ranges the envelope sets, and whether the body runs on out of its moves
const SITUATIONS = {
  obstacle: {
    runs: true, takes: (a) => a.over, face: (face) => ({ obstacle: face.height, depth: 0 }),
    misses: (f, a) => ({ height: f.obstacle - a.height, depth: Math.max(0, f.depth - (a.depth ?? Infinity)) }),
    ranges: (e, r) => ({ height: e.height, width: [r.width[0], e.depth?.[1] ?? r.width[1]] }),
  },
  step: { takes: (a) => !a.over, face: (face) => ({ height: face.height }), misses: (f, a) => ({ height: f.height - a.height }), ranges: (e) => ({ height: e.height }) },
  ledge: { takes: (a) => !a.over, face: (face) => ({ height: face.height }), misses: (f, a) => ({ height: f.height - a.height }), ranges: (e) => ({ height: e.height }) },
  drop: { takes: (a) => !a.over && a.fall > 0, misses: (f, a) => ({ fall: -f.height - a.fall }), ranges: (e) => ({ height: e.fall }) },
  gap: {
    runs: true, takes: (a) => !a.over && a.reach > 0,
    // (a leap carries on at the body's speed while it falls the rest of the way to a lower side)
    misses: (f, a, s) => ({ gap: a.reach + (s.speed ?? 0) * longer(G * a.flight / 2, -f.height) - TAKEOFF - f.width - LAND }),
    ranges: (e, r) => ({ width: [r.width[0], Math.max(r.width[0], e.reach[1] - TAKEOFF - LAND)] }),
  },
};
// (how much a m/s off the body's speed counts against a m off, as the rules weigh it)
const PACED = 0.2;

// the one fit function: how far a move misses what was found, or null when a measure misses by more than its
// tolerance; its entry speed off the body's (and its exit's, where the body runs on) only costs, weighed as the rules
// weigh it, since the planner looks ahead without the speed the body will have there
export function fitOf(situation, a, found, s, tolerance) {
  let sum = s.speed != null ? (Math.abs(a.speed - s.speed) + (situation.runs ? Math.abs(a.exit - s.speed) : 0)) * PACED : 0;
  for (const [k, miss] of Object.entries(situation.misses(found, a, s))) { if (Math.abs(miss) > tolerance[k]) return null; sum += Math.abs(miss); }
  return sum;
}

// each measure's least and most over the moves, widened by its tolerance
function envelopeOf(affordances, tolerance) {
  const span = (key, tol) => { const v = affordances.map((a) => a[key]).filter((x) => x != null); return v.length ? [Math.min(...v) - tol, Math.max(...v) + tol] : null; };
  return { height: span('height', tolerance.height), depth: span('depth', tolerance.depth), fall: span('fall', tolerance.fall), reach: span('reach', tolerance.gap) };
}
const meet = ([a, b], [c, d]) => [Math.max(a, c), Math.min(b, d)];

// a traversal rule as the index has it: its ranges the envelope of its action's moves its situation takes (within its
// own while `limits`), found only where a move fits, its candidates the moves that fit, each costing its misses
function afforded(rule, model, settings) {
  const { block } = rule, situation = SITUATIONS[block.situation], action = model.actions.find((a) => a.id === rule.action);
  const moves = (action?.moves ?? []).filter((m) => situation.takes(affordanceOf(m)));
  if (!moves.length) return rule;
  const ranges = situation.ranges(envelopeOf(affordancesOf(moves), settings), block);
  const own = Object.fromEntries(Object.entries(ranges).filter(([, v]) => v).map(([k, v]) => [k, settings.limits ? meet(v, block[k]) : v]));
  const c = compileRule({ ...block, ...own }, rule.id), { when, fits } = c;
  const fitting = (found, s, pool = moves) => pool.filter((m) => situation.takes(affordanceOf(m)) && fitOf(situation, affordanceOf(m), found, s, settings) != null);
  return Object.assign(c, {
    when: (s) => when(s) && fitting(c.found(s), s).length > 0,
    fits: (face, s = {}) => fits(face, s) && (!situation.face || fitting(situation.face(face), {}).length > 0),
    candidates: (pool, s) => fitting(c.found(s), s, pool),
    cost: (m, s) => fitOf(situation, affordanceOf(m), c.found(s), s, settings) ?? Infinity,
  });
}

defineMethod('parkour', {
  name: 'affordance', describe: "Each rule's ranges from the data: the obstacles its moves fit, as their measures and labels have them, one fit deciding both what is planned for and which moves play",
  settings: z.object({
    limits: z.boolean().default(true).meta({ description: "Keep each rule's own ranges as designer limits: the data's never reach past them (a character that cannot vault over 1.5 m)" }),
    height: z.number().min(0).default(1).meta({ description: 'How far a ledge or obstacle may be off the height a move rises onto or clears, m (the warp lifts a running mantle that far)' }),
    depth: z.number().min(0).default(0.3).meta({ description: 'How much deeper than the box a vault clears an obstacle may be, m' }),
    fall: z.number().min(0).default(0.6).meta({ description: 'How far a drop may be off the fall a move drops, m' }),
    gap: z.number().min(0).default(1).meta({ description: 'How far a leap may fall short of or carry past a gap, m' }),
  }),
  make: (settings) => ({ rules: (compiled, model) => compiled.map((r) => (r.aims && SITUATIONS[r.block?.situation] ? afforded(r, model, settings) : r)) }),
});
