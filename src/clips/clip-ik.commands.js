// IK in a Clip from pose mode, as Blender's: Add IK to Bone (Shift I) and Clear IK (Ctrl Alt I) on the selected bones'
// limbs, and each limb's influence (clip-ik.js does the work)
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { parsePath } from '@/core/paths.js';
import { defineMenu } from '@/ui/registry.js';
import { frameOf } from '@/playground/character.js';
import { eachView, viewHere } from '@/viewport/instances.js';
import { valueAt } from './library.js';
import { chosen, setIn } from './clips.commands.js';
import { keysToEdit, keptReadout } from './curves.commands.js';
import { keyedReady, poseMode } from './pose-mode.js';
import { run } from '@/aya.js';
import { LIMBS, bonesOf, ikLimbs, keepIk, shownRig, withIk, withInfluence, withoutIk } from './clip-ik.js';

shownRig.skeleton = () => [viewHere(), ...eachView()].map((v) => v && frameOf(v.followed())?.skeleton).find(Boolean) ?? null;
const Limbs = z.array(z.enum(Object.keys(LIMBS))).optional().meta({ description: 'The limbs; those of the selected bones when left out' });
const ClipPath = z.string().optional().meta({ description: "The Clip's data path; the Clip editor's Clip when left out" });
const limbsOf = (bones) => Object.keys(LIMBS).filter((limb) => bonesOf(limb).some((b) => bones.includes(b)));

function clipOf(ctx, path = chosen.clip()) {
  const at = parsePath(path || ''), clip = at[0] === 'clips' && valueAt(ctx.doc.data, at);
  if (!clip) throw new CommandError('no Clip given or shown');
  return { at, clip };
}
const write = (ctx, at, was, clip) => ['data', 'inputs', 'layers'].forEach((k) => { if (clip[k] !== was[k]) setIn(ctx, [...at, k], clip[k]); });
function chosenLimbs(limbs) {
  const out = limbs ?? limbsOf(poseMode.selected);
  if (!out.length) throw new CommandError('select a bone of an arm or leg');
  return out;
}

defineCommand({
  name: 'pose.ik_add', label: 'Add IK to Bone', effect: 'edit',
  describe: "Add IK to the selected bones' arms or legs, as Blender's: each hand or foot held on a target keyed in the Clip, its elbow or knee bending to reach it. G on the hand or foot then moves its target, and moving the body keeps it there",
  input: z.object({ path: ClipPath, limbs: Limbs }), poll: () => poseMode.on,
  run: (ctx, { path, limbs }) => {
    const skeleton = shownRig.skeleton(), chosenOnes = chosenLimbs(limbs);
    if (!skeleton) throw new CommandError('no Character shown to measure the limbs on');
    keysToEdit(ctx, path);
    const { at, clip } = clipOf(ctx, path), added = chosenOnes.filter((l) => !ikLimbs(clip).includes(l));
    write(ctx, at, clip, added.reduce((c, limb) => withIk(c, limb, skeleton), clip));
    return added;
  },
  invoke: (_, input) => keyedReady().then(() => run('pose.ik_add', input)).catch(() => {}),
  readout: keptReadout,
});
defineCommand({
  name: 'pose.ik_clear', label: 'Clear IK', effect: 'edit',
  describe: "Clear IK from the selected bones' arms or legs: the pose stays as solved, its keys turning the limb as IK did",
  input: z.object({ path: ClipPath, limbs: Limbs }), poll: () => poseMode.on,
  run: (ctx, { path, limbs }) => {
    const { at, clip } = clipOf(ctx, path), cleared = chosenLimbs(limbs).filter((l) => ikLimbs(clip).includes(l));
    write(ctx, at, clip, cleared.reduce(withoutIk, clip));
    return cleared;
  },
});
defineCommand({
  name: 'pose.ik_influence', label: 'IK Influence', effect: 'edit',
  describe: "How much a limb's IK holds its end on its target, 0 to 1, as a constraint's Influence",
  input: z.object({ path: ClipPath, limb: z.enum(Object.keys(LIMBS)), influence: z.number().min(0).max(1) }), poll: () => poseMode.on,
  run: (ctx, { path, limb, influence }) => {
    const { at, clip } = clipOf(ctx, path);
    if (!ikLimbs(clip).includes(limb)) throw new CommandError(`the ${LIMBS[limb]} has no IK`);
    write(ctx, at, clip, withInfluence(clip, limb, influence));
    keepIk(ctx, at);
  },
});

defineMenu({ id: 'VIEW3D_MT_pose_ik', label: 'Inverse Kinematics', items: () => ['pose.ik_add', 'pose.ik_clear'] });
