// node scripts/game-recording.mjs <kept.json> [--package=<folder>] [--put[=<project>]]: a game's recording
// (GameCharacter startRecording, stopRecording) made a Recording Aya opens. Its steps play again in Node from its kept
// start on its level (an exported scene: park, town; or an equivalence level: flat), each frame packed as the Timeline
// packs one, under its package's project as it is now. Written beside the file as <name>.recording.json; --put keeps it
// in the project (or the one named) through Aya's server.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameCharacter } from '../src/motion/game/character.js';
import { loadModel, controlModel } from '../src/motion/model.js';
import { levelWorld } from '../src/engines/babylon/index.js';
import { levelWorld as boxesWorld } from '../exports/equivalence/level.js';
import { LEVELS } from '../exports/equivalence/scenarios.js';
import { readProject, projectRoot } from '../server/blocks.js';
import { play, track, sideCamera } from './recordings.mjs';
import { writeRecording, gitVersion } from './review.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const [file] = process.argv.slice(2).filter((a) => !a.startsWith('--')), option = (name) => process.argv.find((a) => a.startsWith(`--${name}`))?.split('=')[1];
const kept = JSON.parse(readFileSync(file, 'utf8'));
if (kept.format !== 'aya-game-recording') throw new Error(`${file} is not a game's recording`);
const { project, id, version } = kept.package, dir = option('package') ?? join(ROOT, 'data/exports/packages', project, id);

// the package as the game read it
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')), data = JSON.parse(readFileSync(join(dir, 'character.json'), 'utf8'));
if (manifest.version !== version) console.log(`(the game played version ${version} of ${id}; ${dir} holds ${manifest.version})`);
const model = manifest.files['model.bin'] ? loadModel(new Uint8Array(readFileSync(join(dir, 'model.bin')))) : controlModel(data.skeleton);

// the project's datablocks as they are now: an example's package names it example-<name> for example:<name>
const settingsOf = (name) => [name, name.replace(/^example-/, 'example:')].map((n) => readProject(projectRoot(n))).find((d) => Object.keys(d).length) ?? {};

// its start, its steps played again on its level
const { position, heading, state } = kept.start, world = LEVELS[kept.level] ? boxesWorld(LEVELS[kept.level]) : await levelWorld({ world: kept.level });
const at = [position[0], position[1] ?? world.ground(position[0], position[2]) ?? 0, position[2]];
const character = new GameCharacter({ manifest, data, model }, { position: [at[0], at[2]], heading });
character.runtime.load(state);
const played = play({ model, world, block: { id } }, character.runtime, [...at], heading, kept.inputs, sideCamera(heading));
const recording = {
  note: `${id} as a game played it (version ${version}, ${gitVersion()})`, at: new Date().toISOString(), runtime: `character:${id}`, level: kept.level,
  layout: { kind: played.layout.kind, joints: played.layout.joints, tips: 0, plausible: true, scale: true }, names: [...played.names], parents: [...played.parents],
  from: 0, duration: kept.inputs.reduce((t, [dt]) => t + dt, 0), start: { position: at, heading, state: { state: { state, at, heading, pose: [] }, inputs: [] } },
  ...track(played), checks: [], series: {}, settings: { version: gitVersion(), data: settingsOf(project) }, branches: [], players: [],
};
const last = played.poses.subarray((kept.inputs.length - 1) * played.layout.stride), [a] = played.layout.offsets.at;
console.log(`${kept.inputs.length} steps, ${recording.duration.toFixed(1)} s, ending at ${[...last.subarray(a, a + 3)].map((v) => v.toFixed(6)).join(' ')}`);
const out = file.replace(/\.json$/, '') + '.recording.json';
writeFileSync(out, JSON.stringify(recording));
console.log(out);
const into = option('put') ?? (process.argv.includes('--put') ? project : null);
if (into) { const key = `${into}/game-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`; await writeRecording(key, recording); console.log(`kept as recordings/${key}`); }
