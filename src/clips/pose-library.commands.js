// The Pose Library's commands (poses.js): apply a pose to the Clip shown at the playhead, blended by an amount, copy and
// paste the pose shown, make a pose from the frame shown and a Clip from a pose. Each edit is one undoable step.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { parsePath } from '@/core/paths.js';
import { run, state } from '@/aya.js';
import { followed } from '@/playground/character.js';
import { Key, chosen, made, newKey, setIn } from './clips.commands.js';
import { keepIk, shownRig, targetsFollow } from './clip-ik.js';
import { ClipBody } from './clip.js';
import { clipEditor } from './editor.js';
import { clipAt, resolver, valueAt } from './library.js';
import { formatOf, keyPose, keysBody } from './formats.js';
import { keysToEdit, keptReadout } from './curves.commands.js';
import { isPose, mixed, valuesOf } from './poses.js';
import { PARTS, forget, keyedReady, poseMode, posed, restOf } from './pose-mode.js';
import { partnerOf } from '@/motion/handedness.js';

// the pose copied: a Clip of one frame, as Pose from Frame makes it
export const clipboard = { pose: null };
const Pose = z.string().optional().meta({ description: 'The pose Clip, by key; the pose copied when left out' });
const Amount = z.number().min(0).max(1).default(1).meta({ description: 'How far the pose is blended in, from the pose shown (1 all of it)' });
const Bones = z.array(z.string()).optional().meta({ description: 'The bones it acts on; the selected ones, else all it keys' });
const FPS = 30;

const shownPath = () => { const path = chosen.clip(); if (!path) throw new CommandError('no Clip shown in the Clip editor'); return path; };
const poseOf = (ctx, key) => {
  if (!key) { if (!clipboard.pose) throw new CommandError('no pose copied'); return clipboard.pose; }
  const clip = resolver(ctx.doc.data)(key); if (!clip) throw new CommandError(`no clip ${key}`);
  return clip;
};
// a pose's body flipped across the body's middle, as Blender's Paste Pose Flipped: each bone takes its partner's turn
// reflected in the side to side axis (w and x kept, y and z negated); the root keeps its place
function flipped(pose) {
  const body = pose.data.body; if (!body) throw new CommandError('the pose copied keys no body to flip');
  const sign = (c) => (c.part !== 'root' && c.index >= 2 ? -1 : 1), negated = (k) => ({ ...k, v: -k.v, ...(k.l && { l: [k.l[0], -k.l[1]] }), ...(k.r && { r: [k.r[0], -k.r[1]] }) });
  return { ...pose, data: { body: { ...body, parts: body.parts.map(partnerOf), fcurves: body.fcurves.map((c) => ({ ...c, part: partnerOf(c.part), keys: sign(c) > 0 ? c.keys : c.keys.map(negated) })) } } };
}
// the body parts picked: those named, else the selected bones (the root with the Hips), else every one given
const picked = (parts, bones = poseMode.selected) => (bones.length ? parts.filter((p) => bones.includes(p) || (p === 'root' && bones.includes('Hips'))) : parts);
// a kind of a Clip's data as keys (kept otherwise, kept as keys first), a new one when it has none
const keysOf = (ctx, path, clip, kind) => (clip.data[kind] ? keysToEdit(ctx, path, kind).body : { ...keysBody([], FPS), frames: 1 });

// a pose's values keyed into the shown Clip at the playhead, `amount` of the way from the pose shown
function apply(ctx, pose, { amount, bones, time = clipEditor.time }) {
  const path = shownPath(), data = ctx.doc.data, resolve = resolver(data), clip = clipAt(data, path), values = valuesOf(pose, resolve), now = valuesOf(clip, resolve, time), shown = posed();
  const keys = parsePath(path), kinds = Object.entries(values).filter(([, v]) => Object.keys(v).length);
  if (!kinds.length) throw new CommandError('the pose keys nothing');
  for (const [kind, parts] of kinds) {
    const names = kind === 'body' ? picked(Object.keys(parts), bones) : Object.keys(parts), from = (p) => (kind === 'body' ? shown[p] ?? restOf(p) : now[kind]?.[p]);
    if (names.length) setIn(ctx, [...keys, 'data', kind], keyPose(keysOf(ctx, path, clip, kind), time, Object.fromEntries(names.map((p) => [p, mixed(kind, p, from(p), parts[p], amount)]))));
  }
  const keyed = valueAt(ctx.doc.data, keys), skeleton = shownRig.skeleton(), followed = skeleton && values.body && targetsFollow(keyed, time, picked(Object.keys(values.body), bones), skeleton);
  if (followed && followed !== keyed) setIn(ctx, [...keys, 'data', 'points'], followed.data.points);
  keepIk(ctx, keys);
  forget();
  return path;
}

