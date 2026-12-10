// The Mocap commands: a Mocap layer on the playing Character (a hand driven by the camera while the player drives the
// rest), and a take kept in the project as a clip on the corpus skeleton with its source video and settings.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { defineCommand, CommandError } from '../core/commands.js';
import { defineTopic } from '../core/help.js';
import { ref } from '../core/refs.js';
import { withLayer } from '../motion/stack.js';
import { PRESETS } from './match.js';
import '../motion/layers.js';

const Vec3 = z.tuple([z.number(), z.number(), z.number()]), Quat = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export const Take = defineType({
  name: 'Take', collection: 'takes', history: false,
  describe: 'A motion capture take: a clip on the corpus skeleton solved from a camera or an uploaded video, with its source video, the settings it was solved with and its licence',
  doc: 'The Mocap workspace records a take from the camera or reads one from a clip; each shows in the Data workspace as set "mocap", judged by the clip checks.',
  schema: z.object({
    source: z.enum(['camera', 'clip']).default('camera').meta({ description: 'Where it was captured' }),
    video: z.string().default('').meta({ description: "Its source video, in the project's media folder" }),
    licence: z.string().default('own capture').meta({ description: 'Its licence: own capture, or the uploaded clip\'s' }),
    settings: z.record(z.string(), z.unknown()).default({}).meta({ description: 'The models and solve settings it was made with' }),
    read: z.record(z.string(), z.unknown()).nullable().default(null).meta({ description: 'What it was last read again with, and the preset' }),
    fps: z.number().positive().default(30),
    frames: z.array(z.object({ root: Vec3, q: z.array(Quat), w: z.array(z.number().min(0).max(1)).optional() })).default([])
      .meta({ description: 'Its frames on the corpus skeleton: the root (m), each bone\'s own turn (w, x, y, z) and, where the camera was unsure of a bone, each bone\'s weight as real data (0 to 1)' }),
    quality: z.record(z.string(), z.unknown()).default({}).meta({ description: 'Its clip checks\' report, foot slide, jitter and floating' }),
    camera: z.string().default('').meta({ description: "The main camera's id in the rig, where known" }),
    project: z.string().default('').meta({ description: "The project whose media folder holds its videos (the one open when it was kept, if none)" }),
    sides: z.array(z.object({ video: z.string(), start: z.number().nullable().default(0), camera: z.string().default('') })).default([])
      .meta({ description: "The videos of the calibrated cameras beside the main one, each with when its recording began after the main one's (s; null where not known, found as it is read)" }),
    rig: z.record(z.string(), z.unknown()).nullable().default(null).meta({ description: 'The rig placing those cameras, the main one first, and its floor' }),
    rigs: z.array(z.object({ time: z.number(), rig: z.record(z.string(), z.unknown()) })).default([])
      .meta({ description: 'The rig as it changed while it recorded, a camera set aside after a move or placed again: each from its time (s) on' }),
    missing: z.array(z.object({ id: z.string(), label: z.string(), why: z.string() })).default([])
      .meta({ description: 'The cameras picked that recorded no video, and why' }),
  }),
});

defineTopic({ name: 'mocap', describe: 'Motion capture from one camera: live into a Mocap layer, or recorded and read from clips into takes',
  doc: 'mocap.layer adds a Mocap layer to a Character from a preset (Wave and Gestures: the right arm by angles, its hand and fingers by positions), fed by the Mocap workspace\'s camera. mocap.take_keep keeps a take solved in the workspace as a Take datablock.' });

defineCommand({
  name: 'mocap.layer', label: 'Add Mocap Layer', effect: 'edit',
  describe: "Add a Mocap layer to a Character's stack from a preset: the camera drives the parts of the body the preset matches (by angles or positions) while the rest plays the motion",
  input: z.object({ character: ref('characters', 'The Character'), preset: z.enum(Object.keys(PRESETS)).default('wave').meta({ description: 'Which parts follow the camera, and how',
      descriptions: Object.fromEntries(Object.entries(PRESETS).map(([id, p]) => [id, p.label])) }) }),
  run: (ctx, { character, preset }) => {
    const c = ctx.doc.data.characters?.[character]; if (!c) throw new CommandError(`no character ${character}`);
    const layers = withLayer(c.layers, 'mocap', { match: PRESETS[preset].match }), at = layers.findIndex((l) => !c.layers.some((b) => b.name === l.name));
    layers[at] = { ...layers[at], blend: { time: 0.4, curve: 'smooth' } };
    ctx.doc.set(['characters', character, 'layers'], layers);
    return `characters["${character}"].layers[${at}]`;
  },
});
