// The motion framework's commands: make a Pipeline, pick a stage's method and its settings, list the methods, build a
// pipeline's model. A Pipeline is edited through data paths like any other datablock
// (data.set pipelines["first-cut"].stages.latent.settings.dims). Registers the runtime with the Gym.
import { builtModel, DEV_SERVER } from '../core/dev-server.js';
import { z } from 'zod';
import { newId, ref } from '../core/refs.js';
import { defineCommand, CommandError } from '../core/commands.js';
import { defineTopic } from '../core/help.js';
import { stages, choiceFor, layerKinds, pipelineStages } from './stages.js';
import { libraryValueAt } from '../core/library.js';
import { useRuntime } from './runtimes/pipeline.js';
import { createCharacter } from './runtime.js';
import { loadModel, learns, controlModel } from './model.js';
import { characterSetup } from './characters.js';
import './traversal/parkour.js';

defineTopic({ name: 'pipeline', describe: 'The motion framework as stages (analysis, basis, latent, covariance, moves, order, travel, synthesis, balance), each done by one method a Pipeline datablock picks',
  doc: 'pipeline.methods lists every stage with its methods, what each does and its settings. A stage a pipeline leaves out takes its first method. Build stages make the model file (model.build); frame stages run every frame in the runtime. The Gym compares two pipelines on the same tapes.' });
defineTopic({ name: 'layer', describe: 'A character\'s stack of layers adds control on top of the motion: coefficient layers (style) before synthesis, pose layers (reach) after',
  doc: `Layer kinds: ${[...layerKinds.values()].map((l) => `${l.kind} (${l.stage}: ${l.describe})`).join('; ')}.` });

const PipelineId = ref('pipelines', 'The pipeline');
const pipelineOf = (ctx, id) => ctx.doc.get(['pipelines', id]) ?? (() => { throw new CommandError(`no pipelines["${id}"]`); })();
// every stage's choice made explicit: the pipeline's own, else the stage's first method, settings with defaults filled
const explicit = (pipeline) => Object.fromEntries(pipelineStages().map(({ name: s }) => { const { method, settings } = choiceFor(pipeline, s); return [s, { method: method.name, settings }]; }));

defineCommand({
  name: 'pipeline.new', label: 'New Pipeline', effect: 'edit',
  describe: 'Make a Pipeline: every stage with its first method, or a copy of another pipeline',
  input: z.object({ id: newId('pipelines', 'pipeline'), from: ref('pipelines', 'A pipeline to copy').optional() }),
  run: (ctx, { id, from }) => {
    ctx.doc.set(['pipelines', id], { id, name: id, stages: explicit(from ? pipelineOf(ctx, from) : {}) });
    return `pipelines["${id}"]`;
  },
});

defineCommand({
  name: 'pipeline.set_method', label: 'Set Stage Method', effect: 'edit',
  describe: 'Pick the method a pipeline\'s stage runs, with its settings over those it had for that method, its own or its library\'s (defaults fill what is left out)',
  input: z.object({ pipeline: PipelineId, stage: z.enum(pipelineStages().map((s) => s.name)), method: z.string(), settings: z.record(z.string(), z.unknown()).default({}) }),
  run: (ctx, { pipeline, stage, method, settings }) => {
    const m = stages.get(stage).methods.get(method);
    if (!m) throw new CommandError(`the ${stage} stage has no method ${method}; it has ${[...stages.get(stage).methods.keys()].join(', ')}`);
    const block = pipelineOf(ctx, pipeline), library = libraryValueAt(ctx.doc.data, ['pipelines', pipeline, 'stages', stage]);
    const had = [block.stages[stage], library].find((pick) => pick?.method === method), chosen = { ...had?.settings, ...settings };
    const parsed = m.settings.safeParse(chosen);
    if (!parsed.success) throw new CommandError(`${stage} ${method}: ${z.prettifyError(parsed.error)}`);
    // (stored as set, not with defaults filled, so a linked pipeline keeps taking its library's later values)
    ctx.doc.set(['pipelines', pipeline], { ...block, stages: { ...block.stages, [stage]: { method, settings: chosen } } });
  },
});

// (a Parkour's method, with the settings it had for it, its own or its library's)
defineCommand({
  name: 'parkour.set_method', label: 'Set Parkour Method', effect: 'edit',
  describe: "Pick how a Parkour's traversal rules meet the world (Rules, Affordance), with its settings over those it had for that method",
  input: z.object({ parkour: ref('parkour', 'The Parkour'), method: z.enum([...stages.get('parkour').methods.keys()]), settings: z.record(z.string(), z.unknown()).default({}) }),
  run: (ctx, { parkour, method, settings }) => {
    const block = ctx.doc.get(['parkour', parkour]) ?? (() => { throw new CommandError(`no parkour["${parkour}"]`); })(), library = libraryValueAt(ctx.doc.data, ['parkour', parkour]);
    const had = [block, library].find((pick) => pick?.method === method), chosen = { ...had?.settings, ...settings };
    const parsed = stages.get('parkour').methods.get(method).settings.safeParse(chosen);
    if (!parsed.success) throw new CommandError(`parkour ${method}: ${z.prettifyError(parsed.error)}`);
    ctx.doc.set(['parkour', parkour], { ...block, method, settings: chosen });
  },
});

defineCommand({
  name: 'pipeline.methods', effect: 'read',
  describe: 'List the stages, each with its methods, what they do and their settings; the first method is the default',
  input: z.object({ stage: z.string().optional() }),
  run: (_, { stage }) => [...stages.values()].filter((s) => !stage || s.name === stage).map((s) => ({
    stage: s.name, when: s.when, describe: s.describe,
    methods: [...s.methods.values()].map((m) => ({ method: m.name, describe: m.describe, settings: z.toJSONSchema(m.settings, { io: 'input' }) })),
  })),
});

// a pipeline's model built on the dev server (server/model.js runs build.mjs); ctx.buildModel stands in elsewhere
async function buildOnServer(pipeline) {
  const res = await fetch(`/api/model/${pipeline.id}`, { method: 'POST', body: JSON.stringify(pipeline) });
  if (!res.ok) throw new CommandError(`the model build failed: ${await res.text()}`);
  return res.json();
}
defineCommand({
  name: 'model.build', label: 'Build Model', effect: 'edit',
  describe: 'Build a pipeline\'s model file from today\'s analysed export: its size per quality tier against the export',
  doc: 'Runs the build stages in Node, some ten seconds; the model is what the runtime and the Gym play.',
  input: z.object({ pipeline: PipelineId }),
  run: (ctx, { pipeline }) => (ctx.buildModel ?? buildOnServer)(pipelineOf(ctx, pipeline)),
});

// a pipeline's model file, built first on the dev server when there is none yet
export async function modelFile(pipeline) {
  let res = await builtModel(pipeline.id);
  if (res.status === 404 && DEV_SERVER) { await buildOnServer(pipeline); res = await fetch(`/api/model/${pipeline.id}`); }
  if (!res.ok) throw new Error(`no model for pipelines["${pipeline.id}"]: ${await res.text()}`);
  return new Uint8Array(await res.arrayBuffer());
}
// the runtime the Gym and the 3D Viewport play: a pipeline's model at a level of detail, and a Character's setup
useRuntime({ createCharacter, loadModel: async (pipeline, tier, skeleton) => (learns(pipeline) ? loadModel(await modelFile(pipeline), { tier }) : controlModel(skeleton)), setup: characterSetup });
