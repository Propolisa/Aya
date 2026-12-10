// The parkour test project (projects/parkour, opened with ?project=parkour), made through Aya's own commands as a
// user would make it: a pipeline, the course gym, and Characters and Rules from presets. Run again to remake it.
// Usage: node --import ./scripts/node-vite.mjs scripts/parkour-project.mjs
import { rmSync } from 'node:fs';
import { createDoc } from '../src/core/doc.js';
import { call } from '../src/core/commands.js';
import '../src/core/builtins.js';
import '../src/motion/motion.commands.js';
import '../src/motion/gym.commands.js';
import '../src/motion/authoring.commands.js';
import '../src/motion/traversal/presets.commands.js';
import { projectRoot, writeBlock } from '../server/blocks.js';

const doc = createDoc(), ctx = { doc }, run = (name, input) => call(ctx, name, input);

run('pipeline.new', { id: 'parkour' });
// (a ledge higher than its recording is risen to by half the flight, so the feet clear its face)
run('pipeline.set_method', { pipeline: 'parkour', stage: 'warp', method: 'warped', settings: { risen: 0.55 } });
run('gym.new', { id: 'course', generator: 'course' });
run('character.from_preset', { preset: 'runner', pipeline: 'parkour' });
run('character.from_preset', { preset: 'walker', pipeline: 'parkour' });

const root = projectRoot('parkour');
rmSync(root, { recursive: true, force: true });
for (const [collection, blocks] of Object.entries(doc.data)) for (const [id, block] of Object.entries(blocks)) writeBlock(root, collection, id, block);
console.log(`wrote ${Object.entries(doc.data).map(([c, b]) => `${Object.keys(b).length} ${c}`).join(', ')} to ${root}`);
