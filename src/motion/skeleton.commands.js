// The Skeleton commands: detect a model's skeleton, refill one from a preset, map a bone and edit a chain. Every other
// edit (the retarget pose, a chain's IK, the neutral hand) is a data path (data.set), so undo covers all of it.
import { z } from 'zod';
import { ref } from '../core/refs.js';
import { defineCommand, CommandError, call } from '../core/commands.js';
import { defineTopic } from '../core/help.js';
import { setPath } from '../core/builtins.js';
import { Skeleton, Chain, presets, detectSkeleton, rigFromGltf, reportOf, reportLine, fitPreset, mapOf, CHAINS, IK } from './skeleton.js';

defineTopic({ name: 'skeletons', describe: 'A character\'s Skeleton binds its model to Aya\'s canonical skeleton, as Unreal\'s IK Rig and IK Retargeter',
  doc: `skeleton.detect reads a model's bones and picks the preset that fits (${[...presets.values()].map((p) => p.label).join(', ')}); a Character playing a model with no Skeleton detects one as it loads. Chains: ${CHAINS.join(', ')}. Each bone in a chain takes its canonical bone's turn from the retarget pose (T or A, with offsets per chain); chains with IK place their goal where the motion's is (${Object.entries(IK).map(([k, v]) => `${k}: ${v}`).join('; ')}). Bones in no chain are reported unmapped: tips keep their rest, the rest follow their parent; fingers take the neutral hand.` });

const Id = z.string().regex(/^[\w-]+$/).meta({ description: 'A Skeleton\'s id, as in skeletons["<id>"]' });
const SkeletonRef = ref('skeletons', 'The Skeleton');
const skeletonOf = (ctx, id) => ctx.doc.get(['skeletons', id]) ?? (() => { throw new CommandError(`no skeletons["${id}"]`); })();
const boneOf = (skeleton, name) => { if (!skeleton.bones.some((b) => b.name === name)) throw new CommandError(`skeletons["${skeleton.id}"] has no bone ${name}`); return name; };

// a model's rig, from its glTF binary (the models the rig serves, by key)
async function rigOf(model) {
  const { MODELS } = await import('@/models/index.js');
  if (!MODELS[model]) throw new CommandError(`no model ${model}; there are ${Object.keys(MODELS).join(', ')}`);
  const res = await fetch(`models/${MODELS[model].file}`);
  if (!res.ok) throw new CommandError(`the model ${model} did not load: ${res.status}`);
  return rigFromGltf(new Uint8Array(await res.arrayBuffer()));
}

defineCommand({
  name: 'skeleton.detect', label: 'Detect Skeleton', effect: 'edit',
  describe: 'Read a model\'s bones and make its Skeleton from the preset that fits; optionally give it to a Character',
  doc: 'The Skeleton is kept as skeletons["<id>"] (the model\'s key when no id is given), replacing one of that id; its report lists what is left unmapped.',
  input: z.object({ model: z.string().meta({ description: 'The model\'s key, as a Character names it (xbot)' }), id: Id.optional(),
    character: ref('characters', 'A Character to bind by it').optional() }),
  run: async (ctx, { model, id = model, character }) => call(ctx, 'skeleton.add', { id, values: detectSkeleton(await rigOf(model), model), character }),
});

defineCommand({
  name: 'skeleton.add', label: 'Add Skeleton', effect: 'edit',
  describe: 'Keep a Skeleton (its values, as skeleton.detect makes them) as skeletons["<id>"], replacing one of that id; optionally give it to a Character',
  input: z.object({ id: Id, values: z.record(z.string(), z.unknown()), character: ref('characters', 'A Character to bind by it').optional() }),
  run: (ctx, { id, values, character }) => {
    const skeleton = Skeleton.schema.parse({ ...values, id, name: id });
    ctx.doc.set(['skeletons', id], skeleton);
    if (character) setPath(ctx, { path: `characters["${character}"].skeleton`, value: id });
    return reportLine(reportOf(skeleton));
  },
});

defineCommand({
  name: 'skeleton.preset', label: 'Apply Skeleton Preset', effect: 'edit',
  describe: 'Refill a Skeleton\'s chains and map from a preset, matched to its bones under any prefix',
  input: z.object({ skeleton: SkeletonRef, preset: z.enum([...presets.keys()]) }),
  run: (ctx, { skeleton, preset }) => {
    const s = skeletonOf(ctx, skeleton), { chains } = fitPreset(s.bones, presets.get(preset));
    ctx.doc.set(['skeletons', skeleton], Skeleton.schema.parse({ ...s, preset, chains, map: mapOf(chains) }));
    return reportLine(reportOf(skeletonOf(ctx, skeleton)));
  },
});

defineCommand({
  name: 'skeleton.map', label: 'Map Bone', effect: 'edit',
  describe: 'Set the canonical bone whose turn a bone takes, or none to leave it unmapped',
  input: z.object({ skeleton: SkeletonRef, bone: z.string(), to: z.string().default('').meta({ description: 'A canonical bone (Hips, Chest4, LeftWrist), or empty for none' }) }),
  run: (ctx, { skeleton, bone, to }) => {
    const s = skeletonOf(ctx, skeleton); boneOf(s, bone);
    const canonical = new Set(Object.values(presets.get('aya').chains).flat());
    if (to && !canonical.has(to)) throw new CommandError(`${to} is no canonical bone; they are ${[...canonical].join(', ')}`);
    ctx.doc.set(['skeletons', skeleton, 'map', bone], to || undefined);
  },
});

defineCommand({
  name: 'skeleton.chain', label: 'Edit Chain', effect: 'edit',
  describe: 'Set a Skeleton chain\'s bones (root first), its goal and IK; its bones are mapped again along the canonical chain',
  input: z.object({ skeleton: SkeletonRef, chain: z.enum(CHAINS), bones: z.array(z.string()).optional(), goal: z.string().optional(), ik: z.enum(Object.keys(IK)).optional() }),
  run: (ctx, { skeleton, chain, ...edit }) => {
    const s = skeletonOf(ctx, skeleton), was = s.chains[chain] ?? Chain.parse({}), next = Chain.parse({ ...was, ...Object.fromEntries(Object.entries(edit).filter(([, v]) => v !== undefined)) });
    next.bones.forEach((n) => boneOf(s, n)); if (next.goal) boneOf(s, next.goal);
    const map = Object.fromEntries(Object.entries(s.map).filter(([n]) => !was.bones.includes(n)));
    ctx.doc.set(['skeletons', skeleton], { ...s, chains: { ...s.chains, [chain]: next }, map: { ...map, ...mapOf({ [chain]: next }) } });
  },
});
