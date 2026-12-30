// A Body's Collider fitted to the followed Character's model: shapes on its bones from the vertices they carry, in its
// bind pose, added to the Body's geometry stack or put in place of its Collider's shapes. One data.set, so one undo.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { setPath } from '@/core/builtins.js';
import { viewHere } from '@/viewport/instances.js';
import { colliderPick, colliderView } from './colliders.js';
import { AYA_CONTROLS, AYA_DETAILS, bodySeen, FIT_METHODS, shapeOn, SMOOTHING } from './collider-fit.js';
import { HEADS } from '../models/heads.js';
import { LIMITS, tuned } from './aya/index.js';
import { newer } from './aya/older.js';
import { bared, necked, neckedAs } from './aya/neck.js';
import { asPeople } from './aya/trunk.js';
import { Body as Bodies } from '../models/body.js';
import { fitModelOf } from '../wearables/input.js';
import { edit } from '@propolisa/sdf';
import { shapesOf } from './collider.js';

// (told here, where Aya is loaded, so an engine's runtime, which reads Bodies too, stays without it)
Bodies.migrate = newer;
const B = () => globalThis.BABYLON;

export const FitInput = z.object({
  body: z.string().meta({ ref: 'bodies', description: 'The Body to fit a Collider to; the followed Character must show it' }),
  method: z.enum(Object.keys(FIT_METHODS)).default('aya').meta({ title: 'Method', names: Object.fromEntries(Object.entries(FIT_METHODS).map(([k, m]) => [k, m.label])) }),
  detail: z.enum(Object.keys(AYA_DETAILS)).default('full').meta({ title: 'Detail', names: AYA_DETAILS, description: "Aya's level of detail: Full every bone and muscle that shows, Medium what light finds, Low the masses and the outline" }),
  exact: z.boolean().default(false).meta({ title: 'Exact Face', description: "Aya's face settled on the model's own, shape by shape: up to a minute. The characters Aya comes with have theirs already" }),
  people: z.boolean().default(true).meta({ title: "People's Trunk", description: "Aya's trunk held to the line people have, front, back and sides, at its own size: a model in clothes has their folds in it otherwise. Off: as the model is, for what is no person" }),
  smoothing: z.enum(Object.keys(SMOOTHING)).default('uniform').meta({ title: 'Smoothing', names: { uniform: 'One Blend', radius: 'By Radius' },
    description: 'One Blend: every shape meets its neighbours within Blend. By Radius: Blend is a share of each shape\'s smaller radius' }),
  blend: z.number().min(0).max(1).default(0.03).meta({ title: 'Blend', step: 0.005, description: 'How far shapes melt into each other where they meet: metres, or a share of the radius By Radius' }),
});

// (looked at once for a model and what is worn on it)
const models = new WeakMap();
/** the followed Character's skinned meshes, as its body is under its clothes, and bind-pose skeleton as plain arrays, or
 * null without a model */
export const modelOf = (p) => {
  const meshes = p?.bound?.model.meshes ?? [], parts = (p?.bound?.geometry?.applied ?? []).map((a) => a.state?.bodyPart).filter(Boolean), was = models.get(meshes);
  if (was && was.parts.length === parts.length && was.parts.every((q, i) => q === parts[i])) return was.model;
  // (a mesh as drawn, with what a part of the body worn over it leaves out: what of that is hidden, bodySeen tells)
  const whole = (m) => { const drawn = m.getIndices(), own = p.bound.geometry?.originals?.get(m), hidden = parts.map((q) => q.hidden[m.name]).filter(Boolean); if (!own || !hidden.length) return drawn; const seen = new Set(); for (let t = 0; t < drawn.length; t += 3) seen.add(`${drawn[t]} ${drawn[t + 1]} ${drawn[t + 2]}`); return Array.from(own).filter((_, i) => { const t = i - (i % 3), c = [own[t], own[t + 1], own[t + 2]]; return seen.has(c.join(' ')) || hidden.some((h) => c.every((v) => h[v])); }); };
  const fit = fitModelOf(meshes, whole), model = fit && { ...fit, meshes: bodySeen(fit.meshes, parts) }; if (model) models.set(meshes, { parts, model }); return model;
};

defineCommand({
  name: 'collider.fit', label: 'Fit Collider', effect: 'edit',
  describe: "Fit a Body's Collider to the followed Character's model in its bind pose: added to its geometry stack, or its shapes replaced",
  input: FitInput,
  run: (ctx, { body, method, detail, exact, people, smoothing, blend }) => {
    const edits = ctx.doc.get(['bodies', body, 'geometry']);
    if (!edits) throw new CommandError(`no Body "${body}"`);
    const followed = viewHere()?.followed(), model = modelOf(followed);
    if (!model) throw new CommandError('no Character with a skinned model followed in the 3D Viewport');
    // (till then its meshes are the model's own, under none of what it wears)
    if (followed.bound.geometry?.applied.some((a) => a.kind.kind === 'wear' && !a.state)) throw new CommandError('what it wears is still being fitted to it: fit its Collider once that is done');
    // (fitted again, it keeps what an artist turned)
    const path = `bodies["${body}"].geometry`, at = edits.findIndex((e) => e.kind === 'collider'), controls = edits[at]?.settings.aya?.controls;
    const fitted = FIT_METHODS[method].fit(model.meshes, model.skeleton, { smoothing: { kind: smoothing, k: blend }, detail, controls, exact, kept: HEADS[ctx.doc.get(['bodies', body, 'model'])] });
    const settings = neckedAs(edits, method === 'aya' && people ? asPeople(fitted, trunkRig(model.skeleton)) : fitted);
    if (at >= 0) setPath(ctx, { path: `${path}[${at}].settings`, value: settings });
    else setPath(ctx, { path, value: [...edits, { kind: 'collider', name: 'Collider', enabled: true, settings }] });
    return `${path}[${at >= 0 ? at : edits.length}]`;
  },
});

