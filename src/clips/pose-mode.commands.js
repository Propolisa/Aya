// Pose mode's commands: turn it on and off, pick bones, turn and move them, and key the pose into the Clip editor's Clip
// (insert, delete, interpolation, move in time, jump between keys), each key change one undoable step
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run } from '@/aya.js';
import { openMenu } from '@/ui/menu.js';
import { defineMenu } from '@/ui/registry.js';
import { RELATIONS, relate, selectBones } from './pose-select.js';
import { componentChosen, shownComponents } from './motion-components.js';
import { graphEdit } from './graph-keys.js';
import { setIn } from './clips.commands.js';
import { keepIk } from './clip-ik.js';
import { clipEditor } from './editor.js';
import { playClip, seekClip } from './clock.js';
import { paintTarget } from '@/viewport/weight-paint.js';
import { editsOf, keyPose, keyTimes, removeKeys, setInterpolation, withEdits } from './formats.js';
import { curvesHere } from './paths.js';
import { keysToEdit, keptReadout } from './curves.commands.js';
import { toolSettings } from './tool-settings.js';
import { PARTS, keyedReady, autoKeyed, bonesAt, boneClicked, forget, keyMarks, moveModal, moved, pick, poseMode, posed, restOf, rotateModal, setLive, turned } from './pose-mode.js';

const on = () => poseMode.on;
const Bones = z.array(z.string()).optional().meta({ description: 'Bones by name; the selected ones when left out' });
const ClipPath = z.string().optional().meta({ description: "The Clip's data path; the Clip editor's Clip when left out" });
const Time = z.number().min(0).optional().meta({ description: 'Seconds into the Clip; the playhead when left out' });
const INTERPS = ['constant', 'linear', 'bezier'];

