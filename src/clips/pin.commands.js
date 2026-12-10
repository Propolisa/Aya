// Pin, Unpin and Switch Space in pose mode (pin.js does the work): the selected hand or foot held over a range, as the
// time selection gives it, else the selected range marker, else from the playhead to the next key
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { parsePath } from '@/core/paths.js';
import { defineMenu } from '@/ui/registry.js';
import { toast } from '@/ui/toast.js';
import { GAME_SKELETON } from '@/motion/bones.js';
import { valueAt, resolver } from './library.js';
import { chosen, setIn } from './clips.commands.js';
import { poseMode } from './pose-mode.js';
import { clipEditor, shownClip, shownLength } from './editor.js';
import { state } from '@/aya.js';
import { markerEdit } from './marker-band.js';
import { isRange } from './markers.js';
import { formatOf, keyTimes } from './formats.js';
import { LIMBS, bonesOf, shownRig } from './clip-ik.js';
import { SPACE_NAMES, pinned, pinnedPose, pinsOf, spaceSwitched, unpinned } from './pin.js';

const Limbs = z.array(z.enum(Object.keys(LIMBS))).optional().meta({ description: 'The limbs; those the selected bones end when left out' });
const ClipPath = z.string().optional().meta({ description: "The Clip's data path; the Clip editor's Clip when left out" });

function clipOf(ctx, path = chosen.clip()) {
  const at = parsePath(path || ''), clip = at[0] === 'clips' && valueAt(ctx.doc.data, at);
  if (!clip) throw new CommandError('no Clip given or shown');
  return { at, clip, resolve: resolver(ctx.doc.data) };
}
const write = (ctx, at, was, clip) => ['data', 'markers', 'layers'].forEach((k) => { if (clip[k] !== was[k]) setIn(ctx, [...at, k], clip[k]); });
const rig = () => { const s = shownRig.skeleton(); if (!s) throw new CommandError('no Character shown to measure the limbs on'); return s; };
// the limbs whose hand or foot is selected
function endsSelected(limbs) {
  const out = limbs ?? Object.keys(LIMBS).filter((limb) => poseMode.selected.includes(bonesOf(limb).at(-1)));
  if (!out.length) throw new CommandError('select a hand or foot');
  return out;
}
// the range a pin holds over: the time selection, else the selected range marker, else the playhead to the next key
function rangeOf(clip) {
  if (clipEditor.span) return { range: [clipEditor.span.from, clipEditor.span.to] };
  const marker = (clip.markers ?? []).find((m) => markerEdit.selected.includes(m.id) && isRange(m));
  if (marker) return { marker: marker.id };
  const t = clipEditor.time, body = clip.data?.body, next = body && formatOf(body)?.id === 'keys' ? keyTimes(body).find((k) => k > t + 1e-6) : undefined;
  return { range: [t, next ?? shownLength.value] };
}

