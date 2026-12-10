// A named tape played by each pipeline, frame by frame, for the before and after charts: the body's speed, each foot
// down or up (its ankle or toe in contact, as the checks read it), the hips' height over the ground and the right
// knee's bend. The tape 'stand' stands still for 6 s, as the course's goal tapes do.
// Usage: node tools/learn/trace.mjs <tape | stand> <pipeline .json | {}> [more] --out trace.json
import { readFileSync, writeFileSync } from 'node:fs';
import { modelFor } from './gym.mjs';
import { createCharacter } from '../../src/motion/runtime.js';
import { TAPES, play } from '../../src/motion/tapes.js';
import { rotationOf } from '../../src/motion/body.js';
import { CONTACT } from '../../src/checks/frames.js';

const STAND = { duration: 6, world: { ground: () => 0 }, intent: () => ({ velocity: [0, 0] }) };
const args = process.argv.slice(2), at = args.indexOf('--out'), out = args.splice(at, 2)[1], tape = TAPES[args.shift()] ?? STAND, traces = {};
const down = (contacts, side) => +(Math.max(contacts[`${side}Ankle`] ?? 0, contacts[`${side}Toe`] ?? 0) >= CONTACT);
for (const arg of args) {
  const pipeline = arg === '{}' ? { id: 'default', stages: {} } : JSON.parse(readFileSync(arg, 'utf8')), model = await modelFor(pipeline);
  const knee = rotationOf(model.skeleton.names.indexOf('RightKnee'));
  traces[pipeline.id] = play(createCharacter(model, { pipeline }), tape).map(({ t, frame, state }) => ({ t: +t.toFixed(3), speed: +state.speed.toFixed(3), right: down(frame.contacts, 'Right'), left: down(frame.contacts, 'Left'), hips: +state.position[1].toFixed(3), knee: +(Math.hypot(...state.channels.slice(knee, knee + 3)) * 180 / Math.PI).toFixed(1) }));
}
writeFileSync(out, JSON.stringify(traces));
