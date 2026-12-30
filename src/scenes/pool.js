// The pool: a wide, deep basin of still water for swimmers, its floor DEPTH under the surface, walls round it, a course
// of rings through its west half and open water east of it. Each ring stands at its own depth and angle and asks to be
// swum through one way, at a speed (m/s) and with the back turned one way (roll: 0 up, PI down; none: as it swims).
const DEPTH = 5, X = [-30, 70], Z = [-25, 25], PI = Math.PI;
const inside = (x, z) => x >= X[0] && x <= X[1] && z >= Z[0] && z <= Z[1];
const floor = (x, z) => (inside(x, z) ? -DEPTH : 0);
const water = { name: 'pool', level: () => 0, contains: inside };
// (pale tiles, a dark lane line every LANE m, stone round it)
const LANE = 2.5, tiles = (x, z) => (!inside(x, z) ? [0.7, 0.68, 0.62] : Math.abs(((z % LANE) + LANE) % LANE - LANE / 2) < 0.12 ? [0.08, 0.2, 0.38] : [0.62, 0.82, 0.86]);
const unit = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
export const POOL_COURSE = [
  { name: 'sprint ring', at: [-20, -1.8, 0], through: [1, 0, 0], radius: 0.9, speed: 1.57, roll: null },
  { name: 'dive ring', at: [-12, -3, 3], through: [0, -1, 0], radius: 0.9, speed: 0.6, roll: null },
  { name: 'upside-down ring', at: [-4, -3.2, 8], through: [1, 0, 1], radius: 0.9, speed: 0.9, roll: PI },
  { name: 'rising ring, on the side', at: [5, -2.4, 4], through: [1, 1, -1], radius: 0.9, speed: 1.2, roll: PI / 2 },
  { name: 'slow upside-down ring', at: [10, -1.6, -6], through: [0, 0, -1], radius: 0.9, speed: 0.4, roll: PI },
  { name: 'chimney', at: [2, -1.8, -13], through: [0, 1, 0], radius: 0.9, speed: 0.8, roll: null },
  { name: 'goal', at: [24, -2, 0], through: [1, 0, 0], radius: 1.5, speed: 1.57, roll: null },
].map((r) => ({ ...r, through: unit(r.through) }));
export const POOL_START = [-26, -DEPTH, 0];
// (the middle of the open water)
export const POOL_OPEN = [45, -DEPTH, 0];
// a ring's two axes square to the way through it, and its points round its centre
export function ringAxes(through) {
  const u = unit(Math.abs(through[1]) > 0.9 ? [1, 0, 0] : [through[2], 0, -through[0]]);
  return [u, [through[1] * u[2] - through[2] * u[1], through[2] * u[0] - through[0] * u[2], through[0] * u[1] - through[1] * u[0]]];
}
export function ringPoints({ at, through, radius }, n = 32) {
  const [u, v] = ringAxes(through);
  return Array.from({ length: n }, (_, k) => { const a = (2 * PI * k) / n; return at.map((c, i) => c + radius * (u[i] * Math.cos(a) + v[i] * Math.sin(a))); });
}

export const pool = {
  id: 'pool', name: 'Pool', describe: 'A wide, deep pool with a course of rings to swim through at every angle', look: 'outdoors',
  extent: X[1] + 10, start: POOL_START, terrain: floor, color: tiles, cell: () => 0.5, water: [water],
  build({ decor }) {
    for (const r of POOL_COURSE) decor({ shape: 'ring', points: ringPoints(r), radius: 0.06, look: r.name === 'goal' ? 'touch' : 'plaster' });
  },
};
