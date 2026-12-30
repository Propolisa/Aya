// A Pipeline as a Gym runtime: a Character made by the runtime (createCharacter, contracts.js) plays
// a tape of intents against a World, and its Frames become a track as metrics.js reads one: the model's skeleton posed
// by forward kinematics, contact from footfall and liftoff events, the wrists' heights over the world, a move from an
// action's commit to its landing (with the Rule that played it).

// the runtime, registered by its module where it lives: createCharacter(model, { pipeline, layers, rules, styles }),
// loadModel(pipeline, tier, skeleton), the model file built for a Pipeline datablock at a level of detail (a synthesis that
// learns nothing: the control model of the Character's Skeleton), and setup(character,
// data, model), a Character datablock as createCharacter's options
import { turnToEngine, toEngine } from '../handedness.js';

let runtime = null;
export const useRuntime = (r) => { runtime = r; };
export const runtimeReady = () => !!runtime;

const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qrot = (q, v) => { const p = qmul(qmul(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]); return [p[0], p[1], p[2]]; };
const yaw = (h) => [0, Math.sin(h / 2), 0, Math.cos(h / 2)];

// world joint positions and rotations (xyzw) from a Frame's local rotations (4 floats a joint, the canonical skeleton's),
// parents before children, the root at `at` turned to `heading`: in the engine's axes, the canonical ones mirrored in x
// (handedness.js)
export function worldPose({ parents, rest }, pose, at, heading) {
  const rotations = [], joints = [];
  parents.forEach((p, j) => {
    const local = turnToEngine([pose[4 * j], pose[4 * j + 1], pose[4 * j + 2], pose[4 * j + 3]]), parentQ = p < 0 ? yaw(heading) : rotations[p];
    const offset = qrot(parentQ, toEngine(rest[j])), base = p < 0 ? at : joints[p];
    rotations[j] = qmul(parentQ, local); joints[j] = [base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]];
  });
  return { joints, rotations };
}

// a watched pose (the runtime's watched(): { pose, lift }) at a step's root ({ at, heading }), its hips lifted as the node has them
export const watchedAt = (step, { pose, lift }) => ({ at: [step.at[0], step.at[1] + lift, step.at[2]], heading: step.heading, pose });

// the things to touch a World lays (markup tagged touch), as a track lists them
export const touchesOf = (world) => (world.markup?.([0, 0, 0], Infinity) ?? []).filter((m) => m.tags.includes('touch')).map(({ name, centre: [x, y, z] }) => ({ name, x, y, z }));

// where each item the character moved ends: [x, z, its bottom's height]
const itemsAt = (things = {}) => Object.fromEntries(Object.entries(things).map(([name, t]) => [name, [t.at[0], t.at[2], t.at[1] - (t.size?.[1] ?? 0) / 2]]));

// a character's track as it plays, a step at a time, posing the model's skeleton (ModelHeader.skeleton); the row is the
// cycle that plays most, the phase its gait's, and things the items it moved;
// touches: the things to touch its world lists. add(dt, intent, frame, at, heading, state):
// a step the character took (state: its inspect()); track(): the track so far.
export function trackRecorder(skeleton, world) {
  const contact = {}, frames = [], wrists = ['RightWrist', 'LeftWrist'].map((n) => boneNamed(skeleton, n));
  let move = null;
  const add = (dt, intent, frame, at, heading, state = {}) => {
    for (const e of frame.events) {
      if (e.kind === 'footfall' || e.kind === 'liftoff') contact[e.part] = e.kind === 'footfall' ? 1 : 0;
      if (e.kind === 'commit') move = { kind: e.action ?? intent.action ?? 'move', clip: e.part ?? 'pipeline', ...(e.rule && { rule: e.rule }) };
      if (e.kind === 'land' && move) move = { ...move, landed: true };
    }
    // (a landed move keeps its label while its recovery plays)
    if (move?.landed && !state.move) move = null;
    const joints = worldPose(skeleton, frame.pose, at, heading).joints, hands = wrists.map((w) => joints[w][1] - world.ground(joints[w][0], joints[w][2]));
    frames.push({ dt, at: [...at], asked: intent.velocity ?? [0, 0], base: state.base ?? world.ground(at[0], at[2]), joints, contact: { ...contact }, hands, move, row: state.clip ?? null, phase: state.phase, things: state.things, plausibility: state.plausibility ?? null });
  };
  return { frames, add, track: () => ({ names: skeleton.names, parents: skeleton.parents, frames, end: itemsAt(frames.at(-1)?.things), touches: touchesOf(world) }) };
}

// plays a tape on a character and records its track, each step's frame and root place also handed to `each`
// (the root starts on the ground under the tape's start, as the character does, whatever height the tape gives)
export function recordCharacter(character, skeleton, tape, world, each = null) {
  const [x, y, z] = tape.start.position, at = [x, world.ground(x, z) ?? y, z], recorder = trackRecorder(skeleton, world);
  for (const [dt, intent] of tape.frames) {
    const frame = character.update(dt, { intent, world });
    frame.root.delta.forEach((d, k) => (at[k] += d));
    recorder.add(dt, intent, frame, at, frame.root.heading, character.inspect?.());
    each?.(dt, frame, at);
  }
  return recorder.track();
}

import { routing } from '../traversal/routing.js';
import { ownBody, skeletonOf } from '../../models/body.js';
import { boneNamed } from '../bones.js';

// a project's Pipeline datablock with its id (its key in the project), as its model file is named
export const pipelineOf = (data, id) => data.pipelines?.[id] && { ...data.pipelines[id], id };

const ready = () => { if (!runtime) throw new Error('the runtime is not built yet: no createCharacter registered (useRuntime)'); return runtime; };
const start = (tape) => ({ position: [tape.start.position[0], tape.start.position[2]], heading: tape.start.heading });

// a Pipeline datablock's tracks, a fresh character per tape, placed where the tape starts, so each starts as
// replays do
export async function recordPipeline(pipeline, tapes, world) {
  const model = await ready().loadModel(pipeline);
  return tapes.map((tape) => recordCharacter(routing(runtime.createCharacter(model, { pipeline, layers: pipeline.layers ?? [], ...start(tape) }), model, world), model.skeleton, tape, world));
}

// a Character datablock's tracks, from the project's data: its pipeline's model at its level of detail, its layers,
// styles and rules, a fresh character per tape (finding its way to a goal the tape asks for)
export async function recordCharacterBlock(character, data, tapes, world) {
  const pipeline = pipelineOf(data, character.pipeline); if (!pipeline) throw new Error(`the character's pipeline "${character.pipeline}" is not in the project`);
  const model = await ready().loadModel(pipeline, character.detail, data.skeletons?.[skeletonOf(ownBody(character, data), data)]), setup = runtime.setup(character, data, model);
  return tapes.map((tape) => recordCharacter(routing(runtime.createCharacter(model, { ...setup, ...start(tape) }), model, world), model.skeleton, tape, world));
}