defineCommand({
  name: 'pose.pin', label: 'Pin', effect: 'edit',
  describe: "Hold the selected hands or feet still in the world over a range: the time selection, else the selected range marker, else from the playhead to the next key. A Two Bone IK node of the Clip applies during the range, easing in before it and out after. It holds in the world while the Clip plays alone; over the Character's own motion it travels with the Clip",
  input: z.object({ path: ClipPath, limbs: Limbs, range: z.tuple([z.number(), z.number()]).optional().meta({ description: 'The range in the Clip, s' }), marker: z.string().optional().meta({ description: 'A range marker to pin during, by id' }) }),
  poll: () => poseMode.on,
  run: (ctx, { path, limbs, range, marker }) => {
    const { at, clip, resolve } = clipOf(ctx, path), skeleton = rig(), over = range || marker ? { range, marker } : rangeOf(clip);
    if (over.range && over.range[1] - over.range[0] < 1e-3) throw new CommandError('the range is empty: select a time span or a range marker');
    const out = endsSelected(limbs).reduce((c, limb) => pinned(c, resolve, limb, over, skeleton), clip);
    write(ctx, at, clip, out);
    return pinsOf(out).at(-1).during.marker;
  },
});
defineCommand({
  name: 'pose.unpin', label: 'Unpin', effect: 'edit',
  describe: "Let go the selected hands' or feet's pins, and the range markers made for them",
  input: z.object({ path: ClipPath, limbs: Limbs }), poll: () => poseMode.on,
  run: (ctx, { path, limbs }) => { const { at, clip } = clipOf(ctx, path); write(ctx, at, clip, endsSelected(limbs).reduce(unpinned, clip)); },
});
defineCommand({
  name: 'pose.space_switch', label: 'Switch Space', effect: 'edit',
  describe: "From the playhead on, hold the selected hands' or feet's pins in another space (the Clip's, a bone such as the hips, or the world): the range splits there, the rest aiming where the limb is then, so it never pops",
  input: z.object({ path: ClipPath, limbs: Limbs, space: z.enum(['clip', 'world', 'socket']).meta({ description: "The Clip's own space, the world's (measured as if the Clip were placed at the origin), or a bone's", names: SPACE_NAMES }),
    socket: z.enum(GAME_SKELETON.names).default('Hips').meta({ description: 'The bone it is held by' }), time: z.number().optional().meta({ description: 's into the Clip; the playhead when left out' }) }),
  poll: () => poseMode.on,
  run: (ctx, { path, limbs, space, socket, time = clipEditor.time }) => {
    const { at, clip, resolve } = clipOf(ctx, path), skeleton = rig();
    let out = clip; const pops = [];
    for (const limb of endsSelected(limbs)) {
      const done = spaceSwitched(out, resolve, limb, time, { space, socket }, skeleton);
      if (!done) throw new CommandError(`the ${LIMBS[limb].toLowerCase()} has no pin at the playhead`);
      out = done.clip; pops.push(done.pop);
    }
    write(ctx, at, clip, out);
    const worst = { kept: Math.max(...pops.map((p) => p.kept)), measured: Math.max(...pops.map((p) => p.measured)) };
    toast(`Switched to ${space === 'socket' ? socket : SPACE_NAMES[space]}: no pop (it would have jumped ${worst.kept.toFixed(1)} cm)`);
    return worst;
  },
});

defineCommand({
  name: 'clip.constraint_mute', label: 'Mute Constraint', effect: 'edit',
  describe: 'Mute or unmute the node a range marker applies during (a pin): muted, its range shows dimmed',
  input: z.object({ path: ClipPath, marker: z.string().meta({ description: "The range marker's id" }), muted: z.boolean() }),
  run: (ctx, { path, marker, muted }) => {
    const { at, clip } = clipOf(ctx, path), i = (clip.layers ?? []).findIndex((l) => l.during?.marker === marker);
    if (i < 0) throw new CommandError('no node applies during that marker');
    setIn(ctx, [...at, 'layers', i, 'enabled'], !muted);
  },
});

const SPACES = ['Hips', 'Chest', 'Head', 'RightWrist', 'LeftWrist'];
defineMenu({ id: 'VIEW3D_MT_pose_space', label: 'Switch Space', items: () => [
  { command: 'pose.space_switch', input: { space: 'clip' }, label: 'Clip' },
  ...SPACES.map((socket) => ({ command: 'pose.space_switch', input: { space: 'socket', socket }, label: socket })), '-',
  { command: 'pose.space_switch', input: { space: 'world' }, label: 'World' },
] });
defineMenu({ id: 'VIEW3D_MT_pose_pin', label: 'Pin', items: () => ['pose.pin', 'pose.unpin', { menu: 'VIEW3D_MT_pose_space' }] });

// (for scripts: a joint of the shown Clip at its played time t, with its pins or without, in its space)
const jointAt = (t, bone, pins) => { const clip = shownClip.value, skeleton = rig(); return pinnedPose(clip, resolver(state.value), t, skeleton, pins ? pinsOf(clip) : []).at[skeleton.names.indexOf(bone)]; };
globalThis.aya = { ...globalThis.aya, pins: { at: (t, bone) => jointAt(t, bone, true), free: (t, bone) => jointAt(t, bone, false) } };
