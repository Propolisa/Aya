// Bodies: what a Character is drawn as and moves in. A model, the Skeleton it is bound by, its face cage, its geometry
// stack over the model, the inputs that stack reads from the graph playing it and its outfits. Every model in the
// catalogue (index.js) is a built-in Body of its key, so any model plays without authoring; one edited is kept as the
// project's link to it with the changes as its override.
import { z } from 'zod';
import { builtIn, defineType } from '../core/doc.js';
import { BUILTIN, defineBuiltIn, resolve, store } from '../core/library.js';
import { GeometryEdit } from '../geometry/stack.js';
import { geometryKinds } from '../geometry/registry.js';
import { defineUses } from '../core/cycles.js';
import { walkRefs } from '../core/refs.js';
import { Socket } from '../motion/interface.js';
import { NodeLayout } from '../motion/bones.js';
import { MODELS } from './index.js';
import '../geometry/fabric.js';

const REACH = 0.3;
const Face = z.object({
  mesh: z.enum(['gnm', 'mediapipe']).optional().meta({ title: 'Cage Mesh', description: "The mesh its cage is made of: GNM's head, the default, or MediaPipe's face mesh (a cage of MediaPipe's 478 points kept without one); face.mesh changes it" }),
  cage: z.array(z.number()).default([]).meta({ description: "Its face cage: its mesh's points on its face in rest pose (x, y, z a point, m in its model's space), which a face Clip's expression moves and the skin near follows; fitted to its face by the Face Landmarker while empty" }),
  inside: z.array(z.number()).optional().meta({ description: "GNM's teeth, gums and tongue as fitted with its GNM cage (x, y, z a point, m in its model's space), which a Procedural Mouth sets in its mouth; GNM's own laid in the mouth where empty" }),
  pins: z.array(z.object({ point: z.number().int().nonnegative(), at: z.array(z.number()).length(3) })).optional().meta({ description: "Points of its cage pinned to its face (point: the cage point, at: where on the face, m in its model's space), the cage bent smoothly to meet them, kept through a fit; face.pin pins one" }),
  identity: z.array(z.number()).optional().meta({ description: "GNM's identity its GNM cage was fitted with (GNM's identity components, in order), which face.identity changes by hand" }),
  axes: z.array(z.number()).optional().meta({ description: "How a move in GNM's space lies in its model's, as its GNM cage was fitted (3x3, columns GNM's x, y, z)" }),
  neutral: z.array(z.number()).optional().meta({ description: "The expression its face rests with as its GNM cage was fitted (GNM's expression components): a face plays from it, as a model's mouth may rest a little open" }),
  intensity: z.number().min(0).max(2).default(1).meta({ title: 'Intensity', description: "How strongly the face plays its performer's expression from their rest: 1 as performed, 0 at rest, past 1 stronger, eased so it stays one a face can make; blinks and gaze as performed" }),
  reach: z.number().positive().default(REACH).meta({ description: 'How far from the cage the skin follows it, in eye widths, falling off to none: the skin under the cage, not hair or a hood over it' }),
});
const Outfit = z.object({
  name: z.string().meta({ description: 'Its name, as a Character wearing it names it' }),
  entries: z.array(z.string()).default([]).meta({ description: 'The geometry entries worn in it, by name' }),
});

