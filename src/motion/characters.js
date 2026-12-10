// Characters: what the runtime plays. A model (its mesh) or the skeleton alone, the Pipeline that makes its motion, its
// layer stack, the Rules it follows and its level of detail. characterSetup turns one into createCharacter's options.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { libraries } from '../core/library.js';
import { Layer, applied, clipsOfLayer } from './stack.js';
import { layerKinds } from './stages.js';
import { compileRule, Rule } from './rules.js';
import { PARKOUR_PRESETS } from './traversal/parkour.js';
import './traversal/affordance.js';
import { measureStyle } from './styles.js';
import { maskedBones, NodeLayout } from './bones.js';
import { groupLayers } from './groups.js';
import { Driver } from './drivers.js';
import { GeometryEdit } from '../geometry/stack.js';
import { resolver, programOf } from '../clips/library.js';
import { previewLayers, isOnCharacter } from '../clips/preview.js';
import { IDLE_CLIP } from './methods/synthesis.js';
import { bindRetarget } from './skeleton-retarget.js';

export const DETAILS = ['low', 'medium', 'high'];

export const Character = defineType({
  name: 'Character', collection: 'characters',
  describe: 'What the runtime plays: a model or the skeleton, its pipeline, its layer stack, the rules it follows and its level of detail',
  doc: 'The 3D Viewport plays the project\'s default Character when it opens (Default, made from its preset, in a project that had none); the top bar\'s picker chooses another, and the choice is kept for the project. The Gym runs one as character:<id>, as the course and realism checks do by default. Its layers apply coefficient layers first, then pose layers, each part in stack order; a rule\'s layers join while its action plays.',
  schema: z.object({
    model: z.string().default('xbot').meta({ description: 'The model it is drawn as by default, or skeleton for the bones alone; the 3D Viewport draws the view model instead when one is picked or saved (character.view_model)' }),
    skeleton: z.string().default('').meta({ ref: 'skeletons', description: 'The Skeleton its model is bound by; detected from the model when none' }),
    pipeline: z.string().default('').meta({ ref: 'pipelines', description: 'The pipeline whose model makes its motion' }),
    parkour: z.string().default('').meta({ ref: 'parkour', description: 'How its traversal rules meet the world (Rules, Affordance); Rules when none' }),
    detail: z.enum(DETAILS).default('high').meta({ description: 'Level of detail: the model\'s quality tier, its first atoms',
      descriptions: { low: 'The fewest atoms: a walk and each move kind', medium: 'A third of the atoms', high: 'Every atom' } }),
    layers: z.array(Layer).default([]).meta({ description: 'Its layer stack' }),
    rules: z.array(z.string().meta({ ref: 'rules' })).default([]).meta({ description: 'The rules it follows, first match first' }),
    face: z.object({
      cage: z.array(z.number()).default([]).meta({ description: "Its face cage: MediaPipe's 478 face points on its face in rest pose (x, y, z a point, m in its model's space), which a face Clip's expression moves and the skin near follows; fitted to its face by the Face Landmarker while empty" }),
      reach: z.number().positive().default(0.3).meta({ description: 'How far from the cage the skin follows it, in eye widths, falling off to none: the skin under the cage, not hair or a hood over it' }),
    }).default({ cage: [], reach: 0.3 }).meta({ description: 'How a face Clip plays on its face (face.edit adjusts the cage)' }),
    geometry: z.array(GeometryEdit).default([]).meta({ description: "Its geometry stack: changes made over its loaded model, as Blender's modifiers are (procedural eyes in place of its own); its own, as they fit its model and face cage, and never written to the model's file" }),
    drivers: z.array(Driver).default([]).meta({ description: 'Values driven each frame by an expression of what it does and is asked' }),
    ui: NodeLayout.default({ nodes: {}, frames: [] }).meta({ description: 'How the Node Editor lays out its graph: interface data, never the motion' }),
  }),
  layout: ['ui'],
});

