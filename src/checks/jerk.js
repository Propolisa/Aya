// Jerk: how fast the body's acceleration changes, the third derivative of where it is. Motion that stays continuous
// keeps it low; a height or a push handed over in a few frames shows as a spike, wherever the pose itself looks fine.
import { z } from 'zod';
import { defineReading } from './reading.js';
import { recent, dtOf, round, moveLabel } from './frames.js';

// (SPAN: s between the four places read, at least a frame, so frame rates read alike; KEPT: frames kept, enough at 120 fps)
const LIMIT = 3000, SPAN = 1 / 30, KEPT = 13;
// the points read: the root, or every joint
const POINTS = { root: (f) => [f.at], joints: (f) => f.joints };

defineReading({
  id: 'jerk', label: 'Jerk', unit: 'm/s³', limit: LIMIT, group: 'momentum',
  describe: "How fast the acceleration changes this frame: the third difference of the root's place (or the hardest joint's) over four places a thirtieth of a second apart, over that time cubed",
  settings: z.object({
    limit: z.number().positive().default(LIMIT).meta({ description: 'Most jerk that reads as continuous motion, m/s³' }),
    of: z.enum(['root', 'joints']).default('root').meta({ description: 'What is read', descriptions: { root: "The root's place", joints: "Every joint's place in the world, the hardest one's" } }),
  }),
  read: ({ of }) => {
    const back = recent(KEPT), points = POINTS[of];
    return (frame, prev) => {
      const kept = back(frame, prev), k = Math.max(1, Math.round(SPAN / dtOf(frame))), at = (n) => kept[kept.length - 1 - n * k];
      if (kept.length < 3 * k + 1 || !at(3)) return null;
      const [a, b, c, d] = [3, 2, 1, 0].map((n) => points(at(n))), time = (k * dtOf(frame)) ** 3;
      return { value: Math.max(...d.map((p, k) => Math.hypot(...p.map((v, n) => v - 3 * c[k][n] + 3 * b[k][n] - a[k][n])))) / time };
    };
  },
  // each run of frames over the limit, by its hardest frame
  summary: (readings, frames, { limit }) => {
    const spikes = [];
    readings.forEach((r, i) => {
      if (!(r?.value > limit)) return;
      const last = spikes.at(-1), spike = { frame: i, jerk: round(r.value, 0), event: moveLabel(frames[i]) ?? frames[i].row };
      if (last?.until === i - 1) Object.assign(last, { until: i }, r.value > last.jerk ? spike : {}); else spikes.push({ ...spike, until: i });
    });
    return { worst: round(Math.max(0, ...readings.map((r) => r?.value ?? 0)), 0), spikes };
  },
  score: { label: 'Jerk', unit: 'm/s³', better: 'lower', of: (s) => s.worst },
  problems: (s) => {
    if (!s.spikes.length) return [];
    const worst = s.spikes.reduce((a, x) => (x.jerk > a.jerk ? x : a));
    return [`${s.spikes.length} jerks (worst ${worst.jerk} m/s^3 at frame ${worst.frame}: ${worst.event ?? 'no move'})`];
  },
});
