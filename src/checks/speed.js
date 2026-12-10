// The root's horizontal speed: what the momentum checks read, drawn on its own.
import { defineReading } from './reading.js';
import { speedOf } from './frames.js';

defineReading({
  id: 'speed', label: 'Speed', unit: 'm/s', group: 'momentum',
  describe: "The root's horizontal speed, from its travel each frame, so warps and snaps of the body count",
  read: () => (frame, prev) => (prev ? { value: speedOf(frame, prev) } : null),
});
