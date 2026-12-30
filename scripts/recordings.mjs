// Recordings made in Node as Aya keeps them, so the owner opens them in the Timeline: a Character set up from a
// Recording's settings, its inputs played through it as the Playground plays them, each frame packed as the Timeline
// packs one, to keep in Global (review.mjs writeRecording) as a fix shown against what was reported.
import { pipelineOf, worldPose } from '../src/motion/runtimes/pipeline.js';
import { useNodeRuntime, nodeModelFile } from '../src/motion/runtimes/node.mjs';
import { loadModel, learns, controlModel } from '../src/motion/model.js';
import { createCharacter } from '../src/motion/runtime.js';
import { characterSetup, modesOf, withModes } from '../src/motion/characters.js';
import { ownBody, skeletonOf } from '../src/models/body.js';
import { routing } from '../src/motion/traversal/routing.js';
import { levelWorld } from '../src/engines/babylon/index.js';
import { createDoc, types } from '../src/core/doc.js';
import { syncScripts } from '../src/scripts/run.js';
import { CONTACT_POINTS } from '../src/motion/body.js';
import { CONTACTS, layoutOf, pack } from '../src/timeline/frame.js';
import { toBase64, fromBase64 } from '../src/timeline/recording.js';
import { gitVersion } from './review.mjs';
import '../src/motion/preset-library.js';
import '../src/store/saving.js';
import { libraries, defineLibrary, defineLibrarySource, openLibrary, resolve } from '../src/core/library.js';
import { lockOf, resolveThrough } from '../src/store/locks.js';
import { createBlobs } from '../src/store/blobs.js';
import { GLOBAL, folderArea, projectRoot, readProject } from '../server/blocks.js';
import { join } from 'node:path';

// Global's revisions area on disk, where a lock keeps the content it names
const globalBlobs = () => createBlobs(folderArea(join(GLOBAL, '.revisions')));
// settings' data's links as a lock (src/store/locks.js), their content kept in Global
export async function lockFor(data) {
  const { lock, values } = lockOf(data), blobs = globalBlobs();
  for (const block of values.values()) await blobs.put(block);
  return lock;
}
// the libraries a Recording's lock names resolving as it locked them (none when it has no lock): the keys not found
export const throughLock = (rec) => (rec.lock ? resolveThrough(rec.lock, globalBlobs().get) : []);

// Recording settings' data with each path=json set (numbers in a path index arrays), as trial.mjs and replay.mjs --set do
export function settled(data, sets) {
  const out = structuredClone(data);
  for (const set of sets) {
    const [path, value] = [set.slice(0, set.indexOf('=')), set.slice(set.indexOf('=') + 1)], keys = path.split('.');
    const parent = keys.slice(0, -1).reduce((o, k) => o?.[k], out);
    if (!parent) throw new Error(`no ${keys.slice(0, -1).join('.')} in the settings`);
    parent[keys.at(-1)] = JSON.parse(value);
  }
  return out;
}

// settings' data standing alone: the rules each linked Character follows from its library copied in, so a project
// written without links (a trial's) still follows every one
export function unlinked(data) {
  const out = structuredClone(data);
  for (const c of Object.values(out.characters ?? {})) for (const id of c.link ? c.rules ?? [] : []) {
    const rule = out.rules?.[id] ? null : libraries.get(c.link.library)?.block('rules', id);
    if (rule) (out.rules ??= {})[id] = structuredClone(rule);
  }
  return out;
}

// another project as a library, read from disk (project:<name>): a project made from a template links its example's
// datablocks, each as that project resolves it
const PROJECT_LIBRARY = 'project:';
defineLibrarySource(PROJECT_LIBRARY, (name) => {
  const blocks = readProject(projectRoot(name.slice(PROJECT_LIBRARY.length)));
  const block = (c, id) => { const b = blocks[c]?.[id]; if (!b?.link) return b; const { link, id: _, ...values } = resolve(types.get(c), { id, ...b }) ?? {}; return values; };
  return defineLibrary({ name, label: name, author: '', block, ids: (c) => Object.keys(blocks[c] ?? {}) });
});
const linkedLibraries = (data) => [...new Set(Object.values(data).flatMap((blocks) => Object.values(blocks ?? {})).map((b) => b?.link?.library).filter((l) => l?.startsWith(PROJECT_LIBRARY)))];

// the Character a Recording's settings set up ({ version, data }), in its level (a scene's id, or a level of its own:
// buildLevel's): { model, world, block, make(at, heading), doc: the data as read }
export async function setupOf(settings, runtime, level) {
  useNodeRuntime({ say: () => {} });
  await Promise.all(linkedLibraries(settings.data).map(openLibrary));
  const doc = createDoc(); doc.load(settings.data); syncScripts(doc.data.scripts);
  const block = doc.data.characters[runtime.split(':')[1]];
  const world = await levelWorld(typeof level === 'string' ? { world: level } : level);
  const modelOf = async (b) => { const pipeline = pipelineOf(doc.data, b.pipeline); return learns(pipeline) ? loadModel(await nodeModelFile(pipeline), { tier: b.detail }) : controlModel(doc.data.skeletons[skeletonOf(ownBody(b, doc.data), doc.data)]); };
  const model = withModes(await modelOf(block), Object.fromEntries(await Promise.all(modesOf(block, doc.data).map(async (m) => [m.block.id, await modelOf(m.block)]))));
  const make = ([x, , z], heading) => routing(createCharacter(model, { ...characterSetup(block, doc.data, model), position: [x, z], heading }), model, world);
  return { model, world, block, make, doc: doc.data };
}

