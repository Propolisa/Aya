// The traversal kinds, pure, so the traversal map and the planner load anywhere (Node too): the traversal an obstacle
// (world.js obstacleAhead) calls for, from its shape alone, as traversal games classify it: nothing (a step or less), a
// vault (low and thin), onto (low and deep), a climb (up to a reach above the head), or blocked; a jump across a gap
// (kind 'gap'): a recorded jump, step up or drop by its change of height, whose flight carries it GAP_LAND past the gap
// (box.gap m from take-off to the far face), taking off GAP_TAKEOFF short of the lip; how far an event's flight carries
// the body forward (m)
import { SAMPLES } from '../../corpus/analysis.js';
import { STEP } from '../synth.js';

export const TRAVERSAL = { low: 1.2, thin: 0.6, reach: 2.2 }; // (m)
export function traversal({ height, depth }) {
  if (height <= STEP) return null;
  return height <= TRAVERSAL.low ? (depth <= TRAVERSAL.thin ? 'vault' : 'onto') : height <= TRAVERSAL.reach ? 'climb' : 'blocked';
}
export const GAP_LAND = 0.6, GAP_TAKEOFF = 0.3;
export const travelOf = (e) => (e.travel ??= e.curves.slice(SAMPLES, 2 * SAMPLES).reduce((a, x) => a + x[0] * e.flight / SAMPLES, 0));
