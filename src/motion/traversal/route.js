// Following a plan (navigation.md Planning). Two ways to ask for one: a goal (a place picked in the view: the body finds
// its way there and stops) and freerunning with the stick, as Assassin's Creed reads it: the stick's way sets a goal
// ahead (its reach), planned again every few tenths of a second as the stick moves, so the body takes the line through
// what is ahead that keeps going that way (vaulting a rail rather than rounding it); a plan that would first turn too far
// off the stick is not taken (the stick's own way, as before, plays). Near a move's ledge, or during a move, the plan is
// kept, as games commit to a traversal. How closely it keeps to the stick and how eagerly it takes moves are tuned
// (tuning). The plan gives
// the gait its asked velocity (toward the next point; toward a ledge, along the line square to it), the path ahead for
// motion matching's query, and the move to make at the next ledge.
import { plan } from './planner.js';
import { HORIZON } from '../../corpus/analysis.js';
import { CELL, cellOf } from './traversal.js';

const GOAL_REPLAN = 1, SEE = 3, NEAR = 0.35, ARRIVE = 0.25, LINE = 1, CARROT = { least: 3, most: 8 };
// the feel, tunable as games tune their controllers: steer from 0 (direct: the plan keeps to the stick, is planned again
// often over a short reach, commits to a move late and may not turn far off the stick) to 1 (assisted: the best line
// through what is ahead, committed to early); parkour from 0 (moves only where going round is much longer) to 1 (any
// move on the way is taken). tuning(steer, parkour) gives the planner's and follower's numbers
export const tuning = (steer = 0.6, parkour = 0.5) => ({
  steer, parkour, bend: 3 * (1 - steer), turnAway: 0.5 + 0.7 * steer, commit: 1 + 1.5 * steer, reach: 1.2 + 0.8 * steer, replan: 0.12 + 0.13 * steer,
  flow: 0.5 * parkour, weight: 0.3 * (1 - parkour) ** 2 + 0.02,
});
const flat = (p) => [p[0], p[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1];

export function router(map, tune = tuning()) {
  let route = null, since = Infinity;
  // (past a point: within NEAR of it, or beyond it along its segment; past a ledge: beyond it along its move, and with it
  // the move's landing)
  const advance = (pos) => {
    const P = route.points;
    while (route.i < P.length - 1) {
      const p = P[route.i], at = flat(p.at), off = [pos[0] - at[0], pos[1] - at[1]];
      if (p.link ? dot(off, p.link.dir) > CELL / 2 : Math.hypot(...off) < NEAR || dot(off, [at[0] - P[route.i - 1].at[0], at[1] - P[route.i - 1].at[2]]) > 0) route.i += p.link && route.i < P.length - 2 ? 2 : 1; else break; // (a move's landing is reached when the move is: where it put the body is where it lands)
    }
  };
  const nextLink = () => route.points.slice(route.i).find((p) => p.link);
  // where the path puts the root at each HORIZON time at `speed`, from `pos` (world x, z from the root)
  const future = (pos, speed) => {
    const path = [pos, ...route.points.slice(route.i).map((p) => flat(p.at))];
    return HORIZON.map((t) => {
      let s = speed * t;
      for (let k = 1; k < path.length; k++) { const l = Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]); if (s <= l) { const w = l ? s / l : 0; return [path[k - 1][0] + (path[k][0] - path[k - 1][0]) * w - pos[0], path[k - 1][1] + (path[k][1] - path[k - 1][1]) * w - pos[1]]; } s -= l; }
      return [path.at(-1)[0] - pos[0], path.at(-1)[1] - pos[1]];
    });
  };
  return {
    get route() { return route; },
    reset() { route = null; since = Infinity; },
    // each frame, from the intent (its `goal` a place asked for once), the body and whether a move is playing (busy):
    // null when no plan steers, else { move (the asked velocity), link (the next move, once within SEE m), facing (square to that ledge, so a body stopped at it still turns to it), future (for the query), points }
    update(intent, body, dt, { walk, fastest, busy }) {
      const push = Math.hypot(...intent.move), pos = [body.position[0], body.position[2]], way = push > 0.1 ? intent.move.map((m) => m / push) : null;
      if (intent.goal) { route = { goal: intent.goal, points: null }; since = Infinity; }
      else if (route?.goal && push > 0.3) route = null; // (the stick takes back over)
      if (!route?.goal) route = intent.freerun && way ? route ?? { points: null } : null;
      if (!route) return null;
      const speed = route.goal ? (intent.freerun ? fastest : walk) : push; since += dt;
      const ahead = route.points && nextLink(), committed = busy || (ahead && Math.hypot(ahead.at[0] - pos[0], ahead.at[2] - pos[1]) < tune.commit && (!way || dot(way, ahead.link.dir) > 0));
      const due = route.goal ? since >= GOAL_REPLAN && route.reached !== false : since >= tune.replan; // (a goal is planned again each GOAL_REPLAN s, an unreachable one never: its search is the long one)
      if ((due && !committed) || route.freerun !== intent.freerun) {
        since = 0; const reach = Math.max(CARROT.least, Math.min(CARROT.most, speed * tune.reach)), goal = route.goal ?? [pos[0] + way[0] * reach, pos[1] + way[1] * reach];
        const p = plan(map, pos, goal, { freerun: intent.freerun, speed: Math.max(1, speed), flow: tune.flow, weight: tune.weight, crowd: intent.crowd ?? null, ...(route.goal ? { budget: 40000 } : { radius: reach + 2, along: way, bend: tune.bend }) }), first = p.points.find((q) => Math.hypot(q.at[0] - pos[0], q.at[2] - pos[1]) > 0.5);
        const away = way && first && Math.acos(Math.max(-1, Math.min(1, dot(way, [first.at[0] - pos[0], first.at[2] - pos[1]].map((v, _, a) => v / Math.hypot(...a)))))) > tune.turnAway;
        Object.assign(route, { points: away ? null : p.points, i: 1, freerun: intent.freerun, reached: p.reached, time: p.time, expanded: p.expanded });
      }
      if (!route.points || route.points.length < 2) return null;
      advance(pos);
      const target = route.points[route.i], at = flat(target.at), to = [at[0] - pos[0], at[1] - pos[1]], d = Math.hypot(...to), last = route.i === route.points.length - 1;
      if (last && d < ARRIVE) { if (route.goal) route = null; return { move: [0, 0], link: null, future: HORIZON.map(() => [0, 0]), points: [] }; }
      let aim = to;
      if (target.link) { const along = dot(to, target.link.dir); aim = [to[0] - target.link.dir[0] * Math.max(0, along - LINE), to[1] - target.link.dir[1] * Math.max(0, along - LINE)]; } // (onto the line square to the ledge, LINE m ahead)
      const l = Math.hypot(...aim) || 1, v = route.goal && last ? Math.min(speed, 0.4 + d * 1.5) : speed;
      const coming = nextLink(), seen = coming && Math.hypot(coming.at[0] - pos[0], coming.at[2] - pos[1]) < SEE ? coming.link : null; // (the move ahead is known from SEE m out, as a trace would see it, so the body runs into it rather than braking at it)
      return { move: aim.map((a) => a / l * v), link: seen, facing: target.link ? Math.atan2(...target.link.dir) : null, future: future(pos, v), points: route.points.slice(route.i - 1) };
    },
  };
}

