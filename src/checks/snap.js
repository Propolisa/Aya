// Pose snaps: a joint jumping within a frame, a pose replaced rather than moved to. Each joint's acceleration relative to
// the hips, against that joint's own over the run, so a runner's knee driving through each stride is its usual motion.
import { z } from 'zod';
import { defineReading } from './reading.js';
import { recent, dtOf, anatomy, percentile, round, moveLabel } from './frames.js';

const RATIO = 4, FLOOR = 30, SETTLE = 8;
// each joint's place relative to the hips
const local = (f) => { const h = f.joints[anatomy(f.skeleton).hips]; return f.joints.map((j) => [j[0] - h[0], j[1] - h[1], j[2] - h[2]]); };

defineReading({
  id: 'snap', label: 'Pose snaps', unit: 'm/s²', group: 'pose',
  describe: "The hardest joint acceleration relative to the hips this frame; a snap is one far past that joint's own 90th percentile over the run. Reads the joints and the Hips",
  settings: z.object({
    ratio: z.number().positive().default(RATIO).meta({ description: "Times a joint's own 90th percentile acceleration that make a snap" }),
    floor: z.number().nonnegative().default(FLOOR).meta({ description: 'Least acceleration a snap has, m/s²' }),
  }),
  read: () => {
    const back = recent(3);
    return (frame, prev) => {
      const kept = back(frame, prev); if (kept.length < 3 || !kept[0]) return null;
      const [a, b, c] = kept.map(local), time = dtOf(frame) * dtOf(prev);
      const accels = c.map((j, k) => Math.hypot(...j.map((v, d) => v - 2 * b[k][d] + a[k][d])) / time);
      return { value: Math.max(...accels), accels };
    };
  },
  // the frames past SETTLE (the start settles), not the last (a tape hands back to the live stick there)
  summary: (readings, frames, { ratio, floor }) => {
    const read = readings.filter(Boolean), usual = (read[0]?.accels ?? []).map((_, k) => percentile(read.map((r) => r.accels[k]).sort((x, y) => x - y), 0.9) ?? 0);
    const snaps = [];
    for (let i = SETTLE; i < frames.length - 1; i++) {
      const accels = readings[i]?.accels; if (!accels) continue;
      let worst = 0, joint = -1;
      accels.forEach((a, k) => { const r = a / Math.max(usual[k], 1); if (a > floor && r > worst) { worst = r; joint = k; } });
      if (worst > ratio) snaps.push({ frame: i, joint: frames[i].skeleton.names[joint], ratio: round(worst, 1), metres: round(accels[joint] * dtOf(frames[i]) ** 2, 3), event: moveLabel(frames[i]), row: frames[i].row, before: moveLabel(frames[i - 1]) ?? frames[i - 1].row });
    }
    return snaps;
  },
  score: { label: 'Snaps', better: 'lower', of: (snaps) => snaps.length },
  problems: (snaps) => (snaps.length ? [`${snaps.length} pose snaps (worst ${Math.max(...snaps.map((s) => s.ratio))}x at frame ${snaps[0].frame}: ${snaps[0].joint}, ${snaps[0].before} -> ${snaps[0].event ?? snaps[0].row})`] : []),
});
