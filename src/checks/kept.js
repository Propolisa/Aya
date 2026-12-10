// Speed kept entering a move (hesitation): the lowest speed in a move's first half second against the speed just before
// it. Stops and turns slow by design: turn moves are turn-backs of 120 degrees or more, which keep 0 to 60% of their
// speed as recorded.
import { z } from 'zod';
import { defineReading } from './reading.js';
import { recent, speedsOf, speedOf, mean, round, moveLabel } from './frames.js';

// BEFORE frames of speed before a move, WINDOW frames of it from its start, the least speed before (m/s) that counts
const LIMIT = 0.8, BEFORE = 6, WINDOW = 15, MOVING = 1, SLOWS = /^(stop|turn)/;
const entering = (frame, prev) => { const label = moveLabel(frame); return label && moveLabel(prev) !== label && !SLOWS.test(label) ? label : null; };

defineReading({
  id: 'kept', label: 'Speed kept', unit: '×', limit: LIMIT, better: 'higher', group: 'momentum',
  describe: 'Entering a move: the lowest speed so far in its first half second against the speed just before it (1 keeps it all; the least of the moves entering). Reads move and the root',
  settings: z.object({ limit: z.number().min(0).max(1).default(LIMIT).meta({ description: 'Least share of its speed a move keeps as it starts' }) }),
  read: () => {
    const back = recent(BEFORE + 2); let open = [];
    return (frame, prev) => {
      const kept = back(frame, prev), move = entering(frame, prev);
      if (move && kept.length === BEFORE + 2 && kept[0]) {
        const before = mean(speedsOf(kept).slice(1, -1));
        if (before >= MOVING) open.push({ entry: frame, move, before, lowest: Infinity, left: WINDOW });
      }
      open = open.filter((w) => w.left > 0);
      if (!open.length || !prev) return null;
      const v = speedOf(frame, prev);
      open = open.map((w) => ({ ...w, left: w.left - 1, lowest: Math.min(w.lowest, v) }));
      return { value: Math.min(...open.map((w) => w.lowest / w.before)), open };
    };
  },
  // each move's speed kept over its whole window: its last reading
  summary: (readings) => {
    const last = new Map(); readings.forEach((r, i) => r?.open.forEach((w) => last.set(w.entry, [w, i])));
    return [...last.values()].map(([w, i]) => ({ frame: i - (WINDOW - 1 - w.left), move: w.move, before: round(w.before, 2), lowest: round(w.lowest, 2), kept: round(w.lowest / w.before, 2) }));
  },
  score: { label: 'Speed kept', better: 'higher', of: (moves) => round(Math.min(1, ...moves.map((h) => h.kept)), 2) },
  problems: (moves, { limit }) => moves.filter((h) => h.kept < limit).map((h) => `hesitation entering ${h.move}: ${h.before} m/s fell to ${h.lowest}`),
});
