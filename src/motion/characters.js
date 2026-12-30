// Characters: what the runtime plays. A model (its mesh) or the skeleton alone, the Pipeline that makes its motion, its
// layer stack, the Rules it follows and its level of detail. characterSetup turns one into createCharacter's options.
import { BODY_MASS } from './masses.js';
import { z } from 'zod';
import { builtIn, defineType } from '../core/doc.js';
import { libraries, overridden, valuesOf } from '../core/library.js';
import { parsePath } from '../core/paths.js';
import { Layer, applied, clipsOfLayer } from './stack.js';
import { layerKinds } from './stages.js';
import { compileRule, Rule } from './rules.js';
import { PARKOUR_PRESETS } from './traversal/parkour.js';
import './traversal/affordance.js';
import { measureStyle } from './styles.js';
import { maskedBones, NodeLayout } from './bones.js';
import { groupLayers } from './groups.js';
import { Condition } from './layers/state-machine.js';
import { skillsetsOf, slotLayers } from './skillsets.js';
import { Driver } from './drivers.js';
import { bodyHolding, drawnBody, skeletonOf } from '../models/body.js';
import { resolver, programOf } from '../clips/library.js';
import { previewLayers, isOnCharacter } from '../clips/preview.js';
import { IDLE_CLIP } from './methods/synthesis.js';
import { bindRetarget } from './skeleton-retarget.js';

export const DETAILS = ['low', 'medium', 'high'];

// (its Body, place, momentum and pose are handed on as it goes over: modes.js)
export const Mode = z.object({
  name: z.string().default('Mode').meta({ description: "What it is known by: a Frame's root.mode while it is on" }),
  character: z.string().default('').meta({ ref: 'characters', title: 'Goes On As', description: 'The Character that moves its body meanwhile, by its own pipeline, layers and rules' }),
  when: z.array(Condition).default([]).meta({ description: 'What must all hold for it to go over, as a State Machine reads it: speed, seconds in the air, clearance, how deep the water is, an action, an input a game gives' }),
  until: z.array(Condition).default([]).meta({ description: 'What must all hold for it to come back (none: it stays). A little past where it went over, so it never wavers between' }),
  camera: z.string().default('').meta({ ref: 'cameras', description: "The Camera that follows it meanwhile, the project's of that name or a preset; the view eases over to it and back (none: Play's own)" }),
  enters: z.number().min(0).max(3).default(0.5).meta({ unit: 's', description: 'How long what is left of the pose before takes to be gone as it goes over' }),
  leaves: z.number().min(0).max(3).default(0.5).meta({ unit: 's', description: 'And as it comes back' }),
});

