// The Gym's Node runner: a gym's scenarios played on a Character or a Pipeline with no browser:
// the project read from disk, its pipeline's model built once (kept beside the dev server's, data/exports), the
// level laid in a scene on a NullEngine through the engine adapter, played and judged in its World. Its results join data/gym/<gym>, where the Gym editor and scripts/gym.mjs
// keep theirs. A progress line a scenario; the last line is { runs } as JSON. --model plays a Character drawn as another
// model, --models as each in turn with a table of their results and how far its feet and hands miss where the motion
// holds them, retargeted onto that model (neither kept with the Gym's).
// Usage: node src/motion/gym-node.mjs <project> <gym id> <character:id[@pipeline] | pipeline:id> [--only pattern] [--rebuild] [--model key | --models]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createDoc } from '../core/doc.js';
import { readProject, projectRoot } from '../../server/blocks.js';
import { Gym, generate, tapeOf, runOf } from './gym.js';
import './interact/gym.js';
import './gyms/control.js';
import './gyms/walls.js';
import './gyms/climbs.js';
import './stages.js';
import { characterSetup } from './characters.js';
import './preset-library.js';
import './styles.js';
import { createCharacter } from './runtime.js';
import { loadModel, writeModel, readModel } from './model.js';
import { buildModel, readSource, builtHash, EXPORTS, sourceOf } from './build.mjs';
import { driftOf } from '../training/versions.js';
import { recordCharacter, pipelineOf, worldPose } from './runtimes/pipeline.js';
import { levelWorld } from '../engines/babylon/index.js';
import { sheetPoses } from './sheet.js';
import { MODELS, modelTable } from '../models/index.js';
import { rigFromGltf, detectSkeleton } from './skeleton.js';
import { bindRetarget } from './skeleton-retarget.js';
import { limbMisses } from './skeleton-checks.js';

const root = fileURLToPath(new URL('../../', import.meta.url)), OUT = join(root, 'data/gym');
const args = process.argv.slice(2), flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const take = (name) => args.includes(name) && !!args.splice(args.indexOf(name), 1);
const rebuild = take('--rebuild'), only = flag('--only'), asModel = flag('--model'), models = take('--models') ? Object.keys(MODELS) : [asModel], [project, gymId, runtime] = args;
if (!runtime || (asModel && !MODELS[asModel])) { console.log(`usage: node src/motion/gym-node.mjs <project> <gym id> <character:id[@pipeline] | pipeline:id> [--only pattern] [--rebuild] [--model ${Object.keys(MODELS).join('|')} | --models]`); process.exit(1); }

const doc = createDoc(), problems = doc.load(readProject(projectRoot(project))), data = doc.data;
if (problems.length) console.log(`project: ${problems.join('; ')}`);
const kept = data.gyms?.[gymId] ?? (() => { throw new Error(`no gyms["${gymId}"] in ${project}`); })();
const gym = Gym.schema.parse(kept.scenarios.length ? kept : { ...kept, ...generate(kept) });
const scenarios = gym.scenarios.filter((s) => !only || new RegExp(only).test(s.id));

// a pipeline's model: the one built for it from this pipeline and its export (sourceOf); built and kept with
// --rebuild, else a missing or mismatched one is an error, so a run never plays a model other than the one asked for.
// One built by an older version of the build is said and played as it is (src/training/versions.js). MODEL: a model
// file played as it is. Also what it plays, for the summary line
async function modelOf(pipeline, tier) {
  if (process.env.MODEL) { const bytes = new Uint8Array(readFileSync(process.env.MODEL)); return { model: loadModel(bytes, { tier }), played: `model ${process.env.MODEL} (${readModel(bytes).header.built ?? 'unhashed'})` }; }
  const from = sourceOf(pipeline), source = readSource(from), built = builtHash(pipeline, source), file = join(EXPORTS, `model-${pipeline.id}.bin`), header = existsSync(file) && readModel(new Uint8Array(readFileSync(file))).header;
  const drift = header && driftOf({ model: header.stage ?? 0 }).filter((d) => d.stage === 'model');
  if (drift?.length) console.log(`the model of pipelines["${pipeline.id}"] was built by an older build (${drift[0].level}: ${drift[0].reasons.join('; ')}); ${rebuild ? 'rebuilding' : 'played as it is (--rebuild to rebuild)'}`);
  if (header?.built !== built && !rebuild) throw new Error(`${file} ${header ? `was built from another pipeline or source than ${from}` : 'is missing'}: --rebuild builds it, MODEL plays a model file as it is`);
  if (header?.built !== built || (drift?.length && rebuild)) {
    console.log(`building the model of pipelines["${pipeline.id}"] from ${from}`);
    const model = await buildModel(pipeline, source, { built }); writeFileSync(file, writeModel(model.header, model.arrays));
  }
  return { model: loadModel(new Uint8Array(readFileSync(file)), { tier }), played: `${file} (${built}) from ${from}` };
}