// the traversal overlay: the labels within RANGE m of the body (each ledge's cell edge in its kind's colour, dimmed when
// no move fits it or markup forbids it, magenta when laid by hand; each mark sits just off the ledge on the side it is
// taken from: a climb's below the lip, a drop's on the top), and the plan (orange, a white mark across each move's ledge), as flat strips, rebuilt as the body moves or the
// plan changes
const RANGE = 8, COLOURS = { vault: [1, 0.85, 0.1], onto: [0.2, 0.9, 0.3], climb: [1, 0.5, 0.1], down: [0.2, 0.75, 1], gap: [0.6, 0.45, 1], blocked: [0.9, 0.15, 0.15] };
export function traversalOverlay(scene, mapOf) {
  let labels = null, path = null, at = null, shown = null;
  const material = Object.assign(new BABYLON.StandardMaterial('traversal', scene), { disableLighting: true, emissiveColor: new BABYLON.Color3(1, 1, 1), backFaceCulling: false });
  // (strips: [from, to, colour, width], each a flat quad lying across the ground, coloured per vertex)
  const strips = (name, list, old) => {
    old?.dispose(); if (!list.length) return null;
    const positions = [], colors = [], indices = [];
    for (const [a, b, c, w] of list) {
      const d = [b[0] - a[0], b[2] - a[2]], l = Math.hypot(...d) || 1, side = [-d[1] / l * w / 2, d[0] / l * w / 2], n = positions.length / 3;
      positions.push(a[0] - side[0], a[1], a[2] - side[1], a[0] + side[0], a[1], a[2] + side[1], b[0] + side[0], b[1], b[2] + side[1], b[0] - side[0], b[1], b[2] - side[1]);
      for (let k = 0; k < 4; k++) colors.push(...c, 1);
      indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    const m = new BABYLON.Mesh(name, scene); Object.assign(new BABYLON.VertexData(), { positions, colors, indices }).applyToMesh(m);
    Object.assign(m, { material, layerMask: 1, isPickable: false }); return m;
  };
  return (on, body, route) => {
    if (!on) { labels?.dispose(); path?.dispose(); labels = path = at = shown = null; return; }
    const p = body.position;
    if (!at || Math.hypot(p[0] - at[0], p[2] - at[2]) > 1) {
      at = [...p]; const list = [], [ci, cj] = cellOf(p[0], p[2]), n = Math.ceil(RANGE / CELL);
      for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) for (const l of mapOf().labels(i, j)) {
        const [x, y, z] = l.edge, side = [-l.dir[1] * CELL / 2, l.dir[0] * CELL / 2], back = 0.06, c = l.authored ? [1, 0.2, 0.9] : COLOURS[l.kind] ?? [1, 1, 1];
        const mid = [x - l.dir[0] * back, y + 0.02, z - l.dir[1] * back];
        list.push([[mid[0] - side[0], mid[1], mid[2] - side[1]], [mid[0] + side[0], mid[1], mid[2] + side[1]], l.usable || l.kind === 'blocked' ? c : c.map((v) => v * 0.3), 0.1]);
      }
      labels = strips('labels', list, labels);
    }
    const points = route?.points;
    if (points !== shown) {
      shown = points; const list = [], orange = [1, 0.5, 0.05], lift = (q) => [q.at[0], q.at[1] + 0.05, q.at[2]];
      (points ?? []).forEach((q, k) => { if (k) list.push([lift(points[k - 1]), lift(q), orange, 0.08]); if (q.link) list.push([[q.at[0] - q.link.dir[0] * 0.25, q.at[1] + 0.06, q.at[2] - q.link.dir[1] * 0.25], [q.at[0] + q.link.dir[0] * 0.25, q.at[1] + 0.06, q.at[2] + q.link.dir[1] * 0.25], [1, 1, 1], 0.3]); });
      path = strips('plan', list, path);
    }
  };
}
