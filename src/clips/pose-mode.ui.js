// Pose mode in the 3D Viewport: its Pose menu, and the sidebar's Pose and Pose Library panels while it is on
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { defineMenu, definePanel } from '@/ui/registry.js';
import { openMenu } from '@/ui/menu.js';
import { boneAt, bonesAt, clipPose, keyMarks, pointOf, poseMode } from './pose-mode.js';
import PoseModePanel from './PoseModePanel.vue';
import PoseLibraryPanel from './PoseLibraryPanel.vue';
import './pose-mode.commands.js';
import './pose-library.commands.js';
import './clip-ik.commands.js';
import './pin.commands.js';
import './inbetween.commands.js';
import IkPanel from './IkPanel.vue';

// (Blender's Pose menu, in its order)
defineMenu({ id: 'VIEW3D_MT_pose', label: 'Pose', items: () => [
  { menu: 'VIEW3D_MT_pose_transform' }, { menu: 'VIEW3D_MT_pose_clear' }, '-', { menu: 'VIEW3D_MT_pose_inbetweens' }, '-',
  { menu: 'VIEW3D_MT_pose_animation' }, '-',
  { menu: 'VIEW3D_MT_pose_ik' }, { menu: 'VIEW3D_MT_pose_pin' }, '-',
  'pose.copy', 'pose.paste', { command: 'pose.paste', input: { flipped: true }, label: 'Paste Pose Flipped' }, 'pose.from_frame',
] });
defineMenu({ id: 'VIEW3D_MT_pose_transform', label: 'Transform', items: () => [{ command: 'pose.translate', label: 'Move' }, { command: 'pose.rotate', label: 'Rotate' }, { command: 'pose.resize', label: 'Scale' }] });
defineMenu({ id: 'VIEW3D_MT_pose_clear', label: 'Clear Transform', items: () => [{ command: 'pose.loc_clear', label: 'Location' }, { command: 'pose.rot_clear', label: 'Rotation' }] });
defineMenu({ id: 'VIEW3D_MT_pose_animation', label: 'Animation', items: () => [
  'clip.key_insert', 'clip.key_delete', 'clip.key_interpolation_set', '-',
  { command: 'clip.key_jump', input: { next: true }, label: 'Jump to Next Keyframe' }, { command: 'clip.key_jump', input: { next: false }, label: 'Jump to Previous Keyframe' },
] });

// (Blender's Pose Context Menu, on a right click)
defineMenu({ id: 'VIEW3D_MT_pose_context', label: 'Pose', items: () => [
  'clip.key_insert', '-', 'pose.pin', 'pose.unpin', { menu: 'VIEW3D_MT_pose_space' }, '-', 'pose.ik_add', 'pose.ik_clear', '-',
  'pose.copy', 'pose.paste', { command: 'pose.paste', input: { flipped: true }, label: 'Paste Pose Flipped' }, '-', 'pose.push', 'pose.relax', 'pose.breakdown',
] });
defineCommand({ name: 'pose.context_menu', label: 'Pose Context Menu', describe: "Open pose mode's context menu at the pointer", effect: 'view', poll: () => poseMode.on,
  input: z.object({}), run: (_, __, event) => openMenu('VIEW3D_MT_pose_context', event?.x === undefined ? undefined : { x: event.x, y: event.y }), invoke: (_, __, event) => openMenu('VIEW3D_MT_pose_context', { x: event.x, y: event.y }) });

definePanel({ id: 'VIEW3D_PT_pose', editor: 'view3d', region: 'sidebar', category: 'Pose', label: 'Pose', poll: () => poseMode.on, component: PoseModePanel });
definePanel({ id: 'VIEW3D_PT_pose_ik', editor: 'view3d', region: 'sidebar', category: 'Pose', label: 'Inverse Kinematics', poll: () => poseMode.on, component: IkPanel });
definePanel({ id: 'VIEW3D_PT_pose_library', editor: 'view3d', region: 'sidebar', category: 'Pose', label: 'Pose Library', poll: () => poseMode.on, component: PoseLibraryPanel });

// (for scripts: pose mode's state, the Clip's pose at a time, its keys' times, a bone's joint on screen and the bone at a point)
globalThis.aya = { ...globalThis.aya, pose: { mode: poseMode, at: clipPose, keys: () => keyMarks.value, pointOf, boneAt, bonesAt } };
