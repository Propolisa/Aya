// The interactions gym: the town's café, terrace, dock and plaza where the old course plays its everyday scenarios (at
// the town's own places, so its tapes play unchanged), a row of seats at the heights asked, a crate to carry and a pool
// to wade into. Every runtime plays the same level and tapes.
import { z } from 'zod';
import { defineGenerator } from '../gym.js';

const H = { N: 0, S: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 }, DIR = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] }, FPS = 30;
// an old course tape (src/motion/gyms/scenarios.js run) as a scenario: `n` frames pushing `dir` (until `stop`), its taps
function run(id, name, start, dir, n, { speed = 1.3, stop = n, use, tap, style = {}, then = [] } = {}, want = {}) {
  const push = DIR[dir].map((d) => d * speed), legs = [[stop / FPS, push, style], ...(n > stop ? [[(n - stop) / FPS, [0, 0], style]] : []), ...then];
  const taps = [...(use === undefined ? [] : [[use / FPS, 'use']]), ...(tap === undefined ? [] : [[tap / FPS, 'jump']])];
  return { id, name, start, heading: H[dir], legs: legs.filter(([s]) => s > 0), taps, want };
}

const box = (name, x, z, width, depth, height, tags) => ({ name, x, z, width, depth, height, yaw: 0, tags });
// the town's places these scenarios play at (scenes/town/town.js)
const TOWN = [
  ...[[-15, 4], [-15, 0], [-19, 4], [-19, 0]].map(([x, z], i) => box(`table ${i + 1}`, x, z, 0.7, 0.7, 0.75, ['table'])),
  box('bench north', -17, 8, 2, 0.4, 0.45, ['bench']), box('bench south', -17, -4, 2, 0.4, 0.45, ['bench']),
  box('planter east', -13, -4.5, 1.2, 1.2, 0.5, ['planter']), box('planter west', -21.5, 7.5, 1.2, 1.2, 0.5, ['planter']),
  box('garden wall south', -11, -3, 0.3, 6, 1.8, ['wall']), box('garden wall north', -11, 6, 0.3, 8, 1.8, ['wall']),
  box('terrace', 0, 16.9, 20, 10.2, 0.9, ['terrace']), box('terrace west', -6.5, 10.9, 7, 1.8, 0.9, ['terrace']), box('terrace east', 6.5, 10.9, 7, 1.8, 0.9, ['terrace']),
  box('house', 6, 19, 8, 6, 4.4, ['house']), box('dock', 17, 10.5, 8, 4, 1.2, ['dock']),
];
const CHAIRS = [[-15, 4], [-15, 0], [-19, 4], [-19, 0]].flatMap(([x, z]) => [{ x: x + 1, z, yaw: -Math.PI / 2 }, { x: x - 1, z, yaw: Math.PI / 2 }]);
const TOUCHES = [{ name: 'intercom', x: 6.6, y: 2.25, z: 15.97 }, { name: 'parcel', x: -15, y: 0.82, z: 0.25 }, { name: 'hook', x: 14.2, y: 1.95, z: 8.47 }];

export const INTERACTIONS = { seats: [0.35, 0.45, 0.55], crate: [0.7, 0.4, 0.45], pool: { depth: 2.5, level: -0.2 } };
const Settings = z.object({
  seats: z.array(z.number().positive()).default(INTERACTIONS.seats).meta({ description: 'Heights of the row of seats, m, each sat on and stood up from' }),
  crate: z.tuple([z.number(), z.number(), z.number()]).default(INTERACTIONS.crate).meta({ description: 'The crate\'s width, height and depth, m' }),
  pool: z.object({ depth: z.number().positive(), level: z.number() }).default(INTERACTIONS.pool).meta({ description: 'The pool\'s depth and its water\'s level, m' }),
});

// (the row of seats: SEATS.x the first's centre, m between them, and the sitter's start north of each)
const SEATS = { x: 30, z: 0, gap: 3, ahead: 0.65 }, POOL = { x: 50.5, z: -45, radius: 3, bank: 4 };
const seatRow = (heights) => heights.map((h, i) => ({ h, x: SEATS.x + i * SEATS.gap }));