// a layer as the runtime takes it: its mask as the bones it may move, and the rule it belongs to (it applies only while
// that rule's move plays)
// (the Clip a pipeline's synthesis stands in, as a layer that plays it, so it is collected with theirs)
const idleClip = (pipeline) => { const s = pipeline?.stages?.synthesis?.settings; return s?.idle === 'clip' ? [{ kind: 'clip', settings: { clip: s.clip ?? IDLE_CLIP } }] : []; };
const runtimeLayer = (skeleton, rule) => (l) => ({ ...l, bones: maskedBones(skeleton, ...(l.masks ?? [l.mask])), ...(rule !== undefined && { rule }) });

// the retarget of the model a Character is drawn as (the project's view model, else its own) by its Skeleton, so its
// nodes read the body as drawn; none drawn as bones alone or before its Skeleton is detected
const bindings = new WeakMap();
function drawnOf(character, data, model) {
  const key = data.settings?.project?.model || character.model, own = data.skeletons?.[character.skeleton];
  const skeleton = own && (!own.model || own.model === key) ? own : data.skeletons?.[key];
  if (!skeleton || key === 'skeleton') return null;
  const byModel = bindings.get(skeleton) ?? bindings.set(skeleton, new WeakMap()).get(skeleton);
  return byModel.get(model.skeleton) ?? byModel.set(model.skeleton, bindRetarget(skeleton, model.skeleton)).get(model.skeleton);
}

// createCharacter's { pipeline, parkour, layers, rules, styles, items, drawn } for a Character, from the project's data and
// the loaded model: its pipeline, its Parkour (the project's, else the preset of its id), its stack then each rule's layers (its fix-ups, the kinds that apply last, after them), its rules
// compiled, the styles its layers name as measured, and the project's Items
// resolve: how its Clips are found by key (live views may play them as saved: library.js savedResolver)
export function characterSetup(character, data, model, { preview = isOnCharacter(), resolve = resolver(data) } = {}) {
  // (a rule its library's Character gained since the project linked it is read from that library)
  const ruleOf = (id) => data.rules?.[id] ?? (character.link && libraries.get(character.link.library)?.block('rules', id));
  const rules = character.rules.map((id) => ruleOf(id) && [id, Rule.schema.parse({ id, name: id, ...ruleOf(id) })]).filter(Boolean);
  const expand = (stack) => groupLayers(applied(stack), data), own = expand(character.layers).map(runtimeLayer(model.skeleton)), last = (l) => !!layerKinds.get(l.kind)?.last;
  // (the Clip preview, played in a Clip viewport's runtime, and on the Character only when asked: preview.js; played alone,
  // over the rest pose, its layer is isolated: the input's view, preview.js isolated)
  const previewing = preview ? previewLayers().map(runtimeLayer(model.skeleton)) : [];
  const layers = [...own.filter((l) => !last(l)), ...previewing, ...rules.flatMap(([id, r]) => expand(r.layers).map(runtimeLayer(model.skeleton, id))), ...own.filter(last)];
  const styles = new Map(layers.filter((l) => l.kind === 'style' && data.styles?.[l.settings.style]).map((l) => {
    const style = data.styles[l.settings.style], measured = measureStyle(model, style, data.actions);
    return [l.settings.style, measured && { ...measured, bones: maskedBones(model.skeleton, style.mask) }];
  }).filter(([, s]) => s));
  const pipeline = data.pipelines?.[character.pipeline];
  const parkour = data.parkour?.[character.parkour] ?? PARKOUR_PRESETS[character.parkour];
  const clips = new Map();
  // (and the Clips their Clips' own nodes play, each once, so a cycle ends)
  const collect = (list) => list.flatMap(clipsOfLayer).filter((id) => !clips.has(id)).forEach((id) => {
    const p = programOf(id, resolve, data); if (!p) return;
    clips.set(id, p); collect(p.graph.layers);
  });
  collect([...layers, ...idleClip(pipeline)]);
  return { ...(pipeline && { pipeline }), ...(parkour && { parkour }), layers, rules: rules.map(([id, r]) => compileRule(r, id)), styles, clips, items: data.items ?? {}, drawn: drawnOf(character, data, model) };
}
