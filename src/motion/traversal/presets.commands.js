// New Rule from Preset and New Character from Preset: a preset (presets.js) linked into the project, as Blender links a
// datablock from a library, with the styles its layers play: it reads as the preset does now, and edits of it are kept
// as overrides. A Character's rules are linked from their presets too (an everyday behaviour's from
// interact/presets.js), unless the project has rules of those ids already, which it then follows as they are; so are
// styles, items, its Parkour and a preset's pipeline.
import { z } from 'zod';
import { newId, ref } from '../../core/refs.js';
import { defineCommand, CommandError } from '../../core/commands.js';
import { Rule } from '../rules.js';
import { Character } from '../characters.js';
import { Style } from '../styles.js';
import { Pipeline } from '../stages.js';
import { Parkour } from './parkour.js';
import { Item } from '../interact/items.js';
import { presetLink, everydayRules } from '../preset-library.js';
import { RULE_PRESETS as EVERYDAY } from '../interact/presets.js';
import { Clip } from '../../clips/clip.js';
import { Camera } from '../camera.js';
import { RULE_PRESETS, CHARACTER_PRESETS } from './presets.js';

const DEFAULT_ID = 'Its id; the preset\'s name when left out';
const choice = (presets, what) => z.enum(Object.keys(presets)).meta({ description: what, descriptions: Object.fromEntries(Object.entries(presets).map(([k, p]) => [k, p.describe])) });
const fresh = (ctx, collection, id) => { if (ctx.doc.get([collection, id])) throw new CommandError(`${collection}["${id}"] exists`); };
const link = (ctx, type, id, preset) => ctx.doc.set([type.collection, id], presetLink(type, id, preset));
const once = (ctx, type, id) => { if (!ctx.doc.get([type.collection, id])) link(ctx, type, id); };
const stylesOf = (ctx, styles = {}) => { for (const style of Object.keys(styles)) once(ctx, Style, style); };
// a rule preset's rule as `id`, and the styles it plays the project has none of
const linkRule = (ctx, preset, id) => { stylesOf(ctx, RULE_PRESETS[preset].styles); link(ctx, Rule, id, preset); };

defineCommand({
  name: 'rule.from_preset', label: 'New Rule from Preset', effect: 'edit',
  describe: 'Make a Rule linked to a preset: a traversal (vault, mantle, climb, drop, gap, jump, balance, climb a tree), then edit it as any rule; edits are kept as overrides',
  input: z.object({ preset: choice(RULE_PRESETS, 'The preset it starts from'), id: newId('rules', 'rule', DEFAULT_ID).optional() }),
  run: (ctx, { preset, id = preset }) => { fresh(ctx, 'rules', id); linkRule(ctx, preset, id); return `rules["${id}"]`; },
});

defineCommand({
  name: 'character.from_preset', label: 'New Character from Preset', effect: 'edit',
  describe: "Make a Character linked to a preset (Default, a parkour runner, a walker) on a pipeline (the preset's own, else the first one, when left out), with the rules, items, styles and Parkour it uses linked from their presets where the project has none of those ids",
  doc: "A project without Characters gets Default when it loads, and the 3D Viewport plays it: the runner's traversal and the townsperson's everyday behaviours on a pipeline of its own.",
  input: z.object({ preset: choice(CHARACTER_PRESETS, 'The preset it starts from'), id: newId('characters', 'character', DEFAULT_ID).optional(), pipeline: ref('pipelines', 'Its pipeline; the preset\'s own, else the first one, when left out').optional() }),
  run: (ctx, { preset, id = preset, pipeline }) => {
    fresh(ctx, 'characters', id);
    const { rules, everyday = [], items = [], clips = [], stages, parkour, pipeline: preferred, camera } = CHARACTER_PRESETS[preset];
    for (const rule of rules) if (!ctx.doc.get(['rules', rule])) linkRule(ctx, rule, rule);
    for (const b of everyday) stylesOf(ctx, EVERYDAY[b].styles);
    for (const rule of everydayRules(everyday)) once(ctx, Rule, rule);
    for (const item of items) once(ctx, Item, item);
    for (const clip of clips) once(ctx, Clip, clip);
    if (camera && !Object.keys(ctx.doc.get(['cameras']) ?? {}).length) link(ctx, Camera, 'play', camera);
    if (parkour) once(ctx, Parkour, parkour);
    // (its pipeline: the one asked, else the preset's own, else the project's first, else Default's, as a new project has none)
    const own = pipeline ?? (stages ? preset : preferred ?? Object.keys(ctx.doc.get(['pipelines']) ?? {})[0] ?? 'default');
    if (!pipeline && !ctx.doc.get(['pipelines', own])) once(ctx, Pipeline, own);
    ctx.doc.set(['characters', id], { ...presetLink(Character, id, preset), pipeline: own });
    return `characters["${id}"]`;
  },
});