// the shown Clip at the playhead as a pose: its data sampled, its inputs and nodes kept; baked, the body as the
// Character shows it, its nodes' work in it
function poseFromFrame({ bones, bake }) {
  const path = shownPath(), data = state.value, resolve = resolver(data), clip = clipAt(data, path), now = valuesOf(clip, resolve, clipEditor.time), shown = posed();
  const character = bake && followed(), names = character?.model?.skeleton?.names;
  const bodyOf = (p) => { const b = names?.indexOf(p); return b >= 0 ? [3, 0, 1, 2].map((e) => character.pose[4 * b + e]) : shown[p]; };
  const parts = picked(bake ? PARTS.filter((p) => p !== 'root') : Object.keys(now.body ?? {}), bones);
  const kept = { ...now, body: Object.fromEntries(parts.map((p) => [p, bodyOf(p)])) };
  const instant = Object.fromEntries(Object.entries(kept).filter(([, v]) => Object.keys(v).length).map(([kind, v]) => [kind, keyPose({ ...keysBody([], FPS), frames: 1 }, 0, v)]));
  return ClipBody.parse({ data: instant, tags: ['pose'], ...(!bake && { inputs: clip.inputs, layers: clip.layers }) });
}

// (a kind's one frame held for `length` s: its keys' span extended)
function held(kind, d, length) {
  if (formatOf(d)?.id !== 'keys') throw new CommandError(`its ${kind} is kept as ${formatOf(d)?.id ?? 'something else'}, not keys`);
  return { ...d, frames: Math.round(length * d.fps) };
}

defineCommand({
  name: 'pose.apply', label: 'Apply Pose', effect: 'edit',
  describe: "Key a pose into the Clip shown at the playhead on the parts it keys (the selected bones of them, when any), blended from the pose shown by an amount, as Blender's Apply Pose and Blend Pose",
  input: z.object({ pose: Pose, amount: Amount, bones: Bones }),
  run: (ctx, { pose, amount, bones }) => apply(ctx, poseOf(ctx, pose), { amount, bones }),
  invoke: (_, input) => keyedReady().then(() => run('pose.apply', input)).catch(() => {}),
  readout: keptReadout,
});
defineCommand({
  name: 'pose.copy', label: 'Copy Pose', effect: 'view', describe: 'Copy the pose shown at the playhead (the selected bones, else all the Clip keys)',
  input: z.object({ bones: Bones }), poll: () => poseMode.on,
  run: (ctx, { bones }) => { clipboard.pose = poseFromFrame({ bones, bake: false }); return clipboard.pose.data.body?.parts.length ?? 0; },
});
defineCommand({
  name: 'pose.paste', label: 'Paste Pose', effect: 'edit', describe: 'Key the pose copied into the Clip shown at the playhead, blended by an amount; flipped, its body mirrored left to right (Ctrl Shift V)',
  input: z.object({ amount: Amount, bones: Bones, flipped: z.boolean().default(false).meta({ description: "Paste the body mirrored, each bone taking its partner's turn reflected" }) }), poll: () => poseMode.on,
  run: (ctx, { amount, bones, flipped: flip }) => apply(ctx, flip ? flipped(poseOf(ctx)) : poseOf(ctx), { amount, bones }),
  invoke: (_, input) => keyedReady().then(() => run('pose.paste', input)).catch(() => {}),
  readout: keptReadout,
});
defineCommand({
  name: 'pose.from_frame', label: 'Pose from Frame', effect: 'edit',
  describe: 'Make a pose: the Clip shown sampled at the playhead (the selected bones, else all it keys), its nodes kept live, or baked into it as the Character shows them',
  input: z.object({ key: Key.optional(), bones: Bones, bake: z.boolean().default(false).meta({ description: "Bake its nodes' work into the pose instead of keeping them" }) }),
  run: (ctx, { key = newKey().replace('clip-', 'pose-'), bones, bake }) => made(ctx, key, poseFromFrame({ bones, bake })),
});
defineCommand({
  name: 'pose.to_clip', label: 'New Clip from Pose', effect: 'edit', describe: 'Copy a pose into a new Clip that holds it for a while, its keys and nodes kept, to animate from',
  input: z.object({ pose: z.string().meta({ description: 'The pose Clip, by key' }), key: Key.optional(), length: z.number().positive().default(1).meta({ description: 's the new Clip spans' }) }),
  run: (ctx, { pose, key = newKey(), length }) => {
    const clip = poseOf(ctx, pose); if (!isPose(clip, resolver(ctx.doc.data))) throw new CommandError(`${pose} is not a pose`);
    const { id, name, link, ...body } = clip, path = made(ctx, key, { ...body, tags: body.tags.filter((t) => t !== 'pose'), data: Object.fromEntries(Object.entries(body.data).map(([kind, d]) => [kind, held(kind, d, length)])) });
    chosen.open(path);
    return path;
  },
});
