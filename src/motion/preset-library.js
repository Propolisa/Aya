// The presets as a library (core/library.js): every Character, Pipeline, Parkour, Rule, Style, Item, Input Map, Camera, Time and Clip preset,
// each layer stack preset as a Group, and the standard gyms, is a datablock a project links to, so improvements to the presets reach each
// project that uses them. Importing it registers the library and the types it serves, so any reader of a project
// resolves its links.
import { defineLibrary, linked } from '../core/library.js';
import './characters.js';
import './rules.js';
import './styles.js';
import './stages.js';
import './interact/items.js';
import './groups.js';
import './uses.js';
import { layerOf, stageOf } from './stack.js';
import { PRESETS as LAYER_PRESETS } from './presets.js';
import { RULE_PRESETS, CHARACTER_PRESETS } from './traversal/presets.js';
import '../clips/clip.js';
import { PARKOUR_PRESETS } from './traversal/parkour.js';
import { RULE_PRESETS as EVERYDAY, ITEM_PRESETS, CHARACTER_PRESETS as TOWNSFOLK } from './interact/presets.js';
import { INPUT_PRESETS } from '../input/presets.js';
import { TIME_PRESETS } from './time.js';
import { CAMERA_PRESETS } from './camera.js';
import { generate } from './gym.js';
import './gyms/course.js';
import './gyms/control.js';
import './gyms/walls.js';
import './gyms/climbs.js';
import './gyms/feel.js';
import './interact/gym.js';

const map = (presets, f) => Object.fromEntries(Object.entries(presets).map(([id, p]) => [id, f(p, id)]));
const merged = (parts) => Object.assign({}, ...parts.filter(Boolean));
// the rule ids of everyday behaviours
export const everydayRules = (behaviours = []) => behaviours.flatMap((b) => Object.keys(EVERYDAY[b].rules));

const BLOCKS = {
  characters: {
    ...map(CHARACTER_PRESETS, ({ name, rules, everyday, layers = [], stages, parkour, pipeline = '' }, id) => ({ ...(name && { name }), ...(parkour && { parkour }), rules: [...rules, ...everydayRules(everyday)], layers, pipeline: stages ? id : pipeline })),
    ...map(TOWNSFOLK, ({ rules }) => ({ rules: everydayRules(rules) })),
  },
  pipelines: map(Object.fromEntries(Object.entries(CHARACTER_PRESETS).filter(([, p]) => p.stages)), ({ name, stages }) => ({ ...(name && { name }), stages })),
  parkour: PARKOUR_PRESETS,
  rules: { ...map(RULE_PRESETS, (p) => p.rule), ...merged(Object.values(EVERYDAY).map((p) => p.rules)) },
  styles: merged([...Object.values(RULE_PRESETS), ...Object.values(EVERYDAY)].map((p) => p.styles)),
  items: map(ITEM_PRESETS, (p) => p.values),
  inputmaps: INPUT_PRESETS,
  times: map(TIME_PRESETS, ({ name, values }) => ({ name, ...values })),
  cameras: map(CAMERA_PRESETS, ({ describe, ...camera }) => camera),
  groups: map(LAYER_PRESETS, ({ label, layers }) => {
    const made = layers.map(({ kind, settings, name }) => layerOf(kind, settings, name));
    return { name: label, part: stageOf(made[0]), layers: made };
  }),
};

// the standard gyms, each its generator's with its defaults (the town's course and everyday scenarios among them), made
// when first asked for; a project's results stay its own, kept as its override
export const STANDARD_GYMS = ['course', 'ledges', 'control', 'feel', 'interactions', 'walls'];
let gyms = null;
const blocksOf = (collection) => (collection === 'gyms'
  ? (gyms ??= Object.fromEntries(STANDARD_GYMS.map((id) => { const { settings, level, scenarios } = generate({ generator: id }); return [id, { name: id, generator: id, settings, level, scenarios }]; })))
  : BLOCKS[collection]);

// presets renamed since projects linked them, by their old id
const RENAMED = { everyone: 'default' };

defineLibrary({ name: 'presets', label: 'Presets', block: (collection, id) => blocksOf(collection)?.[RENAMED[id] ?? id], ids: (collection) => Object.keys(blocksOf(collection) ?? {}) });

// a preset linked into the project as `id`, as readers see it
export const presetLink = (type, id, preset = id) => linked(type, id, { library: 'presets', id: preset });
