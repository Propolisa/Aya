// Parkour: how a Character's traversal rules meet the world, a stage whose methods share one contract. A method takes
// the rules compiled (rules.js) and the model, and gives them back as it matches them: each rule asks the World ahead
// (s.rise, s.ledge, s.world), the intent (s.askedSpeed, s.style, s.asked) and the body (s.speed, s.at) what it found
// (when, found), which faces ahead it takes (fits: the planner's lookahead and the braking before walls), which of its
// action's moves are candidates there (candidates) and what each costs (cost). Everything after is shared: the select
// stage ranks the candidates, the warp plans the winner onto what was found, then balance and the gyms judge it. A
// Parkour datablock picks a method with its settings, linked from the presets (Rules, Affordance); a Character names
// the one it uses.
import { z } from 'zod';
import { defineType } from '../../core/doc.js';
import { defineStage, defineMethod, stages, methodFor } from '../stages.js';

defineStage({ name: 'parkour', when: 'frame', block: 'parkour', describe: "How traversal rules meet the world ahead: what each finds, which faces it takes, which of its moves fit there and what each costs" });

defineMethod('parkour', {
  name: 'rules', describe: "Each rule's hand-set ranges and costs, as its situation measures them (rules.js, traversal/situations.js)",
  make: () => ({ rules: (compiled) => compiled }),
});

const methods = () => [...stages.get('parkour').methods.keys()];
export const Parkour = defineType({
  name: 'Parkour', collection: 'parkour',
  describe: 'How a Character\'s traversal rules meet the world: a method of the parkour stage and its settings, linked from the presets (Rules, Affordance)',
  schema: z.object({
    method: z.string().default('rules').meta({ description: 'The way rules meet the world', options: methods, descriptions: () => Object.fromEntries([...stages.get('parkour').methods.values()].map((m) => [m.name, m.describe])) }),
    settings: z.record(z.string(), z.unknown()).default({}).meta({ description: "The method's settings" }),
  }),
});

// each Parkour preset: its name and its pick (the method's defaults fill the rest)
export const PARKOUR_PRESETS = {
  rules: { name: 'Rules', method: 'rules' },
  affordance: { name: 'Affordance', method: 'affordance' },
};

// a Parkour datablock's method made with its settings; the stage's first method (Rules) for none
export const parkourOf = (block) => methodFor({ stages: { parkour: block } }, 'parkour');
