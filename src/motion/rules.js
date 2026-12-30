// Rules: when an action plays. A rule names the action, the situation that calls for it (a ledge in a height range, a
// gap, a seat), the input that asks for it (a button, or none: it plays on its own), the style it plays in (freerun),
// the point it commits at, and the layers it adds while it plays. A rule with no action plays no move: its layers apply while its situation and input
// hold (carrying, sneaking, wading). Situations are registered kinds (situations.js), so a new one is one more module.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { Layer } from './stack.js';
import { situations, defineSituation, within } from './situations.js';
import { actions } from '../input/actions.js';
import './interact/index.js';
import { roomOn } from './traversal/situations.js';
import './traversal/beam.js';
import './traversal/trunk.js';
import './traversal/walls.js';

export { situations, defineSituation };
const Range = z.tuple([z.number(), z.number()]).meta({ axes: ['Least', 'Most'] });
const buttons = () => [...actions.values()].filter((a) => a.type === 'button');

// what asks for a rule: `s.asked` is the button tapped this frame, `s.held` the buttons and styles held
const INPUTS = {
  auto: { describe: 'Plays on its own when the situation is met', asked: () => true },
  button: { describe: 'Plays when its button is pressed in the situation', asked: (s, r) => s.asked === r.button },
  held: { describe: 'Holds while its button or style is held (sneak)', asked: (s, r) => (s.held?.[r.button] ?? 0) > 0.5 },
  stick: { describe: 'Plays when the stick is pushed in the situation (standing up to walk on)', asked: (s) => s.askedSpeed > 0.3 },
};

defineSituation({
  kind: 'ledge', label: 'Ledge', aims: true, describe: 'A face ahead whose top is in the height range with room to stand on (as deep and as wide as the least of the width range), climbable by the action, near enough to take off for',
  find: (s, r, world) => (s.ledge && within(s.ledge.height, r.height) && s.climbable(r.action, s.ledge.height) && roomOn(s, world, s.ledge, r) ? s.ledge : null),
  fits: (face, r, s, world) => within(face.height, r.height) && (s.climbable?.(r.action, face.height) ?? true) && roomOn(s, world, face, r),
  cost: (m, s) => Math.abs((s.topOf?.(m) ?? m.rise) - s.ledge.height) + 0.2 * Math.abs(m.entry - s.speed),
});

defineSituation({
  kind: 'none', label: 'Anywhere', describe: 'No situation: the input alone asks for it',
  find: () => ({}), cost: (m, s) => Math.abs(m.entry - s.speed),
});

export const Rule = defineType({
  name: 'Rule', collection: 'rules',
  describe: 'When an action plays: the situation that calls for it, the input that asks for it, the point it commits at, and the layers it adds while it plays',
  doc: `Situations: ${[...situations.values()].map((k) => `${k.kind} (${k.describe})`).join('; ')}. A Character lists the rules it follows; the first that matches plays.`,
  schema: z.object({
    action: z.string().default('mantle').meta({ description: 'The action it plays: a family of recorded moves in the model (mantle, jump, sit), the best of them matched each time; none to only hold a state', widget: 'action' }),
    moves: z.array(z.string()).default([]).meta({ description: 'The moves it may play within its action, by id (clip@start, s); every move of the action when empty' }),
    situation: z.string().default('ledge').meta({ description: 'What calls for it', options: () => [...situations.keys()],
      descriptions: () => Object.fromEntries([...situations.values()].map((k) => [k.kind, k.describe])) }),
    height: Range.default([0.3, 2.5]).meta({ description: 'Height range of the ledge, obstacle or seat, or the depth range of a gap or drop, m' }),
    width: Range.default([0.3, 2]).meta({ description: 'Width range of a gap, depth range of an obstacle, or the least depth of a ledge or step top, m' }),
    distance: z.number().positive().default(1.5).meta({ description: 'How far a gap, drop, seat, thing or item is looked for, m' }),
    side: z.enum(['any', 'right', 'left']).default('any').meta({ description: "The side of the body what it uses lies on (a wall run's wall); either side when any" }),
    speed: Range.default([0, 100]).meta({ description: 'Speed range the body moves at when it plays, m/s (a wall run asks for a sprint)' }),
    tag: z.string().default('').meta({ description: "The markup tag of what it uses (high-five): a thing to touch marked so; the situation's own when empty (touch)" }),
    clearance: z.number().min(0).max(0.5).default(0).meta({ description: "Room the body keeps from what it uses, m: the feet from a seat's face, sitting and standing before it (0: as recorded)" }),
    approach: z.enum(['straight', 'around']).default('straight').meta({ description: 'How the body walks to where its move plays',
      descriptions: { straight: 'Straight there, braking before what stands in the way', around: 'Around what stands in the way, keeping clear of it (route.js)' } }),
    input: z.enum(Object.keys(INPUTS)).default('auto').meta({ description: 'What asks for it', descriptions: Object.fromEntries(Object.entries(INPUTS).map(([k, i]) => [k, i.describe])) }),
    button: z.string().default('jump').meta({ description: 'The Input Action that asks for it (jump, use), or the style held (sneak)',
      options: () => buttons().map((a) => a.id), descriptions: () => Object.fromEntries(buttons().map((a) => [a.id, a.describe])) }),
    label: z.string().default('').meta({ description: 'Its name where its button offers it (Pick Up); its id when empty' }),
    style: z.string().default('').meta({ description: 'A style it plays in only, asked past half (freerun: parkour while freerunning); any when empty' }),
    hold: z.boolean().default(false).meta({ description: 'Its move holds its last pose until another rule plays from it (a sit)' }),
    keep: z.boolean().default(false).meta({ description: 'With no action: once on, it holds while its situation does, whatever its input and style, and no move plays, until its button is pressed (a trunk climbed until jump lets go)' }),
    commit: z.enum(['start', 'takeoff']).default('start').meta({ description: 'When it commits: its commit event, and from then on it plays out',
      descriptions: { start: 'As it starts: its lead-in is part of it', takeoff: 'At take-off, after its lead-in' } }),
    layers: z.array(Layer).default([]).meta({ description: 'Layers it adds while it plays, blended in and out' }),
  }),
});