const trunkRig = ({ names, at }) => ({ names, at: names.map((_, i) => (Array.isArray(at[i]) ? at[i] : Array.from(at.slice(3 * i, 3 * i + 3)))) });
defineCommand({
  name: 'collider.people_trunk', label: "People's Trunk", effect: 'edit',
  describe: "Hold a Body's trunk to the line people have, front, back and sides, at its own size, with what an artist turned kept: for one fitted to a model in clothes, whose folds it took for its own",
  input: z.object({ body: z.string().meta({ ref: 'bodies', description: 'The Body, shown by the followed Character' }) }),
  run: (ctx, { body }) => {
    const edits = ctx.doc.get(['bodies', body, 'geometry']) ?? [], at = edits.findIndex((e) => e.kind === 'collider' && e.settings.aya), model = modelOf(viewHere()?.followed());
    if (at < 0) throw new CommandError(`"${body}" has no Body of Aya's: Fit Collider first`);
    if (!model) throw new CommandError('no Character with a skinned model followed in the 3D Viewport');
    const path = `bodies["${body}"].geometry[${at}].settings`; setPath(ctx, { path, value: asPeople(edits[at].settings, trunkRig(model.skeleton)) }); return path;
  },
});

// Aya's controls as an artist turns them, by the group each is of
const control = ({ label, describe }) => z.number().min(LIMITS[0]).max(LIMITS[1]).default(0).meta({ title: label, step: 0.05, precision: 2, description: `${describe}: 0 as fitted, -1 to 1 as people are, past that a cartoon's` });
export const AyaControls = Object.fromEntries([...new Set(Object.values(AYA_CONTROLS).map((c) => c.group))].map((group) => [group, z.object(Object.fromEntries(Object.entries(AYA_CONTROLS).filter(([, c]) => c.group === group).map(([key, c]) => [key, control(c)])))]));

defineCommand({
  name: 'collider.tune', label: 'Tune Aya', effect: 'edit',
  describe: "Turn the controls of a Collider fitted with Aya (muscle, waist, head, jaw...), 0 as fitted; those not named stay, and so does what was moved by hand",
  input: z.object({ body: z.string().meta({ ref: 'bodies', description: 'The Body whose Collider it is' }), controls: z.object(Object.fromEntries(Object.entries(AYA_CONTROLS).map(([key, c]) => [key, control(c).removeDefault().optional()]))).meta({ description: 'Each control and its turn' }) }),
  run: (ctx, { body, controls }) => {
    const { settings, path } = colliderOf(ctx, body); if (!settings.aya) throw new CommandError('its Collider is not fitted with Aya');
    setPath(ctx, { path, value: tuned(settings, Object.fromEntries(Object.entries({ ...settings.aya.controls, ...controls }).filter(([, v]) => v))) }); return path;
  },
});

defineCommand({
  name: 'body.model_follows', label: 'Shape the Model Too', effect: 'edit',
  describe: "Have a Body's model take on what Aya's controls are turned by from here on, in Play as in the Body workspace, or give it back as it was made. Its file is never written",
  input: z.object({ body: z.string().meta({ ref: 'bodies', description: 'The Body' }), on: z.boolean().default(true),
    neck: z.boolean().default(true).meta({ description: "Lay the model's own neck on its Body's too, its muscles and all; false for one modelled in a hood or a high collar, which would be pressed to the skin" }) }),
  run: (ctx, { body, on, neck }) => {
    const { settings, path: own } = colliderOf(ctx, body); if (!settings.aya) throw new CommandError('its Collider is not fitted with Aya');
    // (its neck's muscles come and go with it: without them it is as its model is)
    const made = (on && neck ? necked : bared)(settings); if (made !== settings) setPath(ctx, { path: own, value: made });
    const path = `bodies["${body}"].geometry`, edits = ctx.doc.get(['bodies', body, 'geometry']) ?? [], others = edits.filter((e) => e.kind !== 'build'); const built = edits.find((e) => e.kind === 'build');
    if (on && built) { if (built.settings.neck !== neck) setPath(ctx, { path: `${path}[${edits.indexOf(built)}].settings.neck`, value: neck }); return path; }
    // (first of all, so what it wears is fitted to it as it then is)
    setPath(ctx, { path, value: on ? [{ kind: 'build', name: 'Body Build', enabled: true, settings: { from: { ...settings.aya.controls }, neck } }, ...others] : others }); return path;
  },
});

