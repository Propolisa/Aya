// Root acceleration: how hard the body's travel speeds up or slows, over 0.1 s windows.
import { z } from 'zod';
import { defineReading } from './reading.js';
import { recent, speedsOf, sum, round, moveLabel } from './frames.js';

const LIMIT = 12;

defineReading({
  id: 'accel', label: 'Root acceleration', unit: 'm/s²', limit: LIMIT, group: 'momentum',
  describe: "The root's horizontal acceleration: its speed now against three frames before, over their time",
  settings: z.object({ limit: z.number().positive().default(LIMIT).meta({ description: 'Most acceleration that reads as natural, m/s²' }) }),
  read: () => {
    const back = recent(5);
    return (frame, prev) => {
      const kept = back(frame, prev); if (kept.length < 5) return null;
      const v = speedsOf(kept), time = sum(kept.slice(2), (f) => f.dt) || 0.1;
      return { value: Math.abs(v[4] - v[1]) / time };
    };
  },
  // (the worst so far is compared rounded, as the realism measures always have)
  summary: (readings, frames) => readings.reduce((worst, r, i) => (r && r.value > worst.worst ? { worst: round(r.value, 1), at: i, event: moveLabel(frames[i]), row: frames[i].row } : worst), { worst: 0, at: 0 }),
  score: { label: 'Accel', unit: 'm/s²', better: 'lower', of: (s) => s.worst },
  problems: (s, { limit }) => (s.worst > limit ? [`acceleration ${s.worst} m/s^2 at frame ${s.at} (${s.event ?? s.row})`] : []),
});
