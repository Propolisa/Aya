// The traversal planner (navigation.md Planning): A* over the traversal map's cells and its links, as game navigation
// plans over a navmesh and its off-mesh links. A walk between cells costs its time at the asked speed (more up a grade,
// and beside an edge, so paths keep off ledges as people do); a link costs the time its move takes beyond walking the
// same ground, weighted by the mode: freerunning takes the parkour line (a move costs a tenth of its time, less a flow
// bonus, so going over beats going round), walking takes only steps up to AUTO_STEP and drops,
// reluctantly. The cells found are pulled taut into straight runs (string pulling), and each move is approached square
// to its ledge from APPROACH m out, as traversal systems align the body before a move; the moves then land where their
// links say (events.js motion warping). Asked for an unreachable goal, it returns the way to the nearest reachable cell;
// the search stops after `budget` cells and keeps within `radius` m of the start.
import { AUTO_STEP, STEP } from '../synth.js';
import { CELL, cellOf, centre, keyOf, ofKey, square } from './traversal.js';

const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const MOVE_TIME = { vault: 0.7, onto: 0.8, climb: 1.3, down: 0.6, gap: 0.9 }, PER_M = { vault: 0, onto: 0.2, climb: 0.3, down: 0.25, gap: 0.1 }; // (s, s per m of height)
const MODES = { freerun: { weight: 0.1, flow: 0.25, beside: 0.01, flight: 0.01, takes: () => true }, walk: { weight: 1.5, flow: 0, beside: 0.08, flight: 0.5, takes: (l) => l.kind === 'down' || (l.kind === 'onto' && l.height <= AUTO_STEP) } };
const GRADE = 0.5, APPROACH = 0.9; // (s per m of rise per m; m)

// a binary heap of [cost, key]
const heap = () => {
  const a = [];
  return {
    get size() { return a.length; },
    push(x) { a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } },
    pop() { const top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; },
  };
};

// the plan from (x, z) to `goal` ([x, z]) over `map`: { points: [{ at: [x, y, z], link }], time, reached, expanded }
// (along: the stick's way, [x, z] unit, and bend: how much going off it costs, a step's time times 1 + bend (1 - cos)
// of its angle off the way (a direct character keeps to the stick, an assisted one takes the best line); flow and
// weight: the freerun mode's, in place of its own (how eagerly moves are taken))
// (crowd(x, z): s a metre walked there costs more, the others standing about it: crowd.js crowdCost)
export function plan(map, from, goal, { freerun = false, speed = 3, budget = 8000, radius = Infinity, along = null, bend = 0, flow = null, weight = null, crowd = null } = {}) {
  const base = MODES[freerun ? 'freerun' : 'walk'], mode = freerun ? { ...base, flow: flow ?? base.flow, weight: weight ?? base.weight } : base, off = (dx, dz) => (along && bend ? 1 + bend * (1 - (dx * along[0] + dz * along[1]) / (Math.hypot(dx, dz) || 1)) : 1), start = keyOf(...cellOf(...from)), end = keyOf(...cellOf(...goal)), [gx, gz] = goal;
  const guess = (k) => { const [x, z] = centre(...ofKey(k)); return Math.hypot(x - gx, z - gz) / speed; };
  const cost = new Map([[start, 0]]), came = new Map(), open = heap(); open.push([guess(start), start]);
  let best = start, bestGuess = guess(start), expanded = 0;
  while (open.size && expanded < budget) {
    const [f, k] = open.pop(), g = cost.get(k); if (f > g + guess(k) + 1e-9) continue; expanded++;
    if (k === end) { best = k; break; }
    const h = guess(k); if (h < bestGuess) { best = k; bestGuess = h; }
    const [i, j] = ofKey(k), here = map.height(i, j), labels = map.labels(i, j), beside = (labels.length ? mode.beside : 0) + (flightSide(map, i, j) ? mode.flight : 0); // (s a cell beside an edge or a flight's side costs: walking keeps off ledges and to a flight's middle, freerunning runs along them)
    const relax = (n, c, link) => { const v = g + c, [x, z] = centre(...ofKey(n)); if (Math.hypot(x - from[0], z - from[1]) > radius) return; if (v < (cost.get(n) ?? Infinity)) { cost.set(n, v); came.set(n, [k, link]); open.push([v + guess(n), n]); } };
    for (const [di, dj] of NEIGHBOURS) if (map.walkable(i, j, di, dj)) { const d = Math.hypot(di, dj) * CELL, n = keyOf(i + di, j + dj); relax(n, d / speed * off(di, dj) + Math.max(0, map.height(i + di, j + dj) - here) * GRADE + beside + (crowd ? crowd(...centre(i + di, j + dj)) * d : 0), null); }
    for (const l of labels) if (l.usable && mode.takes(l)) {
      const [a, b] = ofKey(l.to), d = Math.hypot(a - i, b - j) * CELL;
      relax(l.to, Math.max(0.5 * d / speed, d / speed - mode.flow) * off(...l.dir) + mode.weight * Math.max(0.05, MOVE_TIME[l.kind] + PER_M[l.kind] * Math.abs(l.height) - d / speed), l);
    }
  }
  const steps = []; for (let k = best; k !== undefined; k = came.get(k)?.[0]) steps.unshift({ key: k, link: came.get(k)?.[1] ?? null });
  return { points: taut(map, from, steps), time: cost.get(best), reached: best === end, expanded };
}

