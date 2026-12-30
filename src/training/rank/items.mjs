// Every moment of every track a model holds, as the ranking reads one (motion/rank.js momentOf), float32: how many numbers a
// moment has and moments a track; then MOMENTS rows a cycle, in order; a cycle that never plays is left at zero.
// Usage: node src/training/rank/items.mjs <project> <character> <out.bin>
import { writeFileSync } from 'node:fs';
import { readProject, projectRoot } from '../../../server/blocks.js';
import { setupOf } from '../../../scripts/recordings.mjs';
import { tracksOfSetup } from './tracks-for.mjs';
import { momentOf, MOMENTS } from '../../motion/rank.js';

const [project, character, out] = process.argv.slice(2), data = readProject(projectRoot(project)), setup = await setupOf({ version: 'play', data }, `character:${character}`, 'pool'), { count } = setup.model.cycles, tracks = tracksOfSetup(setup);
const width = momentOf(tracks, tracks.cycles[0], 0).length, all = new Float32Array(2 + count * MOMENTS * width); all.set([width, MOMENTS]);
for (const j of tracks.cycles) for (let m = 0; m < MOMENTS; m++) all.set(momentOf(tracks, j, 2 * Math.PI * m / MOMENTS), 2 + (j * MOMENTS + m) * width);
writeFileSync(out, all); console.log(`${tracks.cycles.length} tracks of ${count}, ${MOMENTS} moments each, ${width} numbers a moment`);