defineCommand({
  name: 'pose.mode_toggle', label: 'Pose Mode', effect: 'view',
  describe: "Pose the Clip editor's Clip in the 3D Viewport, as Blender's pose mode: click a bone, R turns it, G moves the root, I keys the pose",
  input: z.object({ on: z.boolean().optional() }),
  poll: () => poseMode.on || !!clipEditor.path,
  run: (_, input) => { poseMode.on = input.on ?? !poseMode.on; if (poseMode.on) { paintTarget(null); playClip(false); } },
});
defineCommand({
  name: 'pose.select', label: 'Select Bone', effect: 'view',
  describe: 'Select a bone, the joint or bone under the pointer when none is named; extend adds it, makes it active, or lets the active one go',
  input: z.object({ bone: z.string().optional(), extend: z.boolean().default(false) }),
  poll: on,
  run: (_, { bone = '', extend }) => pick(bone, extend),
  invoke: (_, input, event) => run('pose.select', { ...input, bone: input.bone ?? (event ? boneClicked(event.x, event.y) : '') }).catch(() => {}),
});
defineCommand({
  name: 'pose.select_all', label: 'Select All Bones', effect: 'view', describe: 'Select every bone, none, the others (invert), or toggle',
  input: z.object({ action: z.enum(['select', 'deselect', 'invert', 'toggle']).default('toggle') }),
  poll: on,
  run: (_, { action }) => {
    if (action === 'invert') return selectBones(PARTS.slice(1).filter((n) => !poseMode.selected.includes(n)));
    const all = action === 'select' || (action === 'toggle' && !poseMode.selected.length);
    Object.assign(poseMode, { selected: all ? PARTS.slice(1) : [], active: all ? poseMode.active || 'Hips' : '' });
  },
});
const RELATION_LABELS = { more: 'More', less: 'Less', parent: 'Parent', child: 'Child', extend_parent: 'Extend Parent', extend_child: 'Extend Child', upstream: 'Upstream', downstream: 'Downstream', mirror: 'Select Mirror', extend_mirror: 'Select Mirror, Extend', linked: 'Linked' };
defineCommand({
  name: 'pose.select_relation', label: 'Select Related', effect: 'view',
  describe: 'Select bones by their relation to those selected: More and Less (a bone further or nearer), Parent and Child, Upstream (to the root) and Downstream (to the ends), Mirror (the other side) and Linked (the whole limb)',
  input: z.object({ relation: z.enum(Object.keys(RELATIONS)) }),
  poll: () => poseMode.on && poseMode.selected.length > 0,
  run: (_, { relation }) => { relate(relation); return poseMode.selected; },
});
defineCommand({
  name: 'pose.select_component', label: 'Select Component', effect: 'view',
  describe: "Select a component of the Clip's core motion: its bones in pose mode and its channels in the Graph Editor, an edit kept to those channels; none to edit freely again",
  input: z.object({ component: z.number().int().min(0).nullable() }),
  poll: () => poseMode.on && shownComponents.value.length > 0,
  run: (_, { component }) => {
    const c = component == null ? null : shownComponents.value[component];
    if (component != null && !c) throw new CommandError(`no component ${component + 1}`);
    componentChosen.value = c;
    if (!c) return null;
    selectBones(c.parts.map((p) => (p === 'root' ? 'Hips' : p)));
    graphEdit.channels = [...c.channels];
    return c.parts;
  },
});
const percent = (share) => `${Math.round(100 * share)}%`;
defineMenu({ id: 'VIEW3D_MT_select_component', label: 'Component', items: () => [
  ...shownComponents.value.map((c) => ({ command: 'pose.select_component', input: { component: c.id }, label: `${c.label}  ${percent(c.share)}  ${c.parts.slice(0, 3).join(', ')}${c.parts.length > 3 ? ', ...' : ''}`, checked: componentChosen.value?.id === c.id })),
  '-', { command: 'pose.select_component', input: { component: null }, label: 'Any Channel', checked: !componentChosen.value },
] });
defineMenu({ id: 'VIEW3D_MT_select_pose', label: 'Select', items: () => [
  { command: 'pose.select_all', input: { action: 'select' }, label: 'All' }, { command: 'pose.select_all', input: { action: 'deselect' }, label: 'None' },
  { command: 'pose.select_all', input: { action: 'invert' }, label: 'Invert' }, '-', 'ui.select_box', 'ui.select_circle', 'ui.select_lasso', '-',
  ...['more', 'less'].map((relation) => ({ command: 'pose.select_relation', input: { relation }, label: RELATION_LABELS[relation] })), '-',
  ...['parent', 'child', 'extend_parent', 'extend_child'].map((relation) => ({ command: 'pose.select_relation', input: { relation }, label: RELATION_LABELS[relation] })), '-',
  ...['upstream', 'downstream', 'linked'].map((relation) => ({ command: 'pose.select_relation', input: { relation }, label: RELATION_LABELS[relation] })), '-',
  ...['mirror', 'extend_mirror'].map((relation) => ({ command: 'pose.select_relation', input: { relation }, label: RELATION_LABELS[relation] })), '-',
  { menu: 'VIEW3D_MT_select_component' },
] });