export const Character = defineType({
  name: 'Character', collection: 'characters',
  describe: 'What the runtime plays: its Body, its pipeline, its layer stack, the rules it follows and its level of detail',
  doc: 'The 3D Viewport plays the project\'s default Character when it opens (Default, made from its preset, in a project that had none); the top bar\'s picker chooses another, and the choice is kept for the project. The Gym runs one as character:<id>, as the course and realism checks do by default. Its layers apply coefficient layers first, then pose layers, each part in stack order; a rule\'s layers join while its action plays.',
  schema: z.object({
    body: z.object({
      id: z.string().default('xbot').meta({ ref: 'bodies', title: 'Body', description: 'The Body it is drawn as and moves in: a model with its Skeleton, face and geometry; the 3D Viewport draws the view Body instead when one is picked or saved (character.view_body)' }),
      outfit: z.string().default('').meta({ description: "The Body's outfit it wears, by name; all its geometry when none" }),
      inputs: z.record(z.string(), z.string()).default({}).meta({ description: "Each of the Body's inputs wired to an output of its layers, as <layer>.<output>" }),
    }).prefault({}).meta({ description: 'Its Body: the one it is drawn as, its outfit and what feeds its inputs' }),
    pipeline: z.string().default('').meta({ ref: 'pipelines', description: 'The pipeline whose model makes its motion' }),
    parkour: z.string().default('').meta({ ref: 'parkour', description: 'How its traversal rules meet the world (Rules, Affordance); Rules when none' }),
    modes: z.array(Mode).default([]).meta({ title: 'Modes', description: 'Other Characters it goes on as while something holds, on this Body, the first that holds first: a swimmer in deep water, a glider in the air, a rider when the game says' }),
    stands: z.string().default('').meta({ ref: 'clips', title: 'Stands In', description: 'The Clip it stands in, over its pipeline\'s: aya/idle, a man at ease who changes from leg to leg, aya/idle-upright, a woman standing straight, or one of your own; none: its pipeline\'s' }),
    mass: z.number().min(10).max(400).default(BODY_MASS).meta({ unit: 'kg', description: 'What it weighs: how water carries it, how it leans against what it carries, and how hard its muscles work' }),
    detail: z.enum(DETAILS).default('high').meta({ description: 'Level of detail: the model\'s quality tier, its first atoms',
      descriptions: { low: 'The fewest atoms: a walk and each move kind', medium: 'A third of the atoms', high: 'Every atom' } }),
    layers: z.array(Layer).default([]).meta({ description: 'Its layer stack' }),
    rules: z.array(z.string().meta({ ref: 'rules' })).default([]).meta({ description: 'The rules it follows, first match first' }),
    skillsets: z.array(z.string().meta({ ref: 'skillsets' })).default([]).meta({ description: 'The Skillsets it plays, filling its Slots, in order: the first holds a Slot played one at a time until another is used' }),
    clips: z.array(z.string().meta({ ref: 'clips' })).default([]).meta({ title: 'Game Clips', description: 'The Clips an exported game can play on it by name (playClip), each over the parts it moves; those its layers play can be too' }),
    drivers: z.array(Driver).default([]).meta({ description: 'Values driven each frame by an expression of what it does and is asked' }),
    ui: NodeLayout.default({ nodes: {}, frames: [] }).meta({ description: 'How the Node Editor lays out its graph: interface data, never the motion' }),
  }),
  layout: ['ui'],
  // (before Bodies a Character held its model, Skeleton, face and geometry: they move to its Body, models/body.js)
  migrate: (stored, id, has) => {
    const own = stored.link ? stored.override ?? {} : stored;
    if (!Object.keys(own).some((path) => HELD.includes(parsePath(path)[0]))) return undefined;
    const kept = Object.fromEntries(Object.entries(own).filter(([path]) => !HELD.includes(parsePath(path)[0])));
    const old = stored.link ? overridden(heldBy(stored.link.library, valuesOf('characters', stored)), own) : own;
    const { id: body, adds } = bodyHolding(old.model ?? 'xbot', old, id, has);
    return { values: stored.link ? { ...stored, override: { ...kept, 'body.id': body } } : { ...kept, body: { ...kept.body, id: body } }, adds };
  },
});

const HELD = ['model', 'skeleton', 'face', 'geometry'];
// (a library Character's model, Skeleton, face and geometry as it held them, read from its Body if it has one since)
function heldBy(library, values = {}) {
  if (!values.body) return { geometry: [], ...values };
  const body = libraries.get(library)?.block('bodies', values.body.id) ?? builtIn('bodies', values.body.id) ?? {};
  return { ...values, model: body.model ?? values.body.id, skeleton: body.skeleton || body.model, face: body.face, geometry: body.geometry ?? [] };
}
// (what does not fit, told once)
const told = new Set();
const reportOnce = (text) => { if (!told.has(text)) { told.add(text); console.warn(text); } };

// a layer as the runtime takes it: its mask as the bones it may move, and the rule it belongs to (it applies only while
// that rule's move plays)
// (the Clip a pipeline's synthesis stands in, as a layer that plays it, so it is collected with theirs)
// (a pipeline whose idle is a Clip, with the one its Character stands in)
function standingIn(pipeline, clip) {
  const synthesis = pipeline?.stages?.synthesis; if (!clip || synthesis?.settings?.idle !== 'clip') return pipeline;
  return { ...pipeline, stages: { ...pipeline.stages, synthesis: { ...synthesis, settings: { ...synthesis.settings, clip } } } };
}
const idleClip = (pipeline) => { const s = pipeline?.stages?.synthesis?.settings; return s?.idle === 'clip' ? [{ kind: 'clip', settings: { clip: s.clip ?? IDLE_CLIP } }] : []; };
export const runtimeLayer = (skeleton, rule) => (l) => ({ ...l, bones: maskedBones(skeleton, ...(l.masks ?? [l.mask])), ...(rule !== undefined && { rule }) });

// the retarget of the Body a Character is drawn as (the project's view Body, else its own) by its Skeleton, so its
// nodes read the body as drawn: the one place a Body's Skeleton crosses into the motion, as it is built; none drawn as
// bones alone or before its Skeleton is detected
const bindings = new WeakMap();
function drawnOf(character, data, model) {
  const body = drawnBody(character, data), skeleton = body?.model && data.skeletons?.[skeletonOf(body, data)];
  if (!skeleton) return null;
  const byModel = bindings.get(skeleton) ?? bindings.set(skeleton, new WeakMap()).get(skeleton);
  return byModel.get(model.skeleton) ?? byModel.set(model.skeleton, bindRetarget(skeleton, model.skeleton)).get(model.skeleton);
}

