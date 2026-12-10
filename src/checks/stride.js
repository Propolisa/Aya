// Stride at speed: between footfalls of alternate feet, the step's length and rate (a sped-up run takes short, quick
// steps; a sprint long, hard ones).
import { z } from 'zod';
import { defineReading } from './reading.js';
import { SIDES, anatomy, downPoints, speedOf, mean, round } from './frames.js';

const SPRINT = 5;

defineReading({
  id: 'stride', label: 'Stride', unit: 'm', group: 'feet', better: null,
  describe: "At each footfall at speed, the step's length from the other foot's footfall before it. Reads contact and the root",
  settings: z.object({ speed: z.number().nonnegative().default(SPRINT).meta({ description: 'Least speed over a step that counts, m/s (a sprint by default)' }) }),
  read: ({ speed }) => {
    // the last footfall, and the root's speeds and time since
    let last = null;
    return (frame, prev) => {
      if (!prev) return null;
      const v = speedOf(frame, prev), feet = anatomy(frame.skeleton).feet; let step = null;
      if (last) { last.speeds.push(v); last.t += frame.dt; }
      SIDES.forEach((side, s) => {
        const points = downPoints(frame, side);
        if (!points.length || downPoints(prev, side).length || frame.move) return;
        const at = frame.joints[feet[s][points[0]]], pace = last && round(mean(last.speeds), 1);
        if (last && last.side !== s && last.t > 0 && pace > speed) step ??= { value: round(Math.hypot(at[0] - last.at[0], at[2] - last.at[2]), 2), speed: pace, rate: round(1 / last.t, 1), row: frame.row };
        last = { side: s, at, speeds: [v], t: 0 };
      });
      return step;
    };
  },
  // the steps at speed, with their means
  summary: (readings) => {
    const steps = readings.filter(Boolean);
    return { steps: steps.length, step: steps.length ? mean(steps.map((s) => s.value)) : null, rate: mean(steps.map((s) => s.rate)), speed: mean(steps.map((s) => s.speed)) };
  },
  score: { label: 'Stride', unit: 'm', of: (s) => (s.step === null ? null : round(s.step, 2)) },
});