const pose = (values) => { setLive(values); autoKeyed(Object.keys(values)); return Object.keys(values); };
defineCommand({
  name: 'pose.rotate', label: 'Rotate Bones', effect: 'view',
  describe: 'Turn the selected bones, each about its joint: by an angle about the view or an axis, global or the bone\'s own; from the interface the pointer turns them. Posed, not keyed: I keys it',
  input: z.object({ angle: z.number().optional().meta({ description: 'Degrees' }), axis: z.enum(['view', 'X', 'Y', 'Z']).default('view'), space: z.enum(['global', 'local']).default('global') }),
  poll: () => poseMode.on && poseMode.selected.length > 0,
  run: (_, { angle = 0, axis, space }) => pose(turned({ angle: (angle * Math.PI) / 180, axis, space })),
  // (from the interface, Blender's: the bones turned exactly, I keys them; with Temporal Editing, written into the Clip
  // over the frames it reaches)
  invoke: (_, input) => (input.angle === undefined ? (toolSettings.temporal && curvesHere()?.transformBones('rotate')) || rotateModal() : run('pose.rotate', input).catch(() => {})),
});
defineCommand({
  name: 'pose.translate', label: 'Move Root', effect: 'view',
  describe: "Move the Clip's root, the whole body, by metres in the 3D Viewport's axes; from the interface the pointer moves it. Posed, not keyed: I keys it",
  input: z.object({ offset: z.tuple([z.number(), z.number(), z.number()]).optional() }),
  poll: on,
  run: (_, { offset = [0, 0, 0] }) => pose(moved(offset)),
  // (from the interface: the hips alone move exactly, I keys them, as Blender's; another bone is grabbed with Auto IK, and
  // with Temporal Editing the hips too, written into the Clip over the frames it reaches)
  invoke: (_, input) => (input.offset === undefined ? (poseMode.selected.length && (toolSettings.temporal || poseMode.selected.join() !== 'Hips') && curvesHere()?.transformBones('grab')) || moveModal() : run('pose.translate', input).catch(() => {})),
});
defineCommand({
  name: 'pose.resize', label: 'Scale Bones', effect: 'view',
  describe: 'Scale the joints of the selected bones about their middle, their chains following, written into the Clip over the frames Temporal Editing reaches',
  input: z.object({}), poll: () => poseMode.on && poseMode.selected.length > 1,
  run: () => {}, invoke: () => curvesHere()?.transformBones('scale'),
});
defineCommand({
  name: 'pose.tweak', label: 'Tweak Bone', effect: 'view',
  describe: 'Drag a bone in pose mode: it is selected (the selection kept when it is in it) and moved with the pointer, its chain following as Auto IK; the release keeps it in the Clip',
  input: z.object({}), poll: () => poseMode.on,
  run: () => {},
  invoke: (_, __, event) => {
    // (the selected bone under the pointer when one is, so a drag takes what was picked where bones overlap)
    const under = event ? bonesAt(event.x, event.y) : [], bone = under.find((b) => poseMode.selected.includes(b)) ?? under[0]; if (!bone) return false;
    if (!poseMode.selected.includes(bone)) pick(bone, false);
    return curvesHere()?.transformBones('grab', true) ?? false;
  },
});
defineCommand({
  name: 'pose.rot_clear', label: 'Clear Rotation', effect: 'view', describe: 'Turn the selected bones back to the rest pose',
  input: z.object({ bones: Bones }),
  poll: on,
  run: (_, { bones = poseMode.selected }) => pose(Object.fromEntries(bones.map((n) => [n, restOf(n)]))),
});
defineCommand({
  name: 'pose.loc_clear', label: 'Clear Location', effect: 'view', describe: 'Move the root back to where it stands at rest',
  input: z.object({}),
  poll: on,
  run: () => pose({ root: restOf('root') }),
});

// the parts a key command acts on: those named, else the selected bones, with the root when the Hips are selected
const partsOf = (bones = poseMode.selected) => [...(bones.includes('Hips') ? ['root'] : []), ...bones].filter((p, i, all) => PARTS.includes(p) && all.indexOf(p) === i);
const Values = z.record(z.string(), z.array(z.number())).optional().meta({ description: 'Each part\'s value (a bone\'s turn w x y z, the root\'s place x y z); the pose shown when left out' });

