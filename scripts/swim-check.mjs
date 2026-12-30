// Swimming seen: the try-swim Swimmer, whose Pipeline plays the model trained on the swim set (data/exports/swim-medium),
// in Town's lake, asked as a player's pushes ask (input/intent.js speedsFor): half a push ahead, a full push, a curve, a
// stop, then back at the fastest; each next stroke chosen by how it follows the asked path.
// Prints how far it went and keeps the play as a Recording in Global (try-swim/swim) to open in the Timeline or render.
// Usage: node scripts/swim-check.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readProject, projectRoot, GLOBAL } from '../server/blocks.js';
import { setupOf, recordingOf } from './recordings.mjs';
import { speedsFor } from '../src/input/intent.js';
import { gaitScale } from '../src/motion/runtime.js';

const data = readProject(projectRoot('try-swim'));
const settings = { version: 'play', data }, setup = await setupOf(settings, 'character:swimmer', 'town');
// (the lake's middle, heading east)
const at = [62, setup.world.ground(62, -50), -50], heading = Math.PI / 2, dt = 1 / 30, inputs = [], { run, fastest } = speedsFor(gaitScale(setup.model));
const ask = (s, f) => { for (let t = 0; t < s; t += dt) inputs.push([dt, { velocity: f(t), style: {} }]); };
ask(4, () => [run / 2, 0]);
ask(4, () => [run, 0]);
ask(4, (t) => [run * Math.cos(t * 0.6), run * Math.sin(t * 0.6)]);
ask(2, () => [0, 0]);
ask(4, () => [-fastest, 0]);
console.log(`a full push asks ${run.toFixed(2)} m/s, the fastest ${fastest.toFixed(2)}`);
const rec = await recordingOf(setup, settings, { at, heading, inputs, level: 'town', note: 'the Swimmer on the swim model' });
console.log(`${rec.frames.count} of ${inputs.length} frames played, ${rec.duration.toFixed(1)} s`);
const dir = join(GLOBAL, 'recordings', 'try-swim');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'swim.json'), JSON.stringify({ id: 'swim', ...rec }));
console.log(`kept as try-swim/swim in ${dir}`);
