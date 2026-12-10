// The preset commands: rules, items and characters linked from the everyday presets (preset-library.js), edited after
// like any other, their edits kept as overrides.
import { z } from 'zod';
import { newId, ref } from '../../core/refs.js';
import { defineCommand, CommandError } from '../../core/commands.js';
import { Rule } from '../rules.js';
import { Style } from '../styles.js';
import { Character } from '../characters.js';
import { Item } from './items.js';
import { presetLink } from '../preset-library.js';
import { RULE_PRESETS, ITEM_PRESETS, CHARACTER_PRESETS } from './presets.js';

const choices = (presets) => z.enum(Object.keys(presets)).meta({ description: 'The preset', descriptions: Object.fromEntries(Object.entries(presets).map(([k, p]) => [k, `${p.label}: ${p.describe}`])) });
const link = (ctx, type, id, preset) => { ctx.doc.set([type.collection, id], presetLink(type, id, preset)); return `${type.collection}["${id}"]`; };

// a rule preset's rules and styles, each linked unless the project has one of its id (kept as it is)
function linkedRules(ctx, preset) {
  const { rules, styles = {} } = RULE_PRESETS[preset];
  return [...Object.keys(styles).map((id) => [Style, id]), ...Object.keys(rules).map((id) => [Rule, id])]
    .filter(([type, id]) => !ctx.doc.get([type.collection, id])).map(([type, id]) => link(ctx, type, id));
}

defineCommand({
  name: 'rule.preset', label: 'New Rule from Preset', effect: 'edit',
  describe: 'Make the rules of an everyday behaviour (sit on seats, touch things, pick up and carry, sneak, wade), and the styles they play, linked to their presets',
  doc: `Presets: ${Object.entries(RULE_PRESETS).map(([k, p]) => `${k} (${p.describe}; rules ${Object.keys(p.rules).join(', ')})`).join('; ')}. A rule or style of the same id already in the project is kept. character: also add the rules to that character.`,
  input: z.object({ preset: choices(RULE_PRESETS), character: ref('characters', 'A Character to follow the rules').optional() }),
  run: (ctx, { preset, character }) => {
    const made = linkedRules(ctx, preset);
    if (character) {
      const c = ctx.doc.get(['characters', character]); if (!c) throw new CommandError(`no characters["${character}"]`);
      ctx.doc.set(['characters', character], { ...c, rules: [...new Set([...c.rules, ...Object.keys(RULE_PRESETS[preset].rules)])] });
    }
    return made;
  },
});

defineCommand({
  name: 'item.preset', label: 'New Item from Preset', effect: 'edit',
  describe: 'Make an Item linked to a preset: a crate or a box, its size, mass, sockets and hold',
  input: z.object({ preset: choices(ITEM_PRESETS), id: newId('items', 'item', 'Its id; the preset\'s name when left out').optional() }),
  run: (ctx, { preset, id = preset }) => {
    if (ctx.doc.get(['items', id])) throw new CommandError(`items["${id}"] exists`);
    return link(ctx, Item, id, preset);
  },
});

defineCommand({
  name: 'character.preset', label: 'New Character from Preset', effect: 'edit',
  describe: 'Make a Character linked to a preset with the rules, styles and items it uses (the townsperson walks, sits, touches, carries, sneaks and wades)',
  input: z.object({ preset: choices(CHARACTER_PRESETS), id: newId('characters', 'character', 'Its id; the preset\'s name when left out').optional(), pipeline: ref('pipelines', 'Its pipeline; the first one when left out').optional() }),
  run: (ctx, { preset, id = preset, pipeline }) => {
    if (ctx.doc.get(['characters', id])) throw new CommandError(`characters["${id}"] exists`);
    const p = CHARACTER_PRESETS[preset], made = p.rules.flatMap((r) => linkedRules(ctx, r));
    const items = p.items.filter((i) => !ctx.doc.get(['items', i])).map((i) => link(ctx, Item, i));
    ctx.doc.set(['characters', id], { ...presetLink(Character, id, preset), pipeline: pipeline ?? Object.keys(ctx.doc.get(['pipelines']) ?? {})[0] ?? '' });
    return [...made, ...items, `characters["${id}"]`];
  },
});
