// Foot slide while planted: while a foot is down, out of moves, how fast its stillest down point slides, so a heel or toe
// it rolls over is no slide.
import { z } from 'zod';
import { defineReading } from './reading.js';
import { SIDES, anatomy, downPoints, dtOf, percentile, round } from './frames.js';

const LIMIT = 0.25;
// a foot's slide into this frame (m/s), or null while it is not down in both
function slideOf(frame, prev, side, s) {
  const was = downPoints(prev, side), down = downPoints(frame, side).filter((k) => was.includes(k)), feet = anatomy(frame.skeleton).feet[s];
  if (!down.length) return null;
  return Math.min(...down.map((k) => { const a = frame.joints[feet[k]], c = prev.joints[feet[k]]; return Math.hypot(a[0] - c[0], a[2] - c[2]); })) / dtOf(frame);
}

defineReading({
  id: 'slide', label: 'Foot slide', unit: 'm/s', limit: LIMIT, group: 'feet',
  describe: "How fast a planted foot slides over the ground, the faster foot when both are down; not during moves. Reads the frames' contact and foot joints",
  settings: z.object({ limit: z.number().positive().default(LIMIT).meta({ description: "Most a planted foot's 90th percentile slide may be, m/s" }) }),
  read: () => (frame, prev) => {
    if (!prev || frame.move) return null;
    const feet = SIDES.map((side, s) => slideOf(frame, prev, side, s)), known = feet.filter((v) => v !== null);
    return known.length ? { value: Math.max(...known), feet } : null;
  },
  // per foot: how many frames it was down, its median and 90th percentile slide
  summary: (readings) => SIDES.map((side, s) => {
    const slides = readings.flatMap((r) => (r?.feet[s] ?? null) === null ? [] : [r.feet[s]]).sort((x, y) => x - y);
    return { foot: side.toLowerCase(), down: slides.length, median: round(slides[slides.length >> 1] ?? 0, 3), p90: round(percentile(slides, 0.9) ?? 0, 3) };
  }),
  score: { label: 'Slide', unit: 'm/s', better: 'lower', of: (feet) => round(Math.max(...feet.map((f) => f.p90)), 3) },
  problems: (feet, { limit }) => feet.filter((f) => f.p90 > limit).map((f) => `${f.foot} foot slides ${f.p90} m/s (90th percentile) while down`),
});