export const Body = defineType({
  name: 'Body', collection: 'bodies',
  describe: 'What a Character is drawn as and moves in: a model, the Skeleton it is bound by, its face cage, its geometry stack, the inputs that stack reads and its outfits',
  doc: "Each model is a built-in Body of its key, so any model plays as it is; an edit makes it the project's own link to the built-in, its changes kept as overrides (data.override_reset gives the built-in back). A Character names its Body (body.id), the outfit it wears and the graph outputs the Body's inputs read. The Scene panel draws every Character as another Body, a choice of the view (character.view_body). Nothing here writes the model's file.",
  schema: z.object({
    model: z.string().default('').meta({ description: 'The model it is drawn as, by its key in the catalogue (src/models); empty: its bones alone' }),
    skeleton: z.string().default('').meta({ ref: 'skeletons', description: 'The Skeleton its model is bound by; the one detected from its model when none' }),
    face: Face.prefault({}).meta({ description: 'How a face Clip plays on its face (face.edit adjusts the cage)' }),
    geometry: z.array(GeometryEdit).default([]).meta({ description: "Its geometry stack: changes made over its loaded model, as Blender's modifiers are (procedural eyes in place of its own, cloth, braids); never written to the model's file" }),
    inputs: z.array(Socket).default([]).meta({ description: 'What its geometry reads from the graph playing it, each typed with a default; a Character wires each to an output of its layers' }),
    outfits: z.array(Outfit).default([]).meta({ description: 'Sets of its geometry entries worn together; a Character wears one, or all of them when it names none' }),
    ui: NodeLayout.default({ nodes: {}, frames: [] }).meta({ description: 'How the Node Editor lays out its geometry: interface data' }),
  }),
  layout: ['ui'],
});

// (what its geometry entries name, as their kinds' settings do: a Fabric)
defineUses('bodies', (body) => (body.geometry ?? []).flatMap((e, i) => {
  const found = [], settings = geometryKinds.get(e.kind)?.settings;
  if (settings) walkRefs(settings, e.settings, (kind, id, keys) => found.push([kind, id, ['geometry', i, 'settings', ...keys]]));
  return found;
}));

// the built-in Bodies: one per model, and the bones alone
export const BONES = 'skeleton';
export const BUILT_IN = { ...Object.fromEntries(Object.entries(MODELS).map(([key, { name }]) => [key, { name, model: key }])), [BONES]: { name: 'Bones Only', model: '' } };
defineBuiltIn('bodies', BUILT_IN);

// a Body by its id: the project's, else the built-in one, whether the project names it or not
export const bodyAt = (data, id) => (id ? data.bodies?.[id] ?? builtIn('bodies', id) : undefined);
// the Body a Character is drawn as: the view's pick, else the project's default view Body, else its own, the first
// there is (`pick`: a player drawn apart from the others)
export const drawnBody = (character, data, pick = '') => [pick, data.settings?.project?.body, character?.body?.id].map((id) => bodyAt(data, id)).find(Boolean);
// the Body a Character itself names, whatever the view draws
export const ownBody = (character, data) => bodyAt(data, character?.body?.id);
// the id of the Skeleton a Body's model is bound by: its own, else the one detected from its model once there is one
export const skeletonOf = (body, data) => body?.skeleton || (data.skeletons?.[body?.model] ? body.model : '');

// Before Bodies a Character held its model, Skeleton, face and geometry. Its model names that model's built-in Body; what
// it held beyond the model makes a Body of the project's for that model, the built-in's link with those as its
// changes: { id, adds }, adds as core/doc.js migrate gives them. has(collection, id): what the project holds there.
const HELD = ['skeleton', 'face', 'geometry'];
export function bodyHolding(model, { skeleton = '', face, geometry = [] }, character, has) {
  const held = { ...(skeleton && skeleton !== model && { skeleton }), ...((face?.cage?.length || (face?.reach ?? REACH) !== REACH) && { face }), ...(geometry.length && { geometry }) };
  if (!Object.keys(held).length) return { id: model };
  const values = (id) => Body.schema.parse({ id, name: BUILT_IN[model]?.name ?? model, model, ...held });
  const holds = (id, kept) => { const now = Body.schema.parse({ id, name: id, ...resolve(Body, { id, ...kept }) }); return HELD.every((k) => JSON.stringify(now[k]) === JSON.stringify(values(id)[k])); };
  for (let n = 0; ; n++) {
    const id = [model, `${model}-${character}`][n] ?? `${model}-${character}-${n}`, kept = has('bodies', id);
    if (!kept) return { id, adds: [['bodies', id, BUILT_IN[model] ? store(Body, { ...values(id), link: { library: BUILTIN, id: model } }) : values(id)]] };
    if (holds(id, kept)) return { id, adds: [] };
  }
}