defineCommand({
  name: 'collider.rest_toggle', label: 'Rest Position', effect: 'view',
  describe: "Show the followed Character in its bind pose in the Colliders workspace, where its Collider's shapes are kept, as Blender's Rest Position",
  input: z.object({ show: z.boolean().optional().meta({ description: 'true shows, false hides; left out, it toggles' }) }),
  run: (_, { show }) => { colliderView.rest = show ?? !colliderView.rest; },
});

// ---- shapes one at a time: added on a bone and snapped to the skin it carries, snapped again, removed

export const SHAPE_KINDS = { sdRoundCone: 'Round Cone', sdTaperedBox: 'Tapered Box', sdSphere: 'Sphere' };
const Body = z.string().meta({ ref: 'bodies', description: 'The Body whose Collider it is' });
const Shape = z.number().int().optional().meta({ description: 'The shape, by its id in the Collider; left out, the one picked in the Colliders workspace' });

// the Body's Collider entry and its path, the followed model, or an error saying what is missing
function colliderOf(ctx, body) {
  const edits = ctx.doc.get(['bodies', body, 'geometry']);
  if (!edits) throw new CommandError(`no Body "${body}"`);
  const at = edits.findIndex((e) => e.kind === 'collider');
  if (at < 0) throw new CommandError(`Body "${body}" has no Collider: fit one first`);
  return { settings: edits[at].settings, path: `bodies["${body}"].geometry[${at}].settings` };
}
const followedModel = () => modelOf(viewHere()?.followed()) ?? (() => { throw new CommandError('no Character with a skinned model followed in the 3D Viewport'); })();
const shapeId = (id) => id ?? colliderPick.id ?? (() => { throw new CommandError('no shape picked: pick one in the Collider panel, or name its id'); })();

defineCommand({
  name: 'collider.shape_add', label: 'Add Collider Shape', effect: 'edit',
  describe: "Add a shape to a Body's Collider on a bone, snapped to the skin that bone carries, and pick it",
  input: z.object({
    body: Body,
    op: z.enum(Object.keys(SHAPE_KINDS)).default('sdTaperedBox').meta({ title: 'Shape', names: SHAPE_KINDS }),
    bone: z.string().meta({ title: 'Bone', description: 'The bone it moves with, by name' }),
  }),
  run: (ctx, { body, op, bone }) => {
    const { settings, path } = colliderOf(ctx, body), shape = shapeOn(op, followedModel().meshes, followedModel().skeleton, bone);
    if (!shape) throw new CommandError(`bone "${bone}" carries too little skin to fit a shape to`);
    const { scene, id } = edit.add(settings.scene, settings.scene.id, shape);
    setPath(ctx, { path, value: { ...settings, scene, bones: { ...settings.bones, [id]: bone } } });
    colliderPick.id = id;
    return id;
  },
});

defineCommand({
  name: 'collider.shape_snap', label: 'Snap to Skin', effect: 'edit',
  describe: "Fit a Collider shape again to the skin its bone carries, its kind and bone kept; a sphere snaps to that bone's medial ball nearest it",
  input: z.object({ body: Body, id: Shape }),
  run: (ctx, { body, id }) => {
    const { settings, path } = colliderOf(ctx, body), at = shapeId(id), node = edit.find(settings.scene, at), bone = settings.bones[at];
    if (!node || !SHAPE_KINDS[node.op]) throw new CommandError(`shape ${at} is not a ${Object.values(SHAPE_KINDS).join(', ')}`);
    const near = shapesOf(settings.scene).shapes.find((s) => s.id === at)?.a, { meshes, skeleton } = followedModel();
    const shape = shapeOn(node.op, meshes, skeleton, bone, near);
    if (!shape) throw new CommandError(`bone "${bone}" carries too little skin to fit a shape to`);
    // (its modifiers keep the ids they had, one it gains takes the next free id)
    let free = Math.max(...JSON.stringify(settings.scene).match(/"id":\d+/g).map((m) => +m.slice(5))) + 1;
    const modifiers = shape.modifiers.map((m, k) => ({ ...m, id: node.modifiers[k]?.id ?? free++ }));
    setPath(ctx, { path: `${path}.scene`, value: edit.setNode(settings.scene, at, { args: shape.args, modifiers }) });
    return at;
  },
});

defineCommand({
  name: 'collider.shape_remove', label: 'Remove Collider Shape', effect: 'edit',
  describe: "Remove a shape from a Body's Collider",
  input: z.object({ body: Body, id: Shape }),
  run: (ctx, { body, id }) => {
    const { settings, path } = colliderOf(ctx, body), at = shapeId(id);
    if (!edit.find(settings.scene, at) || at === settings.scene.id) throw new CommandError(`no shape ${at} to remove`);
    const { [at]: _, ...bones } = settings.bones;
    setPath(ctx, { path, value: { ...settings, scene: edit.remove(settings.scene, at), bones } });
    if (colliderPick.id === at) colliderPick.id = null;
  },
});

