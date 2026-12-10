// The behaviours a Character's rules come from: the runner's traversal, each everyday one (sit, touch, carry, sneak,
// wade, high five) and the project's own (Behaviour datablocks). The Node Editor shows a Character's rules by behaviour,
// a node each; rules from none show in a Rules node of their own. A view of the rules, never data.
import { RULE_PRESETS as TRAVERSAL } from '../motion/traversal/presets.js';
import { RULE_PRESETS as EVERYDAY } from '../motion/interact/presets.js';
import '../motion/behaviours.js';
import { defineRefs } from '../core/refs.js';

// the preset a project's rule comes from: the one it links to, else the one of its id
const presetOf = (id, block) => (block?.link?.library === 'presets' ? block.link.id : id);
const preset = (b) => ({ ...b, memberOf: presetOf });
export const BEHAVIOURS = [
  preset({ id: 'traversal', label: 'Traversal', describe: 'The runner\'s parkour: vault, step, mantle, climb, drop, leap gaps, jump, balance along beams and climb trunks', presets: Object.keys(TRAVERSAL) }),
  ...Object.entries(EVERYDAY).map(([id, p]) => preset({ id, label: p.label, describe: p.describe, presets: Object.keys(p.rules) })),
];
export const OWN = { id: 'rules', label: 'Rules', describe: 'Rules of its own, from no behaviour', presets: [], memberOf: (id) => id };

// the presets' behaviours, then the project's own, whose rules belong to them by id
export const behavioursIn = (data) => [...BEHAVIOURS, ...Object.values(data?.behaviours ?? {})
  .map((b) => ({ id: b.id, label: b.name, describe: b.describe, presets: b.rules, local: true, memberOf: (id) => id }))];
defineRefs('behaviours', (data) => behavioursIn(data).map((b) => ({ id: b.id, name: b.label, describe: b.describe })));
const has = (b, id, block) => b.presets.includes(b.memberOf(id, block));
// (a project's own behaviour listing a rule takes it before the preset it links to)
export const behaviourOf = (id, block, data) => {
  const all = behavioursIn(data);
  return all.find((b) => b.local && has(b, id, block)) ?? all.find((b) => !b.local && has(b, id, block)) ?? OWN;
};
// a rule's place among its behaviours' and its behaviour's rules, as they are listed: the order it is followed in
export function orderOf(id, block, data) {
  const b = behaviourOf(id, block, data);
  return b === OWN ? null : behavioursIn(data).findIndex((x) => x.id === b.id) * 1000 + b.presets.indexOf(b.memberOf(id, block));
}
