// What is asked of a body: a curve through moments, each holding any of a set of terms (the way to go, how fast, a pose to be
// in). A stick asks for now and for how that is changing; a planner asks for moments ahead as it sees them coming. Whatever
// reads an ask reads it at a time (askAt), so a point, a bend and a plan are one thing to it.
//
// A term is defined once, here or by what needs it (swimming.js adds its roll): how it goes over from one moment to the next,
// how it goes on where only its rate is known, how it mirrors into the runtime's axes, how far a body is off it and how the
// ranking (rank.js) is told it. A kind of motion adds terms of its own and nothing else changes.
import { z } from 'zod';
import { qexp, qrot } from '../corpus/analysis.js';

export const terms = new Map();
// `schema`, `describe`: as an Intent gives it. `between(a, b, f)`: from one moment's value to the next's, f of the way; left
// out, it holds at its own moment alone (a pose). `on(value, rate, t)`: t s on at a rate. `mirror(value, axes)`: into the
// runtime's axes, `axes` { point, heading, turn } mirroring each. `off(value, body)`: how far the body is from it, 0 to 1, and
// `weight`, what being wholly off costs beside going the way asked. `tells(value, body, then)`: `width` numbers in the body's
// own frame, `then` the whole ask at that time. `fastest`: how fast it goes on where it is held, a second. A body: { own(v), a way in the world told in its frame; joint(name), where one is }
/** @param {{ id: string, schema: import('zod').ZodType, describe: string, width: number, tells: (value: any, body: object, then: object) => number[], between?: (a: any, b: any, f: number) => any, on?: (value: any, rate: any, t: number) => any, mirror?: (value: any, axes: object) => any, off?: (value: any, body: object) => number, weight?: number, fastest?: number }} term */
export const defineTerm = (term) => (terms.set(term.id, term), term);

export const Vec3 = z.tuple([z.number(), z.number(), z.number()]);
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const mixed = (a, b, f) => a.map((v, k) => v + (b[k] - v) * f), unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
// (s a bend of the way goes on for, dying away; s before a moment that a term asked only there is taken up; m, a joint's
// typical reach, by which a pose is off)
const BENDS = 0.6, TAKEN = 0.6, REACH = 0.5;

defineTerm({
  id: 'way', describe: 'The way to be going, a unit vector in the world, up and down too', schema: Vec3, width: 3,
  between: (a, b, f) => { const c = mixed(a, b, f); return Math.hypot(...c) > 0.1 ? unit(c) : b; },
  on: (way, bend, t) => { const by = BENDS * (1 - Math.exp(-t / BENDS)); return qrot(qexp(bend.map((v) => v * by)), way); },
  mirror: (v, { point }) => point(v), tells: (v, body) => body.own(v),
});
defineTerm({ id: 'speed', describe: 'How fast to be going, m/s', schema: z.number(), width: 1, between: (a, b, f) => a + (b - a) * f, tells: (v) => [v] });
defineTerm({
  id: 'facing', describe: 'The heading to be facing, rad', schema: z.number(), width: 3, weight: 0.5, between: (a, b, f) => a + wrap(b - a) * f, on: (v, rate, t) => v + rate * t, mirror: (v, { heading }) => heading(v),
  off: (v, body) => { const [x, , z0] = body.own([Math.sin(v), 0, Math.cos(v)]); return Math.abs(Math.atan2(x, z0)) / Math.PI; }, tells: (v, body) => body.own([Math.sin(v), 0, Math.cos(v)]),
});
// (the joints a pose is told by)
export const TIPS = ['Head', 'RightElbow', 'RightWrist', 'LeftElbow', 'LeftWrist', 'RightKnee', 'RightAnkle', 'LeftKnee', 'LeftAnkle'];
defineTerm({
  id: 'pose', describe: `A hint of the pose to be in at that moment, weighed with the rest and never forced: where any of ${TIPS.join(', ')} would be from the hips, m, in their own frame (x to its right, y toward the head, z out of its front)`,
  schema: z.record(z.string(), Vec3), width: 4 * TIPS.length, weight: 0.5,
  mirror: (v, { point }) => Object.fromEntries(Object.entries(v).map(([joint, at]) => [joint, point(at)])),
  off: (v, body) => { const far = Object.entries(v).filter(([joint]) => TIPS.includes(joint)).map(([joint, at]) => Math.hypot(...body.joint(joint).map((c, k) => c - at[k]))); return far.length ? Math.min(1, far.reduce((a, b) => a + b, 0) / far.length / REACH) : 0; },
  tells: (v) => TIPS.flatMap((joint) => (v[joint] ? [1, ...v[joint]] : [0, 0, 0, 0])),
});