// (character:id@pipeline plays a Character on another pipeline)
const [kind, named] = runtime.split(':'), [id, swapped] = named.split('@'), found = data[`${kind}s`]?.[id], block = found && swapped ? { ...found, pipeline: swapped } : found;
if (!block) throw new Error(`no ${kind}s["${id}"] in ${project}`);
const pipeline = kind === 'pipeline' ? { ...block, id } : pipelineOf(data, block.pipeline), { model, played: playing } = await modelOf(pipeline, kind === 'character' ? block.detail : undefined);
const world = await levelWorld(gym.level);

// the gym played on the block drawn as `as` (a model's built-in Body, or its own): its tracks and run, and drawn as a
// model, how far that model's limb ends miss where the motion holds them
function played(as) {
  const drawn = as ? { ...block, body: { ...block.body, id: as } } : block, label = as ? `${runtime} as ${as}` : runtime, tracks = {}, reach = { foot: 0, hand: 0 };
  const setup = kind === 'character' ? characterSetup(drawn, data, model) : { pipeline, layers: pipeline.layers ?? [] }, binding = as && bindingOf(as);
  for (const [k, s] of scenarios.entries()) {
    const tape = tapeOf(s), character = createCharacter(model, { ...setup, position: [s.start[0], s.start[2]], heading: s.heading }), poses = [];
    const each = binding && ((dt, frame, at) => poses.push({ ...worldPose(model.skeleton, frame.pose, at, frame.root.heading), contacts: frame.contacts ?? {}, dt }));
    tracks[s.id] = recordCharacter(character, model.skeleton, tape, world, each);
    if (binding) { const m = limbMisses(binding, poses, world.ground); reach.foot = Math.max(reach.foot, m.foot); reach.hand = Math.max(reach.hand, m.hand); }
    const got = runOf(gym, runtime, { [s.id]: tracks[s.id] }, undefined, world).scenarios[s.id];
    console.log(`[${label}] ${k + 1}/${scenarios.length} ${s.id}: ${got.passed ? 'pass' : 'FAIL'} ${got.problems.join('; ')}`);
  }
  return { tracks, run: runOf(gym, runtime, tracks, undefined, world), reach };
}
// a model's glTF bound to the motion skeleton by the project's Skeleton for it, else one detected, as the 3D Viewport binds it
function bindingOf(key) {
  const own = data.skeletons?.[key], rig = rigFromGltf(new Uint8Array(readFileSync(join(root, 'public/models', MODELS[key].file))));
  return bindRetarget(own?.model === key ? own : detectSkeleton(rig, key), model.skeleton);
}

if (asModel || models.length > 1) {
  const table = models.map((m) => { const { run, reach, tracks } = played(m), failed = Object.entries(run.scenarios).filter(([, s]) => !s.passed).map(([sid]) => sid); if (process.env.TRACKS) writeFileSync(process.env.TRACKS, JSON.stringify(tracks)); return { model: m, passed: scenarios.length - failed.length, failed, reach }; });
  console.log(`\n${modelTable(table, scenarios.length)}\nplaying ${playing}`);
  console.log(JSON.stringify({ models: Object.fromEntries(table.map((t) => [t.model, t.passed])) }));
  process.exit(0);
}
const { tracks, run } = played(), dir = join(OUT, gym.id), read = (f) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), 'utf8')) : {});
mkdirSync(dir, { recursive: true });
const results = read('results.json'), poses = read('poses.json');
results[runtime] = { ...run, scenarios: { ...(only ? results[runtime]?.scenarios : {}), ...run.scenarios } };
poses[runtime] = { ...(only ? poses[runtime] : {}), ...Object.fromEntries(Object.entries(tracks).map(([sid, t]) => [sid, sheetPoses(t, world, { heading: gym.scenarios.find((s) => s.id === sid).heading })])) };
writeFileSync(join(dir, 'results.json'), JSON.stringify(results)); writeFileSync(join(dir, 'poses.json'), JSON.stringify(poses));
if (process.env.TRACKS) writeFileSync(process.env.TRACKS, JSON.stringify(tracks));
console.log(`[${runtime}] ${Object.values(run.scenarios).filter((s) => s.passed).length} of ${scenarios.length} passed, playing ${playing}`);
console.log(JSON.stringify({ runs: { [runtime]: run } }));