// a Rule datablock as the runtime asks it: when(s) and cost(move, s), as runtime.js RULES are; an aiming rule also
// says which faces it takes in the styles asked (a face none takes is a wall), and plays only once near enough to take
// off for what it found (s.takeoff: where the warp starts its best move, or NEAR m: a body standing at an edge takes it
// from there) and within the asked way's reach (s.reach). What its situation found, where its move plays (spot) and
// the floor it holds the body at are asked of the same `s` its when() matched
const NEAR = 0.5, NOWHERE = { find: () => null, cost: () => Infinity };
export function compileRule(rule, id = rule.id) {
  const kind = situations.get(rule.situation) ?? NOWHERE, found = new WeakMap(), action = rule.action === 'none' ? '' : rule.action;
  const styled = (s) => !rule.style || (s.style?.[rule.style] ?? 0) > 0.5, keeps = !action && rule.keep, kept = (s) => keeps && !!s.holding?.[id];
  // (a tap that chose an offer asks for that rule alone)
  const chosen = (s) => rule.input !== 'button' || s.offer == null || s.offer === id;
  const compiled = {
    id, block: rule, action, pins: rule.moves ?? [], holds: !action, hold: rule.hold, keeps, button: rule.input === 'button' ? rule.button : null, aims: !!kind.aims, commit: rule.commit, hangs: !!kind.hangs, doing: kind.action, from: kind.from ?? null,
    fits: (face, s = {}) => styled(s) && (kind.fits ? kind.fits(face, rule, s, s.world) : within(face.height, rule.height)),
    when: (s) => {
      // (an aiming rule, a traversal, never plays from a seat: the body stands up first)
      if ((kind.aims && s.seated && kind.from !== s.seated.action) || (kept(s) && s.asked === rule.button)) return false;
      const f = kept(s) || (INPUTS[rule.input].asked(s, rule) && styled(s) && chosen(s) && within(s.speed ?? 0, rule.speed ?? [0, Infinity])) ? kind.find(s, rule, s.world) : null; if (!f) return false;
      found.set(s, f);
      return !kind.aims || (f.distance <= (s.reach ?? Infinity) && (!s.takeoff || f.distance <= Math.max(NEAR, s.takeoff(compiled, f))));
    },
    cost: (m, s) => kind.cost(m, s, found.get(s)),
    ...(kind.candidates && { candidates: (moves, s) => kind.candidates(moves, s, found.get(s)) }),
    found: (s) => found.get(s),
    spot: (m, s) => { const at = kind.spot?.(found.get(s), m, s, rule) ?? null; return at?.from && rule.approach !== 'straight' ? { ...at, approach: rule.approach } : at; },
    floor: (s) => kind.floor?.(found.get(s), rule) ?? null,
    guide: (s) => kind.guide?.(found.get(s), rule) ?? null,
    // what its button offers here, pressed or not, asked of `world`: its name and what its situation found to use
    offer(s, world) {
      if (!compiled.button || compiled.holds || !kind.target || !styled(s) || (kind.aims && s.seated)) return null;
      const f = kind.find(s, rule, world);
      return f && { rule: id, label: rule.label || id, button: compiled.button, target: kind.target(f), distance: f.distance ?? 0 };
    },
  };
  return compiled;
}
