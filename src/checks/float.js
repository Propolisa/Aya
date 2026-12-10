// Floating: time in the air (no foot down on the ground, no hand planted) whose hips fall gentler than gravity would have
// them: a hover, not a flight. A flight the hands catch before its hips stop rising is a jump to a grip, not judged. With the World, a foot held over the ground under it, higher than it stood, holds nothing.
import { z } from 'zod';
import { defineReading } from './reading.js';
import { airborne, anatomy, sum, round, moveLabel, planted, SIDES, FOOT } from './frames.js';

// LEAST: shorter fits too few frames to tell a flight from noise; FALL: m/s^2 down the hips must fall at least; NEAR: m
// over its height at rest a held foot point may lie and still bear the body; WATER: m a water surface may lie over it;
// PALM: m from the hand a surface it bears on lies, HAND_REACH: m the hand reaches past the wrist (as the intersect check
// sizes it), ON: the least upward share of that surface's normal (a top
// or its edge, not a wall's face); LOW: m over the ground under them the hips of a body held by it lie under (a roll)
const LEAST = 0.15, FALL = 6, NEAR = 0.08, WATER = 2, PALM = 0.1, ON = 0.3, HAND_REACH = 0.12, LOW = 0.5;

// each foot point, by side and point: where it is and its height over the ground under it
const feetOf = (frame, world) => Object.fromEntries(SIDES.map((side, s) => [side, Object.fromEntries(FOOT.map((p, k) => {
  const at = frame.joints[anatomy(frame.skeleton).feet[s][k]];
  return [p, { at, over: at ? at[1] - (world.ground(at[0], at[2]) ?? 0) : 0 }];
}))]));
// whether a held foot point bears the body: within `near` of its height at rest over the ground under it, touching what
// stands beside it (a trunk, a crate), or in water
const bears = (world, things, rest, near) => ({ at, over }, height) => !at || over - height <= near
  || (world.overlap?.(at, at, height + near, things)?.depth ?? -1) > 0 || !!world.markup?.(at, WATER).some((m) => m.tags.includes('water'));

// whether a hand bears on what it touches in the World: a top or a top's edge within PALM of the hand, which reaches on
// from its wrist along the forearm as the intersect check sizes it
const handOn = (world) => (frame) => anatomy(frame.skeleton).wrists.some((j) => {
  const w = frame.joints[j], e = w && frame.joints[frame.skeleton.parents[j]], d = e ? w.map((v, k) => v - e[k]) : [0, 0, 0], l = Math.hypot(...d) || 1;
  const hit = w && world.overlap(w, w.map((v, k) => v + d[k] / l * HAND_REACH), PALM, frame.things);
  return !!hit && hit.depth > 0 && (hit.normal?.[1] ?? 1) >= ON;
});

// the curvature of a least squares parabola through [t, y] points: twice its t^2 coefficient
function curvature(points) {
  const n = points.length, sx = (k) => sum(points, ([x]) => x ** k), sxy = (k) => sum(points, ([x, y]) => x ** k * y);
  const A = [[sx(4), sx(3), sx(2)], [sx(3), sx(2), sx(1)], [sx(2), sx(1), n]], B = [sxy(2), sxy(1), sxy(0)];
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  return 2 * det([[B[0], A[0][1], A[0][2]], [B[1], A[1][1], A[1][2]], [B[2], A[2][1], A[2][2]]]) / (det(A) || 1);
}

defineReading({
  id: 'float', label: 'Floating', unit: 's', limit: LEAST, group: 'flight',
  describe: "Seconds in the air so far with the hips falling gentler than gravity's (0 while they fall as a flight does). Reads contact and hands for what holds the body, and with the World each held foot's height over the ground under it",
  settings: z.object({
    least: z.number().positive().default(LEAST).meta({ description: 'Least time in the air that is judged, s' }),
    fall: z.number().positive().default(FALL).meta({ description: 'Least the hips fall at in a flight, m/s²' }),
    near: z.number().positive().default(NEAR).meta({ description: 'Most a held foot point may lie over the ground under it past its height there on the first frame, standing, and still bear the body, m (needs the World)' }),
    hands: z.enum(['wrist', 'contact']).default('contact').meta({ description: 'What has a hand bear the body', descriptions: {
      wrist: 'Its wrist within a few centimetres of the surface under it',
      contact: "That, or with the World, the hand touching a top or a top's edge, as a hand gripping a ledge does with its wrist before the face" } }),
  }),
  read: ({ least, fall, near, hands }) => {
    let flight = null, rest = null;
    return (frame, prev, world) => {
      const feet = world?.ground ? feetOf(frame, world) : null, bearing = feet && bears(world, frame.things, rest ??= feet, near);
      const handed = hands === 'contact' && world?.overlap ? (f) => (f.hands ?? []).some(planted) || handOn(world)(f) : null;
      const borne = (side, p) => !bearing || bearing(feet[side][p], rest[side][p].over), hips = frame.joints[anatomy(frame.skeleton).hips][1];
      // (with the World, a body low on the ground, rolling or lying, is held by it: no flight)
      const hipsAt = frame.joints[anatomy(frame.skeleton).hips], low = world?.ground && hips - (world.ground(hipsAt[0], hipsAt[2]) ?? 0) < LOW;
      if (low || !airborne(frame, borne, handed)) {
        // (a flight the hands catch while the hips still rise never fell, so how it falls is not judged: a jump to a grip)
        if (flight?.last && handed && airborne(frame, borne, () => false) && hips > flight.points.at(-1)[1]) flight.last.value = 0;
        flight = null; return null;
      }
      flight ??= { start: frame, t: 0, points: [] };
      flight.t += frame.dt; flight.points.push([flight.t, hips]);
      if (flight.t < least) return null;
      const accel = curvature(flight.points);
      return (flight.last = { value: accel > -fall ? flight.t : 0, start: flight.start, frames: flight.points.length, seconds: flight.t, accel });
    };
  },
  // each flight judged whole: its last reading
  summary: (readings) => {
    const last = new Map(); readings.forEach((r, i) => { if (r) last.set(r.start, [r, i]); });
    return [...last.values()].filter(([r]) => r.value > 0).map(([r, i]) => ({ frame: i - r.frames + 1, seconds: round(r.seconds, 2), accel: round(r.accel, 1), during: moveLabel(r.start) ?? r.start.row }));
  },
  score: { label: 'Float', unit: 's', better: 'lower', of: (floats) => round(sum(floats, (f) => f.seconds), 2) },
  problems: (floats) => floats.map((f) => `floating ${f.seconds} s at frame ${f.frame} (${f.during}): the hips fall at ${-f.accel} m/s^2, not gravity's`),
});
