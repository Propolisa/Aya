// Behaviours of a project's own: rules made and edited as one, a node of the Node Editor, as a node group is in Blender.
// The presets' behaviours are the rule presets; a project makes its own by duplicating one (node.duplicate_move).
import { z } from 'zod';
import { defineType } from '../core/doc.js';

export const Behaviour = defineType({
  name: 'Behaviour', collection: 'behaviours',
  describe: 'Rules made and edited as one, a node of the Node Editor: a copy of a preset behaviour, or one made from rules',
  doc: 'Duplicating a behaviour node (Shift D) makes one: a local copy of the behaviour and its rules, each editable on its own. Its rules are its own by id; a Character follows those it lists.',
  schema: z.object({
    describe: z.string().default('').meta({ description: 'What it does' }),
    rules: z.array(z.string().meta({ ref: 'rules' })).default([]).meta({ description: 'Its rules, in the order a Character follows them' }),
  }),
});
