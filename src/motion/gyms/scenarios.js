// The town's scenarios a player plays (the stick held a way, freerun or not, or a goal picked), each a tape (as the page
// replays it) and what
// must happen: shared by the course (course.mjs: moves and places) and the realism measures (realism.mjs).
const H = { N: 0, S: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 }, DIR = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] };
// (a run: the stick held `dir`, N, S, E or W or a unit [x, z], for n frames)
const run = (start, dir, n, o = {}) => { const v = o.speed ?? (o.freerun ? 3.5 : 1.3), way = DIR[dir] ?? dir; return { start: { position: start, heading: H[dir] ?? Math.atan2(...way) }, frames: Array.from({ length: n }, (_, i) => [1 / 30, { move: i < (o.stop ?? n) ? way.map((d) => d * v) : [0, 0], facing: o.facing === undefined ? null : H[o.facing], jump: i === o.tap || o.taps?.includes(i), up: false, down: false, freerun: !!o.freerun, sneak: !!o.sneak, use: i === o.use ? 1 : 0 }]) }; };
// a run in legs, each [frames, direction, speed (m/s; 0 lets go of the stick), freerun], freerunning past 5 m/s as a player sprints
const legs = (start, list) => ({ start: { position: start, heading: H[list[0][1]] }, frames: list.flatMap(([n, dir, v, free]) => run(start, dir, n, { speed: v, freerun: v > 5 || !!free, stop: v ? n : 0 }).frames) });
const tap = (tape, i, key = 'jump') => { tape.frames[i][1][key] = key === 'use' ? 1 : true; return tape; }; // (jump, or another key, pressed at frame i)
const go = (start, goal, n, freerun = false) => ({ start: { position: start, heading: 0 }, frames: Array.from({ length: n }, (_, i) => [1 / 30, { move: [0, 0], facing: null, jump: false, up: false, down: false, freerun, ...(i === 0 ? { goal } : {}) }]) });
// each: [tape, { moves: { kind: least count }, none: true (no traversal at all), row: a gait whose name starts so played,
// upright: the least the head may stand over the hips (m; a crouch asks less), stands: ends standing (feet under it), top:
// the least height the floor reaches (m, a climb's), base: [from, to], x / z: [from, to] }]
export const COURSE = {
  'staircase, walking': [run([0, 0, 7], 'N', 150), { base: [0.85, 0.95] }],
  'staircase, running up': [run([0, 0, 6], 'N', 90, { speed: 3 }), { base: [0.85, 0.95] }],
  'staircase, running down': [run([0, 0.9, 14], 'S', 90, { speed: 3 }), { base: [-0.05, 0.05] }],
  'ramp, walking': [run([8, 0, 1], 'N', 330), { none: true, base: [0.85, 0.95] }],
  'terrace ledge 0.9, freerun': [run([-6, 0, 6.5], 'N', 75, { freerun: true }), { moves: { onto: 1 }, base: [0.85, 3] }],
  'terrace ledge, walking stops': [run([-6, 0, 7], 'N', 120), { none: true, base: [-0.05, 0.05], z: [8, 10] }],
  'off the terrace, walking': [run([-6, 0.9, 11.2], 'S', 90, { stop: 60 }), { moves: { down: 1 }, base: [-0.05, 0.05] }],
  'crate then roof, freerun': [run([1, 0.9, 12.3], 'N', 110, { freerun: true }), { base: [2.85, 2.95] }],
  // (the owner's recording rec-20261125-131243: off the house roof onto the red roof 2.8 m below across 4 m, the stick let go in the air)
  'house roof onto the red roof, freerun': [run([2.17, 4.4, 17.98], [0.998, 0.061], 142, { freerun: true, speed: 6, stop: 82 }), { moves: { jump: 1 }, base: [1.55, 1.65] }],
  'off the shop roof, freerun': [run([-4, 2.9, 17], 'S', 60, { freerun: true }), { moves: { down: 1 }, base: [0.85, 0.95] }],
  'garden wall, freerun': [run([-7.5, 0, -3], 'W', 110, { freerun: true }), { moves: { climb: 1 }, x: [-30, -12] }],
  'through the gate, walking': [run([-8, 0, 1], 'W', 150), { none: true, x: [-30, -13] }],
  'bench, freerun': [run([-17, 0, -1], 'S', 60, { freerun: true }), { moves: { vault: 1 } }],
  'bench, walking stops': [run([-17, 0, -1.5], 'S', 90), { none: true, z: [-3.6, -2] }],
  'low wall, freerun': [run([-18, 0, -2], 'W', 60, { freerun: true }), { moves: { vault: 1 }, x: [-30, -21.2] }],
  'rails 0.6, 0.9, 1.0, freerun': [run([13, 0, -4], 'N', 170, { freerun: true }), { moves: { vault: 3 } }],
  'dock stairs, walking': [run([10.2, 0.9, 10], 'E', 120), { base: [1.15, 1.25] }],
  'dock 1.2, freerun': [run([17, 0, 5.5], 'N', 60, { freerun: true }), { base: [1.15, 1.25] }],
  'gaps from the dock, freerun': [run([17, 1.2, 9.2], 'N', 120, { freerun: true }), { moves: { jump: 1, onto: 1 }, base: [1.55, 1.65] }],
  'car, freerun': [run([5.5, -0.2, -8], 'S', 60, { freerun: true }), { base: [0.7, 0.85] }],
  'down the street, walking': [run([0, 0, -5], 'S', 450), { none: true, z: [-30, -20] }],
  'sit at the café': [run([-13.4, 0, 4], 'W', 90, { use: 3, stop: 2 }), { moves: { sit: 1 } }],
  'touch the intercom': [run([6.4, 0.9, 15], 'N', 150, { use: 3, stop: 0 }), { moves: { reach: 1 }, touched: 'intercom' }],
  'touch the parcel': [run([-15.2, 0, -0.7], 'N', 150, { use: 3, stop: 0 }), { moves: { reach: 1 }, touched: 'parcel' }],
  'walk up to the intercom and touch it': [run([5.6, 0.9, 14.9], 'N', 210, { use: 3, stop: 0 }), { moves: { reach: 1 }, touched: 'intercom' }],
  'walk up to a café chair and sit': [run([-13.2, 0, 4.8], 'W', 180, { use: 3, stop: 0 }), { moves: { sit: 1 }, x: [-14.4, -13.7], z: [3.7, 4.3] }],
  'pick up the crate, carry it, put it down': [{ start: { position: [3, 0, 4.9], heading: 0 }, frames: Array.from({ length: 330 }, (_, i) => [1 / 30, { move: i >= 110 && i < 190 ? [-1.2, 0] : [0, 0], facing: null, jump: false, up: false, down: false, freerun: false, use: i === 3 || i === 220 ? 1 : 0 }]) }, { moves: { pick: 1, put: 1 }, crate: [[-1.8, 1.6], [4.5, 6.5]] }],
  'touch the hook': [run([14.2, 0, 7.5], 'N', 150, { use: 3, stop: 0 }), { moves: { reach: 1 }, touched: 'hook' }],
  'sit on a bench': [run([-17, 0, 8.6], 'S', 120, { use: 3, stop: 0 }), { moves: { sit: 1 } }],
  'sit on a planter from standing': [run([-13, 0, -3.5], 'S', 90, { use: 3, stop: 0 }), { moves: { sit: 1 } }],
  'sit on a planter, stand up': [{ ...run([-13, 0, -3.5], 'S', 150, { use: 3, stop: 1 }), frames: [...run([-13, 0, -3.5], 'S', 90, { use: 3, stop: 1 }).frames, ...run([0, 0, 0], 'N', 60).frames] }, { moves: { sit: 1, stand: 1 } }],
  'jump standing, three times': [run([0, 0, 0], 'N', 160, { taps: [10, 60, 110], stop: 0 }), { moves: { jump: 3 } }],
  'jump walking, twice': [run([0, 0, -2], 'S', 120, { taps: [20, 75] }), { moves: { jump: 2 } }],
  'jump running, twice': [run([-1, 0, -4], 'S', 90, { taps: [25, 60], speed: 3 }), { moves: { jump: 2 }, keepSpeed: 0.75 }],
  'jump freerunning, twice': [run([1, 0, -6], 'S', 130, { taps: [25, 95], freerun: true }), { moves: { jump: 2 }, keepSpeed: 0.75 }],
  'running past a bench jumps, not sits': [run([-20, 0, 8.7], 'E', 60, { tap: 20, speed: 3 }), { moves: { jump: 1 } }],
  'goal: shop roof, freerun': [go([0, 0, 5], [-4, 19], 600, true), { base: [2.85, 2.95] }],
  'goal: shop roof, walking (out of reach)': [go([0, 0, 5], [-4, 19], 450), { base: [0.85, 0.95] }],
  'goal: courtyard, walking (the gate)': [go([0, 0, 0], [-17, -2], 600), { none: true, x: [-18, -16] }],
  'goal: dock top, walking (its stairs)': [go([0, 0, 0], [17, 10.5], 750), { base: [1.15, 1.25] }],
  'goal: block top, freerun': [go([15, -0.2, -8.5], [15, -5], 200, true), { moves: { climb: 1 }, base: [1.95, 2.05] }],
  'goal: high roof across the gaps, freerun': [go([17, 0, 5], [17, 20], 400, true), { base: [1.55, 1.65] }],
  'goal: lower square, walking': [go([0, 0, 0], [0, -30], 900), { base: [-1.8, -1.7] }],
  'goal: out the south gate to the bridge, walking': [go([0, 0, -30], [0, -66], 1500), { none: true, z: [-68, -62] }],
  'along the garden wall, balancing': [run([-11, 1.8, 3], 'N', 150, { speed: 1 }), { none: true, base: [1.75, 1.85], x: [-11.1, -10.9], row: 'Generated balance' }],
  'sneaking across the plaza': [run([-2, 0, -4], 'N', 150, { speed: 1, sneak: true }), { none: true, row: 'Generated sneak', upright: 0 }],
  'jumping while sneaking': [run([-2, 0, -4], 'N', 90, { speed: 1, sneak: true, tap: 45 }), { moves: { jump: 1 }, upright: 0 }],
  'freerunning crouched into the low wall': [run([-18, 0, -2], 'W', 60, { freerun: true, sneak: true }), { moves: { vault: 1 }, x: [-30, -21.2], upright: 0 }],
  'running 3 m/s down the street': [run([0, 0, -6], 'S', 180, { speed: 3 }), { none: true }],
  'running 5 m/s down the street': [run([0, 0, -6], 'S', 150, { speed: 5 }), { none: true }],
  'freerunning 5 m/s down the street': [run([0, 0, -6], 'S', 150, { freerun: true, speed: 5 }), { none: true }],
  'sprinting flat out down the street': [run([0, 0, -6], 'S', 150, { freerun: true, speed: 9 }), { none: true }],
  'from a jog to a sprint and back': [legs([0, 0, -6], [[45, 'S', 3], [60, 'S', 9], [60, 'S', 3]]), { none: true }],
  'stopping from a sprint': [legs([0, 0, -6], [[60, 'S', 9], [120, 'S', 0]]), { none: true, stands: true }],
  'jumping during a stop': [tap(legs([0, 0, -6], [[45, 'S', 3], [70, 'S', 0]]), 65), { moves: { jump: 1 }, stands: true }],
  'pressing use during a stop, nothing to use': [tap(legs([0, 0, -6], [[45, 'S', 3], [70, 'S', 0]]), 65, 'use'), { none: true, stands: true }],
  'climbing the tree, letting go': [tap(legs([9.5, 0, -21.6], [[150, 'S', 1, true], [40, 'S', 0], [60, 'S', 0]]), 190), { stands: true, top: 0 }],
  'strafing right, facing north': [run([-2, 0, 2], 'E', 120, { facing: 'N' }), { none: true }],
  'walking backward, facing north': [run([0, 0, 4], 'S', 120, { facing: 'N' }), { none: true }],
  'stopping at the foot of the stairs, coming down': [legs([1, 0.9, 13.5], [[85, 'S', 1.3], [90, 'S', 0]]), { none: true, stands: true }],
  'cutting right at a run': [legs([0, 0, 2], [[45, 'S', 4], [50, 'W', 4]]), { none: true }],
  'cutting left at a sprint': [legs([0, 0, -6], [[75, 'S', 7], [45, 'E', 7]]), { none: true }],
  // (the stick wins: back north of where it turned, by a recorded turn or the gait's own)
  'turning back at a run': [legs([0, 0, -6], [[50, 'S', 5], [60, 'N', 5]]), { z: [-6, 2] }],
  'wading into the lake': [run([44, -2, -45], 'E', 240), { none: true, base: [-4.25, -3.9] }],
};
