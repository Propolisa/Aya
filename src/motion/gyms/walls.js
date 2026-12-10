// The walls and falls gym: drops from 2, 3 and 4 m towers run off (over 2.2 m landed in a roll), a run along a 4 m wall beside the way at a
// sprint, and a run at a 1.7 m wall too high for the climb's own moves (kicked off and climbed onto), each freerunning, each judged by the
// move it must play, where the body ends and how smoothly it moves.
import { z } from 'zod';
import { defineGenerator } from '../gym.js';

const box = (name, x, z, width, depth, height) => ({ name, x, z, width, depth, height, yaw: 0, tags: [] });
const FREERUN = { freerun: 1 }, SMOOTH = [{ id: 'jolt' }];
const TOWER = { x: 0, height: 3 }, TOWERS = [{ x: 60, height: 2, move: 'down' }, { x: 70, height: 4, move: 'roll' }], WALL = { x: 20, height: 3, length: 4 }, HIGH = { x: 40, height: 1.7 };

defineGenerator({
  name: 'walls', describe: 'Drops from 2, 3 and 4 m, rolled out of over 2.2 m, a run along a 4 m wall, a kick off a 1.7 m wall up onto it: the walls and falls test',
  settings: z.object({}),
  make: () => ({
    level: {
      start: [0, 0, 0],
      boxes: [box('tower', TOWER.x, 0, 4, 4, TOWER.height), box('wall', WALL.x + 0.95, 10, 0.4, WALL.length, WALL.height), box('high wall', HIGH.x, 8, 4, 3, HIGH.height), ...TOWERS.map((t) => box(`tower ${t.height} m`, t.x, 0, 4, 4, t.height))],
    },
    // (a roll takes 3 s: the drops' last leg lets it end standing)
    scenarios: [
      ...[{ ...TOWER, move: 'roll' }, ...TOWERS].map((t) => ({ id: `drop-${t.height}m`, name: `jog off a ${t.height} m tower, freerunning`, start: [t.x, t.height, -1], heading: 0, action: 'drop', legs: [[3, [0, 1.8], FREERUN], [3, [0, 0], FREERUN]],
        want: { moves: { [t.move]: 1 }, stands: true, base: [-0.05, 0.05] }, checks: SMOOTH })),
      { id: 'wall-run-4m', name: 'sprint along a 4 m wall on the right, freerunning', start: [WALL.x + 0.25, 0, 3], heading: 0, action: 'wall run', legs: [[3, [0, 6], FREERUN], [1, [0, 0], FREERUN]],
        want: { moves: { 'wall-run': 1 }, stands: true, base: [-0.05, 0.05] }, checks: SMOOTH },
      { id: 'wall-kick-1.7m', name: 'run at a 1.7 m wall, too high to climb, freerunning', start: [HIGH.x, 0, 0], heading: 0, action: 'wall kick', legs: [[3, [0, 5.5], FREERUN], [1.5, [0, 0], FREERUN]],
        want: { moves: { mantle: 1 }, base: [HIGH.height - 0.05, HIGH.height + 0.05] }, checks: SMOOTH },
    ],
  }),
});
