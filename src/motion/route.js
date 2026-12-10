// A walk around what stands in the way, as game navigation plans one: the ground about the walk sampled as a grid, its
// rises and drops over STEP solid, each cell's clearance from them found, A* over the cells with clearance under BODY
// shut and those under ROOM dearer the nearer they come (a costmap's inflation), then the cells pulled taut wherever
// that keeps as much clearance. Followed by pure pursuit: walked toward a point LOOK m on along it, so corners round off.
// (ROUTE: m a cell, m about the walk sampled, the clearance the body needs and the one it keeps when it can, the cost of
// a cell at the body's clearance against an open one, m looked ahead along the route)
import { STEP } from './synth.js';

const ROUTE = { cell: 0.05, margin: 0.8, body: 0.15, room: 0.3, dear: 4, look: 0.4 };
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

// the grid about a walk from a to b: each cell's clearance (m to the nearest cell whose ground rises or falls over STEP
// from `floor`), with its frame
function clearances(ground, a, b, floor) {
  const { cell, margin, room } = ROUTE, x0 = Math.min(a[0], b[0]) - margin, z0 = Math.min(a[1], b[1]) - margin;
  const nx = Math.ceil((Math.abs(a[0] - b[0]) + 2 * margin) / cell) + 1, nz = Math.ceil((Math.abs(a[1] - b[1]) + 2 * margin) / cell) + 1;
  const clear = new Float64Array(nx * nz).fill(room), reach = Math.ceil(room / cell);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (Math.abs(ground(x0 + i * cell, z0 + j * cell) - floor) <= STEP) continue;
    for (let di = -reach; di <= reach; di++) for (let dj = -reach; dj <= reach; dj++) {
      const u = i + di, v = j + dj; if (u < 0 || v < 0 || u >= nx || v >= nz) continue;
      clear[u * nz + v] = Math.min(clear[u * nz + v], Math.hypot(di, dj) * cell);
    }
  }
  const index = ([x, z]) => Math.max(0, Math.min(nx - 1, Math.round((x - x0) / cell))) * nz + Math.max(0, Math.min(nz - 1, Math.round((z - z0) / cell)));
  return { clear, nx, nz, index, at: (k) => [x0 + Math.floor(k / nz) * cell, z0 + (k % nz) * cell], of: (p) => clear[index(p)] };
}

// the least clearance along a straight walk from p to q
function leastAlong(grid, p, q) {
  const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / (ROUTE.cell / 2)));
  let least = Infinity;
  for (let k = 0; k <= n; k++) least = Math.min(least, grid.of([p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n]));
  return least;
}

// A* from cell `start` to `end`: the cells walked, or null; the start and end cells are open whatever their clearance
function search(grid, start, end) {
  const { clear, nz, nx } = grid, { body, room, dear, cell } = ROUTE, cost = new Float64Array(clear.length).fill(Infinity), came = new Int32Array(clear.length).fill(-1);
  const [ex, ez] = [Math.floor(end / nz), end % nz], guess = (k) => Math.hypot(Math.floor(k / nz) - ex, (k % nz) - ez) * cell;
  const penalty = (k) => 1 + dear * Math.max(0, (room - clear[k]) / (room - body));
  const open = [[guess(start), start]]; cost[start] = 0;
  while (open.length) {
    let best = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[best][0]) best = k;
    const [f, k] = open[best]; open[best] = open[open.length - 1]; open.pop();
    if (k === end) break;
    if (f > cost[k] + guess(k) + 1e-9) continue;
    const i = Math.floor(k / nz), j = k % nz;
    for (const [di, dj] of NEIGHBOURS) {
      const u = i + di, v = j + dj, n = u * nz + v; if (u < 0 || v < 0 || u >= nx || v >= nz || (clear[n] < body && n !== end)) continue;
      const c = cost[k] + Math.hypot(di, dj) * cell * penalty(n);
      if (c < cost[n]) { cost[n] = c; came[n] = k; open.push([c + guess(n), n]); }
    }
  }
  if (cost[end] === Infinity) return null;
  const cells = []; for (let k = end; k >= 0; k = came[k]) cells.unshift(k);
  return cells;
}

// the way from a to b ([x, z]) around what rises or falls more than STEP from `floor`: its points after a, b last; [b]
// alone when the straight walk keeps the room, or no way is found
export function routeAround(ground, a, b, floor) {
  const grid = clearances(ground, a, b, floor), straight = [b];
  if (leastAlong(grid, a, b) >= Math.min(ROUTE.room, grid.of(a), grid.of(b))) return straight;
  const cells = search(grid, grid.index(a), grid.index(b)); if (!cells) return straight;
  const points = [a, ...cells.slice(1, -1).map(grid.at), b], taut = [a];
  // (pulled taut: from each point kept, on to the furthest one whose straight walk keeps the least clearance between)
  for (let i = 0; i < points.length - 1;) {
    let least = Infinity, next = i + 1;
    for (let j = i + 1; j < points.length; j++) { least = Math.min(least, grid.of(points[j])); if (leastAlong(grid, taut.at(-1), points[j]) >= Math.min(least, ROUTE.room) - 1e-9) next = j; }
    taut.push(points[next]); i = next;
  }
  return taut.slice(1);
}

// walking straight from `at` to `to` ([x, z]): the way (unit [x, z]) and the length left
export const straightTo = (at, to) => { const d = [to[0] - at[0], to[1] - at[1]], l = Math.hypot(...d); return { way: d.map((v) => v / l), left: l }; };
const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];

// following a route ({ points: from its start on, done: the legs passed }) from `at` ([x, z]): the way toward the point
// LOOK m on from the nearest point on its legs, and the length left from there
export function pursue(route, at) {
  const { points } = route;
  let near = null;
  for (let k = route.done; k < points.length - 1; k++) {
    const [p, q] = [points[k], points[k + 1]], d = [q[0] - p[0], q[1] - p[1]], t = Math.max(0, Math.min(1, ((at[0] - p[0]) * d[0] + (at[1] - p[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1e-9)));
    const on = lerp(p, q, t), off = Math.hypot(at[0] - on[0], at[1] - on[1]);
    if (!near || off < near.off - 1e-6) near = { k, on, off };
  }
  route.done = near.k;
  const rest = [near.on, ...points.slice(near.k + 1)];
  let left = 0, carrot = rest.at(-1);
  for (let k = 1; k < rest.length; k++) {
    const l = Math.hypot(rest[k][0] - rest[k - 1][0], rest[k][1] - rest[k - 1][1]);
    if (left < ROUTE.look && left + l >= ROUTE.look) carrot = lerp(rest[k - 1], rest[k], (ROUTE.look - left) / l);
    left += l;
  }
  return { way: straightTo(at, carrot).way, left };
}
