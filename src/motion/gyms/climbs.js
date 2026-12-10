// The climbs gym: walls taller than a mantle, 2 to 2.8 m high, run at square from a jog and a run, freerunning. Each
// must end standing on top, by one climb or a chain of moves through a hang, judged by where the body ends and how
// smoothly it moves.
import { z } from 'zod';
import { defineGenerator } from '../gym.js';

const box = (name, x, z, width, depth, height) => ({ name, x, z, width, depth, height, yaw: 0, tags: [] });
const FREERUN = { freerun: 1 }, SMOOTH = [{ id: 'jolt' }];
// (m: the walls' heights, their lanes apart along x, the run-up before each; m/s: the approach speeds)
const CLIMBS = { heights: [2, 2.2, 2.5, 2.8], lane: 6, runup: 8, depth: 10, speeds: [3.5, 5.5] };

defineGenerator({
  name: 'climbs', describe: 'Walls 2 to 2.8 m high run at from a jog and a run, freerunning: a climb or a chain through a hang onto the top',
  settings: z.object({}),
  make: () => {
    const lanes = CLIMBS.heights.flatMap((height) => CLIMBS.speeds.map((speed) => ({ height, speed }))).map((c, i) => ({ ...c, x: i * CLIMBS.lane }));
    return {
      level: { start: [0, 0, 0], boxes: lanes.map(({ height, x }) => box(`wall ${height} m`, x, CLIMBS.runup + CLIMBS.depth / 2, 4, CLIMBS.depth, height)) },
      scenarios: lanes.map(({ height, speed, x }) => ({
        id: `climb-${height}-${speed}`, name: `run at a ${height} m wall at ${speed} m/s, freerunning`, start: [x, 0, 0], heading: 0, action: 'climb',
        legs: [[CLIMBS.runup / speed + 2.5, [0, speed], FREERUN], [1.5, [0, 0], FREERUN]],
        want: { base: [height - 0.05, height + 0.05] }, checks: SMOOTH,
      })),
    };
  },
});
