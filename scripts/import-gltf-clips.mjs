// A GLB's animations as body Clips in a project, and its rig as the project's Skeleton:
// node scripts/import-gltf-clips.mjs <file.glb> <project dir> <name> [--game | --onto=<skeleton>] [--only=<regex>] [--except=<regex>] [--credit=<json>]
// Each animation becomes <project>/clips/<name>/<animation>.json on the rig's own bones, with the rig as
// <project>/skeletons/<name>.json; with --onto, retargeted onto that project Skeleton; with --game, on Aya's game
// skeleton. An animation named ..._Loop is tagged loop; --credit (author, licence, source, support) is kept on each Clip.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clipsOfGlb } from '../src/clips/gltf-clips.js';
import { Credit } from '../src/clips/clip.js';
import { detectSkeleton, rigFromGltf } from '../src/motion/skeleton.js';

const args = process.argv.slice(2), flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const game = args.includes('--game'), onto = flag('onto'), only = new RegExp(flag('only') ?? ''), except = flag('except') && new RegExp(flag('except'));
const credit = flag('credit') && Credit.parse(JSON.parse(flag('credit')));
const [file, project, name] = args.filter((a) => !a.startsWith('--'));
if (!name) throw new Error('usage: node scripts/import-gltf-clips.mjs <file.glb> <project dir> <name> [--game | --onto=<skeleton>] [--only=<regex>] [--except=<regex>] [--credit=<json>]');
const bytes = new Uint8Array(readFileSync(file)), write = (path, block, indent) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, `${JSON.stringify(block, null, indent)}\n`); };
const round = (v) => Math.round(v * 1e5) / 1e5, skeleton = game ? null : onto ?? name;
if (!game && !onto) write(join(project, 'skeletons', `${name}.json`), detectSkeleton(rigFromGltf(bytes), name), 2);
const target = game ? 'game' : onto ? JSON.parse(readFileSync(join(project, 'skeletons', `${onto}.json`), 'utf8')) : 'own';
for (const [animation, clip] of Object.entries(clipsOfGlb(bytes, { onto: target }))) {
  if (!only.test(animation) || except?.test(animation)) continue;
  clip.data.body.values = clip.data.body.values.map(round);
  write(join(project, 'clips', name, `${animation}.json`), { ...(skeleton && { skeleton }), ...(credit && { credit }), ...(/_loop$/i.test(animation) && { tags: ['loop'] }), ...clip });
}
console.log(`imported ${file} into ${project} as ${name}`);
