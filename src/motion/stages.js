// The motion pipeline as stages, each with methods registered where they live, so any part can be swapped and two
// approaches compared on the same data. A Pipeline datablock picks one method, with its settings, per stage.
import { z } from 'zod';
import { defineType } from '../core/doc.js';

export const stages = new Map();
// (`block`: a stage a datablock of that collection picks, as a Character's Parkour, not its Pipeline)
/** @param {{ name: string, when: 'build'|'frame', describe: string, block?: string }} s */
export const defineStage = (s) => (stages.set(s.name, { ...s, methods: new Map() }), s);
// the stages a Pipeline picks
export const pipelineStages = () => [...stages.values()].filter((s) => !s.block);

// a way to do a stage: `settings` is its schema (its defaults are the method's own); make(settings) returns what the stage
// runs, a function from input to output for a build stage, an object the runtime calls each frame for a frame stage
/** @param {string} stage @param {{ name: string, describe: string, settings?: import('zod').ZodObject, make: (settings: object) => unknown }} m */
export const defineMethod = (stage, m) => (stages.get(stage).methods.set(m.name, { settings: z.object({}), ...m }), m);

for (const s of [
  { name: 'analysis', when: 'build', describe: 'Clips into gait cycles, one-off moves and contacts' },
  { name: 'basis', when: 'build', describe: 'The significant terms every atom is written in' },
  { name: 'latent', when: 'build', describe: 'Where each atom sits in the latent space of actions' },
  { name: 'covariance', when: 'build', describe: 'Which combinations of terms are plausible, across the latent space' },
  { name: 'moves', when: 'build', describe: 'How one-off moves are coded' },
  { name: 'order', when: 'build', describe: 'Which atoms come first, so each quality tier keeps what matters most' },
  { name: 'travel', when: 'frame', describe: 'How the latent point moves toward what the character is asked' },
  { name: 'synthesis', when: 'frame', describe: 'Coefficients at the latent point into joint channels' },
  { name: 'balance', when: 'frame', describe: 'How the body keeps its centre of mass over its support' },
  { name: 'transition', when: 'frame', describe: 'How a move is laid over the gait and handed back' },
  { name: 'ground', when: 'frame', describe: 'How the feet meet the ground, and what counts as touching it' },
  { name: 'flight', when: 'frame', describe: 'How the hips rise and fall while nothing holds the body up' },
  { name: 'warp', when: 'frame', describe: 'How a traversal move is fitted to the world: where it starts, how fast it plays, and how its root bends onto its marks' },
  { name: 'steer', when: 'frame', describe: "How the stick's ask is fitted to the world before travel takes it: walls, edges and narrow tops along a predicted trajectory" },
  { name: 'plausibility', when: 'frame', describe: 'How the poses the solving layers leave are kept to what the corpus does near the latent point' },
]) defineStage(s);

// layer kinds, as Blender's modifiers: a coefficient layer works on the latent coefficients before synthesis, a pose
// layer on the pose after it; a character's stack runs its coefficient layers first, then its pose layers, each in order.
// make(settings, model) runs once when the stack compiles (compile.js), so the layer finds its bones then; what it
// returns runs each frame
export const layerKinds = new Map();
// (`solves`: a pose layer that solves toward targets, which the plausibility stage keeps to the plausible set; `last`: a
// fix-up, applied after every other pose layer, its rules' too)
/** @param {{ kind: string, stage: 'coefficients'|'pose', describe: string, solves?: boolean, last?: boolean, settings: import('zod').ZodObject, make: (settings: object, model: object) => (frame: object) => void }} l */
export const defineLayer = (l) => (layerKinds.set(l.kind, l), l);
// what a kind does, as Blender's Add menu groups its nodes: each its own submenu and header colour
export const CATEGORIES = {
  input: { label: 'Input', describe: 'What the player asks and the scene answers: actions, the view, rays' },
  animation: { label: 'Animation', describe: 'Motion played in: Clips, poses, mocap, styles and groups' },
  constraint: { label: 'Constraint', describe: "Bones turned or moved toward a target or another bone, as Blender's bone constraints" },
  contact: { label: 'Contact', describe: 'The body kept on and off the scene: feet planted, limbs clear, hands gripping' },
  warp: { label: 'Warp', describe: 'Motion fitted to where it plays: strides, turns and slopes' },
  secondary: { label: 'Secondary', describe: 'Motion the body adds of itself: sway, lean, tremor and balance' },
  utility: { label: 'Utility', describe: 'Values worked out from others: smoothing, ranges, angles and charges' },
  gameplay: { label: 'Gameplay', describe: 'What the Character does in the game: projectiles, props and facing' },
  script: { label: 'Script', describe: "The project's own kinds that name no category" },
};
// (a kind's category: its own, else Script for a project's)
export const categoryOf = (l) => (l?.category in CATEGORIES ? l.category : 'script');

export const Pipeline = defineType({
  name: 'Pipeline', collection: 'pipelines',
  describe: 'A method and its settings for each stage of the motion pipeline; the Gym compares two pipelines on the same tapes',
  schema: z.object({ stages: z.record(z.string(), z.object({ method: z.string(), settings: z.record(z.string(), z.unknown()).default({}), muted: z.boolean().optional() })).default({}),
    export: z.string().optional().meta({ description: 'The training export its model is built from (data/exports/<export>.bin); the medium one when none' }) }),
  settle: (block) => ({ ...block, stages: Object.fromEntries(Object.entries(block.stages ?? {}).map(([stage, pick]) => [stage, settledPick(stage, pick)])) }),
});
// a stage's pick with its method's defaults filled, as it was when its method is unknown
function settledPick(stage, pick) {
  const settings = stages.get(stage)?.methods.get(pick?.method)?.settings.safeParse(pick?.settings ?? {}).data;
  return settings ? { ...pick, settings } : pick;
}

// a stage's method in a pipeline and its settings, defaults filled; a pipeline that leaves a stage out takes its first method
export function choiceFor(pipeline, stage) {
  const s = stages.get(stage), pick = pipeline?.stages?.[stage], m = s.methods.get(pick?.method) ?? s.methods.values().next().value;
  if (!m) throw new Error(`no method registered for the ${stage} stage`);
  return { method: m, settings: m.settings.parse(pick?.settings ?? {}) };
}
// a stage's method in a pipeline, made with its settings
// (muted: as its stage's `mute` makes it, for a stage that can be muted)
export function methodFor(pipeline, stage) {
  const { method, settings } = choiceFor(pipeline, stage), made = method.make(settings), mute = stages.get(stage).mute;
  return pipeline?.stages?.[stage]?.muted && mute ? mute(made) : made;
}