// a Character's modes that can be gone over to: [{ mode, block }], block the Character each goes on as; and a model with theirs by
// that Character's id, which its setup reads
export const modesOf = (character, data) => (character?.modes ?? []).flatMap((mode) => { const block = mode.character !== character.id && data.characters?.[mode.character]; return block ? [{ mode, block }] : []; });
export const withModes = (model, models) => (Object.keys(models).length ? { ...model, modes: models } : model);

// createCharacter's { pipeline, parkour, layers, rules, styles, items, drawn } for a Character, from the project's data and
// the loaded model: its pipeline, its Parkour (the project's, else the preset of its id), its stack then each rule's layers (its fix-ups, the kinds that apply last, after them), its rules
// compiled, the styles its layers name as measured, and the project's Items
// resolve: how its Clips are found by key (live views may play them as saved: library.js savedResolver)
export function characterSetup(character, data, model, { preview = isOnCharacter(), resolve = resolver(data) } = {}) {
  // (a rule its library's Character gained since the project linked it is read from that library)
  const ruleOf = (id) => data.rules?.[id] ?? (character.link && libraries.get(character.link.library)?.block('rules', id));
  const skillsets = skillsetsOf(character, data);
  const ruleIds = [...new Set([...(character.rules ?? []), ...skillsets.flatMap(([, s]) => s.rules)])];
  const rules = ruleIds.map((id) => ruleOf(id) && [id, Rule.schema.parse({ id, name: id, ...ruleOf(id) })]).filter(Boolean);
  const slotted = slotLayers(applied(character.layers), skillsets, data);
  slotted.issues.forEach(reportOnce);
  const expand = (stack) => groupLayers(applied(stack), data), own = groupLayers(slotted.layers, data).map(runtimeLayer(model.skeleton)), last = (l) => !!layerKinds.get(l.kind)?.last;
  // (the Clip preview, played in a Clip viewport's runtime, and on the Character only when asked: preview.js; played alone,
  // over the rest pose, its layer is isolated: the input's view, preview.js isolated)
  const previewing = preview ? previewLayers().map(runtimeLayer(model.skeleton)) : [];
  const layers = [...own.filter((l) => !last(l)), ...previewing, ...rules.flatMap(([id, r]) => expand(r.layers).map(runtimeLayer(model.skeleton, id))), ...own.filter(last)];
  const styles = new Map(layers.filter((l) => l.kind === 'style' && data.styles?.[l.settings.style]).map((l) => {
    const style = data.styles[l.settings.style], measured = measureStyle(model, style, data.actions);
    return [l.settings.style, measured && { ...measured, bones: maskedBones(model.skeleton, style.mask) }];
  }).filter(([, s]) => s));
  // (a Clip to stand in that is nowhere to be found: the pipeline's is played, never the data's cycles)
  const stands = character.stands && resolve(character.stands) ? character.stands : '';
  if (character.stands && !stands) reportOnce(`${character.name || character.id || 'A Character'} stands in the Clip ${character.stands}, which is not in the project: it stands in its pipeline's`);
  const pipeline = standingIn(data.pipelines?.[character.pipeline], stands);
  const parkour = data.parkour?.[character.parkour] ?? PARKOUR_PRESETS[character.parkour];
  const clips = new Map();
  // (and the Clips their Clips' own nodes play, each once, so a cycle ends)
  const collect = (list) => list.flatMap(clipsOfLayer).filter((id) => !clips.has(id)).forEach((id) => {
    const p = programOf(id, resolve, data); if (!p) return;
    clips.set(id, p); collect(p.graph.layers);
  });
  collect([...layers, ...idleClip(pipeline)]);
  // (each Character it goes on as, on the model of that one's pipeline: withModes)
  const modes = modesOf(character, data).filter(({ block }) => model.modes?.[block.id]).map(({ mode, block }) => ({ ...Mode.parse(mode), model: model.modes[block.id], setup: characterSetup(block, data, model.modes[block.id], { preview, resolve }) }));
  return { ...(modes.length && { modes }), ...(pipeline && { pipeline }), ...(parkour && { parkour }), layers, slots: slotted.slots, rules: rules.map(([id, r]) => compileRule(r, id)), styles, clips, items: data.items ?? {}, ...(character.mass && { mass: character.mass }), drawn: drawnOf(character, data, model) };
}
