// What a geometry stack's simulations do as the Timeline is shown while paused: played on (a Recording or a branch shown
// a short step later on the same branch) they simulate that step, as Blender's do stepping forward; shown at another
// time (a scrub or a jump in its history), each simulated entry starts afresh from its skinned pose there and settles
// WARM s on the pose shown. Nothing of it is kept as it plays: on every device the same rule, and a Recording replays
// from its start.
import { restartCloth } from './cloth/solver.js';

const WARM = 0.25, FRAME = 1 / 60, PLAYED = 0.25;

// the frames of FRAME s to settle on before this one, for a frame of dt s shown at clock ({ time, branch } of the
// Timeline; none, as it is); g.played the step it simulates, played on while paused (0 otherwise)
export function rewound(g, clock, dt) {
  g.played = 0;
  if (!clock) return 0;
  const was = g.shown;
  g.shown = clock;
  if (dt > 0 || !was || (was.time === clock.time && was.branch === clock.branch)) return 0;
  const ahead = clock.time - was.time;
  if (was.branch === clock.branch && ahead > 0 && ahead <= PLAYED) { g.played = ahead; return 0; }
  for (const a of g.applied) if (a.state?.cloth) restartCloth(a.state.cloth);
  return Math.round(WARM / FRAME);
}

// its frame shown forgotten: the next one shown starts its simulations afresh, settled from the skin, as a jump does
export const forgetShown = (g) => { g.shown = { time: NaN, branch: null }; };