// whether cell (i, j) lies along a flight of stairs' side, or a cell from it: a riser beside it is met aslant
const aslant = (map, i, j) => NEIGHBOURS.slice(0, 4).some(([di, dj]) => !square(map.height, i, j, di, dj));
const flightSide = (map, i, j) => aslant(map, i, j) || NEIGHBOURS.some(([di, dj]) => aslant(map, i + di, j + dj));
// whether a straight walk from a to b ([x, z]) keeps to ground walked between (no rise or fall over STEP per half cell,
// each riser crossed square)
function clear(map, a, b) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(l / (CELL / 2)); let prev = map.height(...cellOf(...a)), was = cellOf(...a);
  for (let s = 1; s <= n; s++) {
    const x = a[0] + (b[0] - a[0]) * s / n, z = a[1] + (b[1] - a[1]) * s / n, h = map.height(...cellOf(x, z)), [i, j] = cellOf(x, z);
    if (Math.abs(h - prev) > STEP || ((i !== was[0] || j !== was[1]) && !square(map.height, ...was, Math.sign(i - was[0]), Math.sign(j - was[1]))) || (s < n && (map.labels(...cellOf(x, z)).some((lab) => lab.kind !== 'down' && lab.height > STEP) || flightSide(map, i, j)))) return false; // (a straight run keeps a cell off a face and a flight's side)
    prev = h; was = [i, j];
  }
  return true;
}
// the cells as points: each walked run pulled taut, each move entered from its approach point
function taut(map, from, steps) {
  const out = [], at = (x, z) => [x, map.height(...cellOf(x, z)), z];
  let run = [[from[0], from[1]]];
  const flush = (end) => {
    if (end) run.push(end);
    let a = 0; const kept = [run[0]];
    while (a < run.length - 1) { let b = run.length - 1; while (b > a + 1 && !clear(map, run[a], run[b])) b--; kept.push(run[b]); a = b; }
    for (const p of kept.slice(out.length ? 1 : 0)) out.push({ at: at(...p) });
  };
  for (let s = 1; s < steps.length; s++) {
    const { key, link } = steps[s], c = centre(...ofKey(key));
    if (!link) { run.push(c); continue; }
    const [ex, , ez] = link.edge, back = Math.min(APPROACH, (ex - run[0][0]) * link.dir[0] + (ez - run[0][1]) * link.dir[1]), approach = [ex - link.dir[0] * back, ez - link.dir[1] * back], level = back > 0.3 && Math.abs(map.height(...cellOf(...approach)) - map.height(...ofKey(link.from))) <= STEP;
    flush(level && clear(map, approach, [ex - link.dir[0] * CELL, ez - link.dir[1] * CELL]) ? approach : null);
    out.push({ at: [...link.edge], link }, { at: at(...c) }); run = [c];
  }
  if (run.length > 1) flush(null);
  if (!out.length) out.push({ at: at(...from) });
  return out;
}
