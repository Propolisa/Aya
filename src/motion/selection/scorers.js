// Move selection's parts, registered where they live as stages' methods and layer kinds are: a scorer costs a candidate
// move (lower is better) and says why, a filter rejects one outright. The select stage (select.js) runs a list of each,
// so a new idea is one more module, weighed against the others in the Gym before it is on by default.
import { z } from 'zod';
import { defineRefs } from '../../core/refs.js';

export const scorers = new Map(), filters = new Map();

// make(settings) returns (candidate, ctx) => cost, or { cost, why }; ctx is the runtime's: { rule, now, fit, warp, found }
/** @param {{ kind: string, describe: string, settings?: import('zod').ZodObject, make: (settings: object) => (c: object, ctx: object) => number|{ cost: number, why?: string } }} s */
export const defineScorer = (s) => (scorers.set(s.kind, { settings: z.object({}), ...s }), s);
// make(settings) returns (candidate, ctx) => null when it passes, else why it is rejected
/** @param {{ kind: string, describe: string, settings?: import('zod').ZodObject, make: (settings: object) => (c: object, ctx: object) => string|null }} f */
export const defineFilter = (f) => (filters.set(f.kind, { settings: z.object({}), ...f }), f);

const entries = (registry) => () => [...registry.values()].map((e) => ({ id: e.kind, name: e.kind[0].toUpperCase() + e.kind.slice(1), describe: e.describe, settings: e.settings }));
defineRefs('scorers', entries(scorers));
defineRefs('filters', entries(filters));

// a scorer's answer as { cost, why }
export const explained = (v) => (typeof v === 'number' ? { cost: v } : { cost: v?.cost ?? 0, ...(v?.why && { why: v.why }) });
