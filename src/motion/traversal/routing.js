// Goal routing for a Character: the traversal map (src/motion/traversal/traversal.js), A* planner and route follower
// (planner.js, route.js), run over the World contract. Given a goal (Intent.goal), the follower asks the character for
// the velocity along the plan, square to each ledge on it, and the character's own Rules take the moves there as they
// would under the stick; without a goal the intent passes as it is. The map knows the moves the model has (its
// coverage).
import { traversalMap } from './traversal.js';
import { router, tuning } from './route.js';
import { TRAVERSAL } from './kinds.js';
import { STEP } from '../synth.js';
import { edgesOf, chainTo } from '../selection/chains.js';
import { crowdCost } from '../crowd.js';

// (m/s: the pace a goal is walked to, and freerun to)
const PACE = { walk: 1.4, freerun: 3.5 };
const KINDS = ['vault', 'onto', 'climb', 'down', 'gap'];
// (m: the others a plan costs the ground about)
const CROWD = 12;

// a datablock's markup tags as the traversal reads them (traversal.js markup): no-parkour, no-<kind> denies a kind, a kind allows it
export const markupOf = (tags = []) => {
  const allow = tags.flatMap((t) => (t === 'mantle' ? ['onto', 'climb'] : KINDS.includes(t) ? [t] : []));
  return { ...(tags.includes('no-parkour') && { parkour: false }), deny: tags.filter((t) => t.startsWith('no-')).map((t) => t.slice(3)), ...(allow.length && { allow }) };
};

// the World as the traversal map reads one: the surface at a point and what it is (by an index the map gives each thing
// it meets, its markup kept there), the highest surface over a cell (sampled across it, so a rail thinner than a cell is
// not missed), and the zones of markup the World's tagged volumes lay
export function mapWorld(world) {
  const ids = new Map(), boxes = [];
  const indexOf = ({ id, tags }) => ids.get(id) ?? ids.set(id, boxes.push({ tags: markupOf(tags) }) - 1).get(id);
  const surfaceAt = (x, z) => { const s = world.surface?.(x, z); return s ? [s.height, indexOf(s)] : [world.ground(x, z) ?? 0, -1]; };
  const surfaceOver = (x, z, r) => {
    let best = surfaceAt(x, z);
    for (const u of [-r, 0, r]) for (const v of [-r, 0, r]) { const s = surfaceAt(x + u * 0.99, z + v * 0.99); if (s[0] > best[0]) best = s; }
    return best;
  };
  const zones = (world.markup?.([0, 0, 0], Infinity) ?? []).filter((m) => m.tags.includes('zone'))
    .map(({ centre: [x, , z], size: [w, , d], tags }) => ({ x: [x - w / 2, x + w / 2], z: [z - d / 2, z + d / 2], ...markupOf(tags) }));
  return { surfaceAt, surfaceOver, boxes, zones };
}

// the heights the model's moves cover, by the traversal kinds (traversal.js coverageOf, over the model's move labels): a
// vault's bar, a climb's rise (or a chain's through a hang), a drop's fall, a leap's length; and how far from one a link may be and still be warped to
const TOLERANCE = { vault: 0.3, onto: 0.3, climb: 0.35, down: 0.6 }, LEAP = { rise: 0.4, land: 0.6, over: 2.5 };
const kindOf = (m) => (m.kind === 'jump' ? (m.height > STEP ? 'vault' : 'jump') : m.kind === 'mantle' || m.kind === 'step' ? (m.rise <= TRAVERSAL.low ? 'onto' : 'climb') : m.kind);
export function coverageOfModel(model) {
  const heights = Object.fromEntries(KINDS.map((k) => [k, []])), leaps = model.moves.filter((m) => ['jump', 'onto', 'down'].includes(kindOf(m))).map((m) => [m.rise, m.forward]);
  for (const m of model.moves) heights[kindOf(m)]?.push(Math.abs(kindOf(m) === 'vault' ? m.height : m.rise));
  // (a climb no one move covers may be a chain through a hang: chains.js)
  const edges = edgesOf(model.moves), chained = (height) => !!chainTo(edges, height);
  return (kind, height, gap = 0) => (kind === 'climb' && chained(Math.abs(height))) || (kind === 'gap' ? leaps.some(([r, f]) => Math.abs(r - height) <= LEAP.rise && f >= gap + LEAP.land && f <= gap + LEAP.over)
    : heights[kind].some((h) => Math.abs(h - Math.abs(height)) <= TOLERANCE[kind] || (kind === 'down' && Math.abs(height) <= h)));
}

// how far the plan asks the body on: to its goal once that is the next point, else on past the next point
const reachOf = (route, [x, , z]) => { const P = route?.points ?? [], next = P[route?.i]; return next && route.i === P.length - 1 ? Math.hypot(next.at[0] - x, next.at[2] - z) : Infinity; };
// a character that finds its way to a goal: the follower plans over the map when a goal is asked and steers until it
// arrives; meanwhile its commitment holds while a move plays
export function routing(character, model, world) {
  // (a model that learned no moves has none to route with)
  if (!model.learned) return character;
  let routes = null, going = false;
  return {
    ...character,
    update(dt, { intent, world: here = world }) {
      if (intent.goal) { going = true; routes ??= router(traversalMap(mapWorld(here), coverageOfModel(model)), tuning()); }
      if (!going) return character.update(dt, { intent, world: here });
      const now = character.inspect(), freerun = (intent.style?.freerun ?? 0) > 0.5;
      // (the others about it, costing the ground they crowd when it plans again: crowd.js)
      const crowd = crowdCost(here.characters?.(now.position, CROWD) ?? []);
      const plan = routes.update({ move: intent.velocity ?? [0, 0], goal: intent.goal, freerun, crowd }, { position: now.position }, dt, { walk: PACE.walk, fastest: PACE.freerun, busy: !!now.move });
      if (!plan) { going = false; return character.update(dt, { intent, world: here }); }
      // (facing along the plan where it gives no facing of its own, so the body keeps to its line)
      const facing = plan.facing ?? (Math.hypot(...plan.move) > 0.1 ? Math.atan2(...plan.move) : null);
      return character.update(dt, { intent: { ...intent, velocity: plan.move, routed: true, reach: reachOf(routes.route, now.position), ...(facing != null && { facing }) }, world: here });
    },
    place(...where) { routes = null; going = false; character.place(...where); },
    // the plan followed now, for drawing: its points and the moves on them
    route: () => routes?.route ?? null,
  };
}
