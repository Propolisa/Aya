// The authoring commands: make Styles, Rules and Characters, and edit a layer stack (a Character's, or the layers a
// Rule adds) as Blender edits a modifier stack: add a layer of a registered kind, remove one, move one within its part.
// Every other edit is a data path (data.set), so undo covers all of it.
import { z } from 'zod';
import { newId, ref } from '../core/refs.js';
import { defineCommand, CommandError } from '../core/commands.js';
import { defineTopic } from '../core/help.js';
import { setPath } from '../core/builtins.js';
import { parsePath } from '../core/paths.js';
import { layerKinds } from './stages.js';
import './layers.js';
import { Style } from './styles.js';
import { Rule, situations } from './rules.js';
import { Character } from './characters.js';
import { STAGES, withLayer, movedLayer, kindLabel } from './stack.js';
import { Group } from './groups.js';
import { presetLink } from './preset-library.js';
import { PRESETS } from './presets.js';

defineTopic({ name: 'authoring', describe: 'Styles, Rules and Characters: a Character plays its pipeline\'s motion with its layer stack and the rules it follows',
  doc: 'style.new makes a Style from clips (the selection) against neutral clips; rule.new makes a Rule for a situation; character.new makes a Character on a pipeline. layer.add, layer.remove and layer.move edit a stack by its data path (characters["hero"].layers, rules["ledge"].layers) and layer.preset adds a preset as a group layer playing its linked Group; data.set edits a layer\'s enabled, weight, blend, mask and settings.' });

const Clips = z.array(z.string()).optional().meta({ description: 'Clip keys; the selection when left out' });
const made = (ctx, type, id, values) => { ctx.doc.set([type.collection, id], type.schema.parse({ ...values, id, name: id })); return `${type.collection}["${id}"]`; };
const clipsOf = (ctx, clips) => clips ?? ctx.selection ?? [];

defineCommand({
  name: 'style.new', label: 'New Style', effect: 'edit',
  describe: 'Make a Style: a direction in the latent space from clips that show it against neutral clips, or one action against another',
  input: z.object({ id: newId('styles', 'style'), clips: Clips, neutral: z.array(z.string()).default([]).meta({ description: 'Clips of the same motion without the style' }),
    action: ref('actions', 'Measure it from this action instead of clips').optional(), base: ref('actions', 'The action it is measured against').optional() }),
  run: (ctx, { id, clips, neutral, action, base }) => {
    return made(ctx, Style, id, action ? { from: 'actions', action, base: base ?? '' } : { clips: clipsOf(ctx, clips), neutral });
  },
});

defineCommand({
  name: 'style.set_clips', label: 'Set Style Clips', effect: 'edit',
  describe: 'Set the clips that show a style, or the neutral clips it is measured against, to the selection or the clips given',
  input: z.object({ style: ref('styles', 'The Style'), role: z.enum(['clips', 'neutral']).default('clips'), clips: Clips }),
  run: (ctx, { style, role, clips }) => {
    const keys = clipsOf(ctx, clips); if (!keys.length) throw new CommandError('no clips given or selected');
    setPath(ctx, { path: `styles["${style}"].${role}`, value: keys });
  },
});

// each situation's natural action, input and range, so a new rule plays as soon as it is made
export const RULE_DEFAULTS = { ledge: { action: 'mantle' }, gap: { action: 'jump', height: [0.5, 10], input: 'button', button: 'jump' }, seat: { action: 'sit', height: [0.35, 0.6], distance: 0.8, input: 'button', button: 'use' }, none: { action: 'jump', input: 'button', button: 'jump' } };
defineCommand({
  name: 'rule.new', label: 'New Rule', effect: 'edit',
  describe: 'Make a Rule: when an action plays, from the situation that calls for it',
  doc: `Situations: ${[...situations.values()].map((k) => `${k.kind} (${k.describe})`).join('; ')}. Each starts with its natural action and input; change them with data.set.`,
  input: z.object({ id: newId('rules', 'rule'), situation: z.enum([...situations.keys()]).default('ledge') }),
  run: (ctx, { id, situation }) => made(ctx, Rule, id, { situation, ...RULE_DEFAULTS[situation] }),
});

defineCommand({
  name: 'character.new', label: 'New Character', effect: 'edit',
  describe: 'Make a Character on a pipeline (the first one when left out), with an empty layer stack and no rules',
  input: z.object({ id: newId('characters', 'character'), pipeline: ref('pipelines', 'Its pipeline; the first one when left out').optional(), model: z.string().optional().meta({ description: 'The model it is drawn as, or skeleton' }) }),
  run: (ctx, { id, pipeline, model }) => {
    return made(ctx, Character, id, { pipeline: pipeline ?? Object.keys(ctx.doc.get(['pipelines']) ?? {})[0] ?? '', ...(model && { model }) });
  },
});