defineGenerator({
  name: 'interactions', describe: 'Sitting, touching, carrying, sneaking and wading: the town\'s everyday scenarios and a row of seats at several heights', settings: Settings,
  make: ({ seats, crate, pool }) => {
    const level = {
      start: [-13.4, 0, 4],
      boxes: [...TOWN, ...seatRow(seats).map(({ h, x }) => box(`seat ${h}`, x, SEATS.z, 1.2, 0.5, h, ['seat']))],
      chairs: CHAIRS, touches: TOUCHES, items: [{ name: 'crate', item: 'crate', x: 3, z: 6, yaw: 0, size: crate }],
      water: [{ name: 'pool', ...POOL, ...pool }],
    };
    const standUp = [[2, [0, 1.3], {}]], carried = (pool.level - 1.25).toFixed(2);
    const scenarios = [
      run('sit-cafe', 'sit at the café', [-13.4, 0, 4], 'W', 90, { use: 3, stop: 2 }, { moves: { sit: 1 } }),
      run('sit-cafe-walk', 'walk up to a café chair and sit', [-13.2, 0, 4.8], 'W', 180, { use: 3, stop: 0 }, { moves: { sit: 1 }, x: [-14.4, -13.7], z: [3.7, 4.3] }),
      run('sit-bench', 'sit on a bench', [-17, 0, 8.6], 'S', 120, { use: 3, stop: 0 }, { moves: { sit: 1 } }),
      run('sit-planter', 'sit on a planter from standing', [-13, 0, -3.5], 'S', 90, { use: 3, stop: 0 }, { moves: { sit: 1 } }),
      run('sit-planter-stand', 'sit on a planter, stand up', [-13, 0, -3.5], 'S', 90, { use: 3, stop: 1, then: standUp }, { moves: { sit: 1, stand: 1 } }),
      ...seatRow(seats).map(({ h, x }) => run(`seat-${h}`, `sit on a ${h} m seat, stand up`, [x, 0, SEATS.z + 0.25 + SEATS.ahead], 'S', 90, { use: 3, stop: 0, then: standUp }, { moves: { sit: 1, stand: 1 } })),
      run('bench-jump', 'running past a bench jumps, not sits', [-20, 0, 8.7], 'E', 60, { tap: 20, speed: 3 }, { moves: { jump: 1 } }),
      run('touch-intercom', 'touch the intercom', [6.4, 0.9, 15], 'N', 150, { use: 3, stop: 0 }, { moves: { reach: 1 }, touched: 'intercom' }),
      run('touch-parcel', 'touch the parcel', [-15.2, 0, -0.7], 'N', 150, { use: 3, stop: 0 }, { moves: { reach: 1 }, touched: 'parcel' }),
      run('touch-intercom-walk', 'walk up to the intercom and touch it', [5.6, 0.9, 14.9], 'N', 210, { use: 3, stop: 0 }, { moves: { reach: 1 }, touched: 'intercom' }),
      run('touch-hook', 'touch the hook', [14.2, 0, 7.5], 'N', 150, { use: 3, stop: 0 }, { moves: { reach: 1 }, touched: 'hook' }),
      { id: 'crate', name: 'pick up the crate, carry it, put it down', start: [3, 0, 4.9], heading: 0, legs: [[110 / FPS, [0, 0], {}], [80 / FPS, [-1.2, 0], {}], [140 / FPS, [0, 0], {}]], taps: [[3 / FPS, 'use'], [220 / FPS, 'use']], want: { moves: { pick: 1, put: 1 }, crate: [[-1.8, 1.6], [4.5, 6.5]] } },
      run('sneak', 'sneaking across the plaza', [-2, 0, -4], 'N', 150, { speed: 1, style: { sneak: 1 } }, { none: true, row: 'Generated sneak', upright: 0 }),
      run('sneak-jump', 'jumping while sneaking', [-2, 0, -4], 'N', 90, { speed: 1, style: { sneak: 1 }, tap: 45 }, { moves: { jump: 1 }, upright: 0 }),
      run('use-nothing', 'pressing use during a stop, nothing to use', [0, 0, -6], 'S', 115, { speed: 3, stop: 45, use: 65 }, { none: true, stands: true }),
      run('wade', 'wading into the pool', [POOL.x - 6.5, 0, POOL.z], 'E', 240, {}, { none: true, base: [+(carried - 0.15).toFixed(2), +(+carried + 0.15).toFixed(2)] }),
    ];
    return { level, scenarios };
  },
});
