// The feel gym: how motion reads in the hand on flat ground. A minute standing (its loops' seams), figure-eights at a
// walk, a run and a sprint (lean against turn rate, feet in turns), stick turns of 90 and 180 degrees from a walk and a
// run, and quick weaving; feel.js measures them the same on every runtime.
import { z } from 'zod';
import { defineGenerator } from '../gym.js';

const LEG = 0.1, round = (v) => +v.toFixed(3), toward = (angle, speed) => [round(speed * Math.sin(angle)), round(speed * Math.cos(angle))];
const doing = (gait) => ({ walk: 'walking', run: 'running', sprint: 'sprinting' })[gait] ?? gait;
// legs a tenth of a second long asking `velocity(t)` for `seconds`
const legsOf = (seconds, velocity) => Array.from({ length: Math.round(seconds / LEG) }, (_, i) => [LEG, velocity((i + 0.5) * LEG), {}]);
// a figure-eight: a straight lead-in, then once round a circle of radius `radius` one way and once the other
function eight(speed, radius, lead) {
  const rate = speed / radius, loop = 2 * Math.PI / rate;
  return [[lead, [0, speed], {}], ...legsOf(2 * loop, (t) => toward(t < loop ? rate * t : rate * (2 * loop - t), speed))];
}

defineGenerator({
  name: 'feel', describe: 'Standing a minute, figure-eights at a walk, a run and a sprint, stick turns and weaving on flat ground: idle seams, lean in turns and feet in turns',
  settings: z.object({
    idle: z.number().positive().default(60).meta({ description: 'Seconds standing' }),
    gaits: z.array(z.tuple([z.string(), z.number().positive(), z.number().positive()])).default([['walk', 1.4, 2], ['run', 3.5, 4], ['sprint', 6, 7]]).meta({ description: "Each figure-eight's gait, speed (m/s) and circle radius (m)" }),
    turns: z.array(z.number()).default([90, 180]).meta({ description: 'Stick turns, degrees, from a walk and from a run' }),
    weave: z.number().positive().default(0.6).meta({ description: 'Seconds the stick holds each side weaving at a run' }),
  }),
  make: ({ idle, gaits, turns, weave }) => ({
    level: { boxes: [], start: [0, 0, 0] },
    scenarios: [
      { id: 'idle', name: `standing ${idle} s`, action: 'idle', legs: [[idle, [0, 0], {}]] },
      ...gaits.map(([gait, speed, radius]) => ({ id: `eight-${gait}`, name: `figure-eight ${doing(gait)}`, action: 'figure-eight', legs: eight(speed, radius, 2) })),
      ...gaits.slice(0, 2).flatMap(([gait, speed]) => turns.map((deg) => ({ id: `turn-${deg}-${gait}`, name: `${deg} degree stick turn ${doing(gait)}`, action: 'stick turn', legs: [[3, [0, speed], {}], [3, toward(deg * Math.PI / 180, speed), {}]] }))),
      { id: 'weave', name: 'quick weaving at a run', action: 'weave', legs: [[2, [0, gaits[1][1]], {}], ...Array.from({ length: 12 }, (_, i) => [weave, toward((i % 2 ? -1 : 1) * 0.7, gaits[1][1]), {}])] },
    ].map((s) => ({ start: [0, 0, 0], heading: 0, ...s })),
  }),
});
