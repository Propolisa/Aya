// Things to touch (markup tagged touch, or the rule's own tag: an intercom, a parcel, a hook, a raised hand to high five): the reach whose hand went nearest
// as high plays, the body stood where its recorded arm, as long from the shoulder and as level, ends on the thing and
// turned so its hand goes there; a reach layer aimed at what was found draws the wrist onto it around the reach's peak.
import { defineSituation, within } from '../situations.js';
import { reachOf } from './measure.js';
const flat = (s, at) => Math.hypot(at[0] - s.at[0], at[2] - s.at[2]);
// the hands a rule reaches with, as its reach layers aimed at what it found name them (a reach by another costs OTHER_HAND)
const OTHER_HAND = 10;
const handsOf = (rule) => (rule.layers ?? []).filter((l) => l.kind === 'reach' && l.enabled !== false && l.settings?.space === 'found').map((l) => l.settings.part);

defineSituation({
  kind: 'touch', label: 'Thing to touch', describe: "A thing marked to touch (or with the rule's tag) within the distance, its height over the ground in the height range",
  find(s, rule, world) {
    if (!world || s.seated || s.carrying) return null;
    const tag = rule.tag || 'touch', things = (world.markup?.(s.at, rule.distance + 1) ?? []).filter((m) => m.tags.includes(tag) && m.centre && flat(s, m.centre) <= rule.distance && within(m.centre[1] - s.base, rule.height));
    const near = things.sort((a, b) => flat(s, a.centre) - flat(s, b.centre))[0];
    return near ? { target: near.centre, name: near.name, distance: flat(s, near.centre), hands: handsOf(rule) } : null;
  },
  target: ({ name, target }) => ({ name, at: target }),
  cost(m, s, thing) {
    const { at, part } = reachOf(s.model, m), other = thing.hands.length && !thing.hands.includes(part);
    return (at[1] - (thing.target[1] - s.base)) ** 2 + 0.5 * (Math.hypot(at[0], at[2]) - flat(s, thing.target)) ** 2 + (other ? OTHER_HAND : 0);
  },
  spot(thing, m, s) {
    const { at: wrist, shoulder, part, peak } = reachOf(s.model, m), arm = wrist.map((v, k) => v - shoulder[k]), level = Math.hypot(arm[0], arm[2]) || 1;
    const out = Math.sqrt(Math.max(0, Math.hypot(...arm) ** 2 - (thing.target[1] - s.base - shoulder[1]) ** 2)), [ahead, left] = [shoulder[0] + arm[0] / level * out, shoulder[2] + arm[2] / level * out];
    const reach = Math.hypot(ahead, left), away = [s.at[0] - thing.target[0], s.at[2] - thing.target[2]], l = Math.hypot(...away) || 1, at = [thing.target[0] + away[0] / l * reach, thing.target[2] + away[1] / l * reach];
    return { at, from: at, heading: Math.atan2(thing.target[0] - at[0], thing.target[2] - at[1]) - Math.atan2(left, ahead), part, peak };
  },
});