// a moment ahead, as an Intent gives it: when, and any terms
export const wantSchema = () => z.looseObject({ at: z.number().min(0).meta({ description: 'Seconds from now' }), ...Object.fromEntries([...terms.values()].map((t) => [t.id, t.schema.optional().meta({ description: t.describe })])) });
// terms by id, a moment's or their rates, mirrored between an engine's axes and the runtime's
export const mirrorTerms = (values, axes) => Object.fromEntries(Object.entries(values).map(([id, v]) => [id, v != null && terms.get(id)?.mirror ? terms.get(id).mirror(v, axes) : v]));
// an Intent's wants as what is asked now, by term, and what is ahead
export const nowAsked = (wants) => ({ given: Object.assign({}, ...(wants ?? []).filter((w) => w.at <= 0).map(({ at, ...given }) => given)), wants: (wants ?? []).filter((w) => w.at > 0) });

// an ask as it will be `t` s on. `ask`: its terms now by id (null: not asked), `rates` how some are changing, `wants` the
// moments ahead, the soonest first; whatever else it carries goes along
export function askAt(ask, t) {
  if (!ask.wants?.length && !ask.rates) return ask;
  const out = { ...ask };
  for (const { id, between, on } of terms.values()) {
    if (!between) continue;
    let at = 0, value = ask[id] ?? null, next = null;
    for (const w of ask.wants ?? []) { if (w[id] == null) continue; if (w.at >= t) { next = w; break; } at = w.at; value = w[id]; }
    const rate = ask.rates?.[id];
    if (next) out[id] = value !== null ? between(value, next[id], next.at > at ? (t - at) / (next.at - at) : 1) : next.at - t < TAKEN ? next[id] : null;
    else out[id] = value !== null && rate && !at && on ? on(value, rate, t) : value;
  }
  return out;
}
// what a body costs by being off what is asked at time `t`, by every term that says how far off it is: the terms that hold on
// as they are then, those of a moment alone as it comes, within `step` s
export function offAsk(ask, t, step, body) {
  let cost = 0; const then = askAt(ask, t);
  for (const { id, between, off, weight } of terms.values()) {
    if (!off) continue;
    if (between) { if (then[id] != null) cost += weight * off(then[id], body) * step; } else for (const w of ask.wants ?? []) if (w[id] != null && Math.abs(w.at - t) <= step / 2) cost += weight * off(w[id], body);
  }
  return cost;
}
// how an ask is told to the ranking: each term now and at moments on, and the next moment of each that holds only at its own
export const WANTED = [0, 0.5, 1, 2];
export const askWidth = () => [...terms.values()].reduce((n, t) => n + (t.between ? (t.width + 1) * WANTED.length : t.width + 1), 0);
export function askTold(ask, body) {
  const out = [], then = WANTED.map((t) => askAt(ask, t)), put = (term, v, first, a) => { if (v == null) for (let i = 0; i <= term.width; i++) out.push(0); else out.push(first, ...term.tells(v, body, a)); };
  for (const term of terms.values()) {
    if (term.between) for (const a of then) put(term, a[term.id], 1, a);
    else { const w = ask.wants?.find((x) => x[term.id] != null); put(term, w?.[term.id], w ? Math.min(3, w.at) + 0.1 : 0, w ?? {}); }
  }
  return out;
}
