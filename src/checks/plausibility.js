// Plausibility: how far each frame's pose lies from what the corpus does near its latent point, its Mahalanobis distance
// under the covariance there in RMS deviations over the channels (1 a typical pose). Its score leaves out moves, whose
// poses lie beyond the gaits' Gaussians by nature. Reads plausibility, as a Character answers it. A
// score the Gym compares and a series the Timeline draws, not a problem: the motion's own poses reach past any one limit.
import { defineReading } from './reading.js';
import { percentile, round } from './frames.js';

const LIMIT = 3;

defineReading({
  id: 'plausibility', label: 'Plausibility', unit: 'σ', limit: LIMIT, group: 'pose', gym: true,
  describe: "The pose's Mahalanobis distance under the covariance at its latent point, RMS deviations over its channels (1 is typical); scored out of moves. Reads plausibility, which a Character answers",
  read: () => (frame) => (frame.plausibility == null ? null : { value: frame.plausibility, moving: !!frame.move }),
  // out of moves: the frames read, their median, 99th percentile and largest distance, and the frame of the largest
  summary: (readings) => {
    const values = readings.flatMap((r) => (r && !r.moving ? [r.value] : [])), sorted = [...values].sort((a, b) => a - b);
    return values.length ? { frames: values.length, median: round(sorted[values.length >> 1], 2), p99: round(percentile(sorted, 0.99), 2), most: round(sorted.at(-1), 2), at: readings.findIndex((r) => !r?.moving && r?.value === sorted.at(-1)) } : null;
  },
  score: { label: 'Plausibility', unit: 'σ', better: 'lower', of: (s) => s?.p99 ?? null },
});