// ---- layer stacks, by data path
const StackPath = z.string().meta({ description: 'A layer stack\'s data path: characters["hero"].layers, rules["ledge"].layers or clips["jab"].layers' });
const Kind = z.string().meta({ description: 'A layer kind; layer.kinds lists them' });
function stackAt(ctx, path) {
  // (a Clip keeps no stack until its first layer)
  const keys = parsePath(path), layers = ctx.doc.get(keys) ?? (ctx.doc.get(keys.slice(0, -1)) ? [] : null);
  if (!['characters', 'rules', 'groups', 'clips'].includes(keys[0]) || keys.at(-1) !== 'layers' || !Array.isArray(layers)) throw new CommandError(`no layer stack at ${path}`);
  return layers;
}
const setStack = (ctx, path, layers) => setPath(ctx, { path, value: layers });
const failing = (f) => { try { return f(); } catch (e) { throw new CommandError(e.message); } };

defineCommand({
  name: 'layer.add', label: 'Add Layer', effect: 'edit',
  describe: 'Add a layer of a kind to a stack, at the end of its part or at a place within it: coefficient layers before pose layers',
  input: z.object({ path: StackPath, kind: Kind, settings: z.record(z.string(), z.unknown()).default({}),
    at: z.number().int().min(0).optional().meta({ description: 'Its place in the stack, kept within its part; the end of its part when left out' }) }),
  run: (ctx, { path, kind, settings, at: place }) => {
    const before = stackAt(ctx, path), layers = failing(() => withLayer(before, kind, settings, place)), at = layers.findIndex((l) => !before.some((b) => b.name === l.name));
    setStack(ctx, path, layers);
    return `${path}[${at}]`;
  },
});

defineCommand({
  name: 'layer.remove', label: 'Remove Layer', effect: 'edit', describe: 'Remove a layer from a stack',
  input: z.object({ path: StackPath, index: z.number().int().min(0) }),
  run: (ctx, { path, index }) => {
    const layers = stackAt(ctx, path); if (!layers[index]) throw new CommandError(`no layer ${index} in ${path}`);
    setStack(ctx, path, layers.filter((_, i) => i !== index));
  },
});

defineCommand({
  name: 'layer.move', label: 'Move Layer', effect: 'edit',
  describe: 'Move a layer to another place in its stack, within its part: a coefficient layer stays before the pose layers',
  input: z.object({ path: StackPath, from: z.number().int().min(0), to: z.number().int().min(0) }),
  run: (ctx, { path, from, to }) => {
    const layers = stackAt(ctx, path); if (!layers[from]) throw new CommandError(`no layer ${from} in ${path}`);
    setStack(ctx, path, movedLayer(layers, from, to));
  },
});

defineCommand({
  name: 'layer.kinds', effect: 'read', describe: 'List the layer kinds a stack can add: each one\'s part of the stack, what it does and its settings',
  input: z.object({}),
  run: () => [...layerKinds.values()].map((k) => ({ kind: k.kind, label: kindLabel(k.kind), stage: STAGES[k.stage], describe: k.describe, settings: z.toJSONSchema(k.settings, { io: 'input' }) })),
});

defineCommand({
  name: 'layer.preset', label: 'Add Preset', effect: 'edit',
  describe: 'Add a preset to a stack as a group layer playing its Group, linked from the presets so their improvements reach the stack; layer.presets lists them',
  input: z.object({ path: StackPath, preset: z.enum(Object.keys(PRESETS)).meta({ description: 'The preset' }) }),
  run: (ctx, { path, preset }) => {
    const stack = stackAt(ctx, path);
    if (!ctx.doc.get(['groups', preset])) ctx.doc.set(['groups', preset], presetLink(Group, preset));
    setStack(ctx, path, failing(() => withLayer(stack, 'group', { group: preset, part: ctx.doc.get(['groups', preset, 'part']) }, Infinity, PRESETS[preset].label)));
    return `groups["${preset}"]`;
  },
});

defineCommand({
  name: 'layer.presets', effect: 'read', describe: 'List the layer stack presets: what each does and the layers it adds',
  input: z.object({}),
  run: () => Object.entries(PRESETS).map(([id, p]) => ({ id, label: p.label, describe: p.describe, layers: p.layers })),
});