defineCommand({
  name: 'clip.key_insert', label: 'Insert Keyframe', effect: 'edit',
  describe: "Key the selected bones' pose (or the parts given) into the Clip at the playhead; a Clip kept otherwise is kept as keys first, within the Tolerance",
  input: z.object({ path: ClipPath, time: Time, bones: Bones, values: Values, interp: z.enum(INTERPS).optional().meta({ description: "The new keys' interpolation; the Clip's own, or Bezier" }) }),
  poll: on,
  run: (ctx, { path, time = clipEditor.time, bones, values, interp }) => {
    const shown = values ?? posed(), parts = values ? Object.keys(values) : partsOf(bones);
    if (!parts.length) throw new CommandError('no bones selected');
    const { at, body } = keysToEdit(ctx, path);
    setIn(ctx, at, keyPose(body, time, Object.fromEntries(parts.map((p) => [p, shown[p]])), interp ? { interp } : {}));
    keepIk(ctx, at.slice(0, -2));
    forget(parts);
    return parts;
  },
  invoke: (_, input) => keyedReady().then(() => run('clip.key_insert', input)).catch(() => {}),
  readout: keptReadout,
});
defineCommand({
  name: 'clip.key_delete', label: 'Delete Keyframes', effect: 'edit',
  describe: "Delete the selected bones' keys (or the parts given) at the playhead",
  input: z.object({ path: ClipPath, time: Time, bones: Bones }),
  poll: on,
  run: (ctx, { path, time = clipEditor.time, bones }) => {
    const parts = partsOf(bones);
    if (!parts.length) throw new CommandError('no bones selected');
    const { at, body } = keysToEdit(ctx, path);
    setIn(ctx, at, removeKeys(body, time, parts));
    keepIk(ctx, at.slice(0, -2));
    forget(parts);
  },
});
defineCommand({
  name: 'clip.key_interpolation_set', label: 'Interpolation Mode', effect: 'edit',
  describe: "Set how the selected bones' keys (or the parts given) go to the next: Constant holds, Linear goes straight, Bezier eases",
  input: z.object({ path: ClipPath, interp: z.enum(INTERPS), bones: Bones }),
  poll: on,
  run: (ctx, { path, interp, bones }) => {
    const parts = partsOf(bones);
    if (!parts.length) throw new CommandError('no bones selected');
    const { at, body } = keysToEdit(ctx, path);
    setIn(ctx, at, setInterpolation(body, parts, keyTimes(body, parts), interp));
  },
  invoke: (_, input) => {
    if (input.interp) return run('clip.key_interpolation_set', input).catch(() => {});
    openMenu(INTERPS.map((interp) => ({ label: interp[0].toUpperCase() + interp.slice(1), run: () => run('clip.key_interpolation_set', { ...input, interp }).catch(() => {}) })), undefined, { title: 'Set Keyframe Interpolation' });
  },
});
defineCommand({
  name: 'clip.keys_move', label: 'Move Keyframes', effect: 'edit',
  describe: "Move every key at a time (the selected bones' only, when bones are given) to another time",
  input: z.object({ path: ClipPath, from: z.number().min(0), to: z.number().min(0), bones: Bones }),
  run: (ctx, { path, from, to, bones }) => {
    const { at, body } = keysToEdit(ctx, path), parts = bones ? partsOf(bones) : PARTS, near = (k, t) => Math.abs(k.t - t) < 0.5 / body.fps;
    if (!keyTimes(body, parts).some((t) => near({ t }, from))) throw new CommandError(`no keys at ${from} s`);
    // (each key moved whole, its interpolation and handles kept; one already at the new time gives way)
    const moved = (keys) => (keys.some((k) => near(k, from)) ? keys.filter((k) => !near(k, to) || near(k, from)).map((k) => (near(k, from) ? { ...k, t: to } : k)).sort((a, b) => a.t - b.t) : keys);
    setIn(ctx, at, withEdits(body, editsOf(body).map((c) => (parts.includes(c.part) ? { ...c, keys: moved(c.keys) } : c))));
  },
});
defineCommand({
  name: 'clip.key_jump', label: 'Jump to Keyframe', effect: 'view', describe: 'Move the playhead to the next key, or the one before',
  input: z.object({ next: z.boolean().default(true) }),
  poll: () => poseMode.on && keyMarks.value.length > 0,
  run: (_, { next }) => {
    const times = keyMarks.value.map((k) => k.t), t = clipEditor.time;
    const to = next ? times.find((k) => k > t + 1e-4) : times.findLast((k) => k < t - 1e-4);
    if (to === undefined) throw new CommandError(`no key ${next ? 'after' : 'before'} the playhead`);
    seekClip(to);
  },
});
