// Lab Scenes: a Cloth Lab scene (cloth/scenes.js) at its parameters, made of a Fabric. Every scene is built in at its
// defaults, so a project links the ones it tests and keeps its changes as overrides.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { defineBuiltIn } from '../core/library.js';
import { SCENES, paramsOf } from './cloth/scenes.js';
import './fabric.js';

export const LabScene = defineType({
  name: 'Lab Scene', collection: 'labs',
  describe: 'A Cloth Lab scene: a fabric test or an edge case of cloth, its parameters, and the Fabric it is made of',
  doc: 'Each scene of the Cloth Lab is built in. Its readouts measure it against its targets as it plays in the Cloth Lab workspace.',
  schema: z.object({
    scene: z.enum(SCENES.map((s) => s.name)).catch('cantilever').meta({ title: 'Scene', description: 'The scene it plays' }),
    params: z.record(z.string(), z.union([z.number(), z.string()])).default({}).meta({ title: 'Parameters', description: "The scene's parameters, by name: those left out are its defaults" }),
    fabric: z.string().default('').catch('').meta({ ref: 'fabrics', title: 'Fabric', description: "What its cloth is made of; none, the scene's own fabric, tuned to what it tests" }),
  }),
});

defineBuiltIn('labs', Object.fromEntries(SCENES.map((s) => [s.name, { name: s.label, scene: s.name, params: paramsOf(s) }])));
