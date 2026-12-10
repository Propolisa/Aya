// Priors: what a body can do, as data the checks judge motion against. Each joint's limits come from the first rule
// whose pattern matches its name: its fastest turn relative to its parent, its range of motion as a swing (how far its
// bone turns from rest) and a twist (about the bone, each way), and the root's fastest travel. Presets ship as data;
// a project's own priors join with definePrior.
import { z } from 'zod';

const Rule = z.object({
  joints: z.string().meta({ description: 'A pattern matching the joint names the rule covers' }),
  speed: z.number().positive().meta({ description: 'Fastest turn relative to its parent, degrees a second' }),
  swing: z.number().positive().max(180).meta({ description: 'Furthest its bone turns from rest, degrees' }),
  twist: z.number().positive().max(180).meta({ description: 'Furthest it twists about its bone each way, degrees' }),
});
export const Prior = z.object({
  name: z.string(),
  describe: z.string().default(''),
  joints: z.array(Rule).meta({ description: 'Joint limits, the first rule matching a joint applies; a last rule of .* covers the rest' }),
  root: z.object({ speed: z.number().positive().meta({ description: 'Fastest travel of the root, m/s' }) }),
});

// An adult's limits on 100STYLE's skeleton, the corpus's and the runtime's: about twice what 100STYLE's and HOLD's
// clean capture reach (their 99.99th percentiles), within what anatomy allows.
export const HUMAN_ADULT = Prior.parse({
  name: 'Human adult', describe: 'An adult body on the corpus skeleton: joint speeds and ranges the clean motion capture stays within',
  joints: [
    { joints: '^(Neck|Head)$', speed: 720, swing: 70, twist: 60 },
    { joints: '^Chest', speed: 540, swing: 50, twist: 45 },
    { joints: 'Collar$', speed: 900, swing: 75, twist: 60 },
    { joints: 'Knee$', speed: 1800, swing: 160, twist: 60 },
    { joints: '.*', speed: 2000, swing: 175, twist: 175 },
  ],
  root: { speed: 12 },
});

export const priors = new Map([['human-adult', HUMAN_ADULT]]);
export const definePrior = (id, prior) => (priors.set(id, Prior.parse(prior)), prior);
export const PriorId = z.string().default('human-adult').meta({ description: 'The prior judged against (priors.js)' });

// each joint's limits under a prior, found once per skeleton
const found = new WeakMap();
export function limitsOf(prior, skeleton) {
  const own = found.get(skeleton) ?? found.set(skeleton, new Map()).get(skeleton);
  if (!own.has(prior)) { const rules = prior.joints.map((r) => [new RegExp(r.joints), r]); own.set(prior, skeleton.names.map((name) => rules.find(([re]) => re.test(name))?.[1] ?? null)); }
  return own.get(prior);
}
export const priorOf = (id) => priors.get(id) ?? HUMAN_ADULT;