// inputs ([dt, intent]) played through a character from `at` and `heading`, each frame packed as the Timeline packs it;
// camera(k, at, heading) gives frame k's camera ([target x, y, z, alpha, beta, radius, fov])
export function play({ model, world, block }, character, at, heading, inputs, camera) {
  const { names, parents } = model.skeleton, layout = layoutOf({ kind: `character ${block.id}`, joints: names.length, plausible: true, scale: true });
  const poses = new Float32Array(layout.stride * inputs.length), times = new Float64Array(inputs.length), notes = [];
  let t = 0, last = null;
  inputs.forEach(([dt, intent], k) => {
    const f = character.update(dt, { intent, world });
    f.root.delta.forEach((d, j) => (at[j] += d)); heading = f.root.heading;
    const now = character.inspect(), C = now.channels.length, kind = now.move?.kind ?? null;
    pack(layout, poses.subarray(k * layout.stride, (k + 1) * layout.stride), { joints: worldPose(model.skeleton, f.pose, at, heading).joints, rot: f.pose, at, heading, base: world.ground(at[0], at[2]),
      contact: CONTACTS.map((c) => now.channels[C - CONTACT_POINTS.length + CONTACT_POINTS.indexOf(c)] ?? 0), camera: camera(k, at, heading), scale: f.timeScale ?? 1, plausible: now.plausibility });
    const note = { name: kind ?? 'gait', kind, move: kind && { kind, clip: now.move.clip }, row: kind ? null : 'gait', set: 'character' };
    notes.push(JSON.stringify(note) === JSON.stringify(last) ? null : note); last = note;
    times[k] = t += dt;
  });
  return { layout, names, parents, inputs, notes, poses, times };
}
// played frames from frame `from` on as a Recording or a branch keeps them: inputs, notes (each null where it is as the
// frame before) and frames
export function track({ layout, inputs, notes, poses, times }, from = 0) {
  const kept = notes.slice(from); kept[0] = notes.slice(0, from + 1).findLast(Boolean);
  return { inputs: inputs.slice(from), notes: kept, readouts: [], frames: { count: inputs.length - from, times: toBase64(times.slice(from)), poses: toBase64(poses.slice(from * layout.stride)) } };
}

// a character at a Recording's start: its kept state, and the inputs that led there played ({ character, at, heading })
export function startOf(setup, rec) {
  if (!rec.start.state) throw new Error('the Recording kept no start state, so it cannot be replayed exactly');
  const { state, inputs: before } = rec.start.state, at = [...state.at], character = setup.make(at, state.heading);
  character.load(state.state);
  for (const [dt, intent] of before) character.update(dt, { intent, world: setup.world }).root.delta.forEach((v, k) => (at[k] += v));
  return { character, at, heading: state.heading };
}
// a Recording's inputs played again from its start under `setup`, as a branch of it labelled `label`
export function branchOf(setup, rec, label) {
  const { character, at, heading } = startOf(setup, rec), played = play(setup, character, at, heading, rec.inputs, keptCamera(rec));
  return { parent: -1, fork: 0, label, ...track(played, 1), series: {} };
}

// a Recording's frame k's camera, as it was seen
export const keptCamera = (recording) => {
  const layout = layoutOf(recording.layout), poses = fromBase64(recording.frames.poses), [a, b] = layout.offsets.camera;
  return (k) => Array.from(poses.subarray(Math.min(k, recording.frames.count - 1) * layout.stride + a, Math.min(k, recording.frames.count - 1) * layout.stride + b));
};

// a camera that follows the hips from the side of the way the body first faced
export const sideCamera = (heading) => (k, at) => [at[0], at[1] + 0.9, at[2], -heading, 1.35, 6, 0.8];

// a Recording of inputs played from a place, as the Timeline keeps one: its start state saved so it replays exactly;
// settings: the { version, data } it plays under (a reported Recording's, to show the same Character); with its lock
export async function recordingOf(setup, settings, { at, heading, inputs, level, note = '' }, camera = sideCamera(heading)) {
  const character = setup.make(at, heading), start = { position: [...at], heading, state: { state: { state: character.save(), at: [...at], heading, pose: [] }, inputs: [] } };
  const played = play(setup, character, [...at], heading, inputs, camera), { layout, names, parents } = played;
  return { note: `${note} (${gitVersion()})`.trim(), at: new Date().toISOString(), runtime: `character:${setup.block.id}`, level, layout: { kind: layout.kind, joints: layout.joints, tips: 0, plausible: true, scale: true },
    names: [...names], parents: [...parents], from: 0, duration: inputs.reduce((t, [dt]) => t + dt, 0), start, ...track(played), checks: [], series: {}, settings, lock: await lockFor(settings.data), branches: [], players: [] };
}
