// Selecting bones in pose mode, as Blender's: a click (pose-mode.js), Box, Circle and Lasso (B, C, Ctrl right drag, or
// the toolbar's select tools on a left drag) through the shared selection gestures (ui/input/select.commands.js), and
// the Select menu's relations: More and Less, Parent and Child, Upstream to the root and Downstream to the ends, Mirror
// and Linked. Every selection is the bones' names, the active one kept while it stays selected.
import { watchEffect } from 'vue';
import { GAME_SKELETON } from '@/motion/bones.js';
import { partnerOf } from '@/motion/handedness.js';
import { defineSelection } from '@/ui/input/select.commands.js';
import { viewHere } from '@/viewport/instances.js';
import { activeTool } from '@/ui/tools.commands.js';
import { boneAt, pointOf, poseMode } from './pose-mode.js';

const { names: BONES, parents: PARENTS } = GAME_SKELETON;
// (a joint's box on screen, px either side, for the gestures' tests)
const NEAR = 3;
export const selectBones = (names) => {
  const kept = BONES.filter((n) => names.includes(n));
  Object.assign(poseMode, { selected: kept, active: kept.includes(poseMode.active) ? poseMode.active : kept.at(-1) ?? '' });
};
defineSelection('pose-bones', {
  selected: () => poseMode.selected,
  select: selectBones,
  hits: (test) => BONES.filter((n) => { const p = pointOf(n, viewHere()); return p && test({ left: p[0] - NEAR, right: p[0] + NEAR, top: p[1] - NEAR, bottom: p[1] + NEAR }); }),
  keyAt: (x, y) => boneAt(x, y) || undefined,
});

// ---- relations, each from the selection
const children = (b) => PARENTS.flatMap((p, c) => (p === b ? [c] : []));
const index = (names) => names.map((n) => BONES.indexOf(n)).filter((b) => b >= 0);
const up = (b) => { const out = []; for (let q = PARENTS[b]; q >= 0; q = PARENTS[q]) out.push(q); return out; };
const down = (b) => children(b).flatMap((c) => [c, ...down(c)]);
// (a limb's bones: from the branch above it to its ends)
const limb = (b) => { let top = b; while (PARENTS[top] >= 0 && children(PARENTS[top]).length === 1) top = PARENTS[top]; return [top, ...down(top)]; };
export const RELATIONS = {
  more: (bs) => bs.flatMap((b) => [b, ...children(b), ...(PARENTS[b] >= 0 ? [PARENTS[b]] : [])]),
  less: (bs) => bs.filter((b) => [PARENTS[b], ...children(b)].every((n) => n < 0 || bs.includes(n))),
  parent: (bs) => bs.map((b) => (PARENTS[b] >= 0 ? PARENTS[b] : b)),
  child: (bs) => bs.flatMap((b) => children(b).slice(0, 1).concat(children(b).length ? [] : [b])),
  extend_parent: (bs) => [...bs, ...bs.map((b) => PARENTS[b]).filter((b) => b >= 0)],
  extend_child: (bs) => [...bs, ...bs.flatMap(children)],
  upstream: (bs) => [...bs, ...bs.flatMap(up)],
  downstream: (bs) => [...bs, ...bs.flatMap(down)],
  mirror: (bs) => bs.map((b) => BONES.indexOf(partnerOf(BONES[b]))).filter((b) => b >= 0),
  extend_mirror: (bs) => [...bs, ...bs.map((b) => BONES.indexOf(partnerOf(BONES[b]))).filter((b) => b >= 0)],
  linked: (bs) => bs.flatMap(limb),
};
export const relate = (relation) => selectBones([...new Set(RELATIONS[relation](index(poseMode.selected)))].map((b) => BONES[b]));

// On an instance: while pose mode is on its canvas is the bones' selection, and the toolbar's select tools act on it
export const TOOL_KEYMAPS = { 'builtin.select_box': 'Pose Tool: Select Box', 'builtin.select_circle': 'Pose Tool: Select Circle', 'builtin.select_lasso': 'Pose Tool: Select Lasso' };
export function startPoseSelect(view) {
  watchEffect(() => {
    const el = view.canvas, keymap = poseMode.on && TOOL_KEYMAPS[activeTool('view3d')?.id];
    if (poseMode.on) el.dataset.select = 'pose-bones'; else delete el.dataset.select;
    if (keymap) el.dataset.keymap = keymap; else delete el.dataset.keymap;
  });
}
