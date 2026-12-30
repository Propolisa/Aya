// Skillsets: what a team makes in a project of its own (archery, combat, parkour) for any Character to use. A Character's
// stack declares Slots, named places its Skillsets fill with layers, as Unreal's linked anim layers and montage slots;
// a Skillset fills them, adds its rules after the Character's own and its Input Maps, and reads any Slot's outputs as a
// wire. It never edits the Character's nodes or another Skillset's. A Slot held one at a time goes to the Skillset whose
// action was used last, as a bow drawn by aiming; the one that lets it go eases out and reads its actions as released.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { defineLayer, layerKinds } from './stages.js';
import { Layer, stageOf } from './stack.js';
import { needsOf } from '../core/cycles.js';
import { NodeLayout } from './bones.js';
import { Bindings, Interface, defaultOf } from './interface.js';
import { rewiredAll } from '../core/wires.js';
import { PARTS } from './groups.js';

export const Skillset = defineType({
  name: 'Skillset', collection: 'skillsets',
  describe: "A system any Character can use, as archery or parkour: layers filling the Character's Slots, rules and Input Maps",
  doc: "A Character plays the Skillsets it lists (characters[...].skillsets), in order. Each fill plays its layers in the Character's Slot of that name and gives the Slot's outputs; a Character without the Slot plays none of it, reported. Made in a project of its own and linked (data.link), it plays as its library has it.",
  schema: z.object({
    for: z.string().default('').meta({ ref: 'characters', description: 'The Character it was made for, whose Slots it fills' }),
    fills: z.array(z.object({
      slot: z.string().meta({ description: "The Character's Slot it fills, by name" }),
      layers: z.array(Layer).default([]).meta({ description: 'Its layers, played in the Slot' }),
      outputs: Bindings.meta({ description: "What it gives each of the Slot's outputs: a value or a wire; the Slot's default when none" }),
    })).default([]).meta({ description: 'The Slots it fills' }),
    rules: z.array(z.string().meta({ ref: 'rules' })).default([]).meta({ description: "Rules it adds, after the Character's own" }),
    inputmaps: z.array(z.string().meta({ ref: 'inputmaps' })).default([]).meta({ title: 'Input Maps', description: 'Its Input Maps: the actions they bind are its own' }),
    ui: NodeLayout.default({ nodes: {}, frames: [] }).meta({ description: 'How the Node Editor lays out its graph' }),
  }),
  layout: ['ui'],
});

// (s a Slot eases a Skillset in or out over, as it takes or lets go of it)
export const BLEND = 0.25;
defineLayer({
  kind: 'slot', category: 'animation', stage: 'pose', stageOf: (s) => s.part ?? 'pose',
  describe: "A place its Character's Skillsets fill with layers, played here; its outputs read as the Skillset holding it gives them",
  settings: z.object({
    part: z.enum(PARTS).default('pose').meta({ description: 'The part of the stack its fills work in' }),
    mode: z.enum(['one', 'all']).default('one').meta({ description: 'Who plays in it', descriptions: { one: 'One Skillset at a time: the one whose action was used last', all: 'Every Skillset that fills it, in order' } }),
    blend: z.number().min(0).default(BLEND).meta({ description: 's a Skillset eases in or out over' }),
    outputs: Interface.outputs.meta({ description: 'What it gives the layers after it, each with a default: "<slot>.<output>"' }),
  }).catchall(z.unknown()),
  // (its outputs, from the fill of each Skillset in it by its weight there: slotLayers gives it `fills`)
  make: ({ outputs = [], fills = [] }, _model, { name } = {}) => (f) => {
    if (!f.outputs || Object.isFrozen(f.outputs)) return;
    for (const out of outputs) f.outputs[`${name}.${out.name}`] = outputOf(out, fills, f.inputs);
  },
});
// (an output as the fills give it: a number weighed by their weights, anything else the heaviest's)
function outputOf(out, fills, inputs) {
  let sum = 0, total = 0, heaviest = null, most = 0;
  for (const { key, bindings } of fills) {
    const b = bindings[out.name]; if (!b) continue;
    const w = +(inputs?.[heldKey(key)] ?? 0), value = b.input ? inputs?.[b.input] : b.value;
    if (value === undefined || value === null || w <= 0) continue;
    if (typeof value === 'number') { sum += w * value; total += w; }
    if (w > most) { most = w; heaviest = value; }
  }
  if (out.type === 'number' || out.type === 'bool') return total > 0 ? (out.type === 'bool' ? sum / total >= 0.5 : sum / total) : defaultOf(out);
  return heaviest ?? defaultOf(out);
}

// the input a fill's share of its Slot is read from, by its key "<slot>/<skillset>"
export const heldKey = (key) => `${key}.held`;

// A stack with each Slot's fills in its place, before it: each fill's layers named within its Skillset ("<skillset>/<layer>")
// and its wires to its own layers wired so, weighted by its share of the Slot (`held`). slots: each Slot with a fill, { name, mode, blend,
// fills: [{ key, actions }] }, the actions those of its Skillset's Input Maps; issues: what does not fit
export function slotLayers(layers, skillsets, data = {}) {
  const slots = [], issues = [], filled = new Set();
  const expanded = layers.flatMap((l) => {
    if (l.kind !== 'slot') return [l];
    const fills = fillsOf(l.name, skillsets);
    fills.forEach(({ id }) => filled.add(`${id}/${l.name}`));
    if (!fills.length) return [];
    slots.push({ name: l.name, mode: l.settings?.mode ?? 'one', blend: l.settings?.blend ?? BLEND, fills: fills.map(({ id, key }) => ({ key, actions: actionsOf(skillsets.find(([s]) => s === id)[1], data) })) });
    const played = fills.flatMap(({ key, layers: own }) => own.map((m) => ({ ...m, held: heldKey(key) })));
    const outputs = fills.map(({ id, fill, key }) => ({ key, bindings: scopedBindings(fill.outputs ?? {}, fill.layers, id) }));
    // (the Slot itself after them, giving its outputs, where it has any)
    return l.settings?.outputs?.length ? [...played, { ...l, settings: { ...l.settings, fills: outputs } }] : played;
  });
  for (const [id, set] of skillsets) {
    for (const fill of set.fills) if (!filled.has(`${id}/${fill.slot}`)) issues.push(`${id} fills the Slot ${fill.slot}, which this Character lacks`);
    const names = set.fills.flatMap((fill) => fill.layers.map((m) => m.name)), twice = names.filter((n, i) => names.indexOf(n) !== i);
    if (twice.length) issues.push(`${id} names ${[...new Set(twice)].join(', ')} in more than one Slot: each plays, its wires reading the last`);
  }
  return { layers: expanded, slots, issues };
}
// the Skillsets a Character plays, as [id, Skillset], each the project has
export const skillsetsOf = (character, data) => (character?.skillsets ?? []).flatMap((id) => (data.skillsets?.[id] ? [[id, Skillset.schema.parse({ id, name: id, ...data.skillsets[id] })]] : []));
// the fills of a Slot: each { id, set, at (its place in the Skillset's fills), key, layers named and wired within it }
export const fillsOf = (slot, skillsets) => skillsets.flatMap(([id, set]) => set.fills.flatMap((fill, at) => (fill.slot === slot
  ? [{ id, set, fill, at, key: `${slot}/${id}`, layers: scoped(fill.layers, id).map((m) => ({ ...m, name: `${id}/${m.name}` })) }] : [])));
const scoped = (layers, id) => rewiredAll(layers, new Map(layers.map((m) => [m.name, `${id}/${m.name}`])));
const scopedBindings = (bindings, layers, id) => rewiredAll({ bindings }, new Map(layers.map((m) => [m.name, `${id}/${m.name}`]))).bindings;
// (the actions a Skillset's Input Maps bind)
const actionsOf = (set, data) => [...new Set(set.inputmaps.flatMap((id) => (data.inputmaps?.[id]?.bindings ?? []).map((b) => b.action)))];

// A Skillset as a whole, as its overview pane shows it: the Slots it fills with their layers (each a pose or coefficient
// layer, or a node working out values), the actions it adds with the controls each device binds, its rules, the data it
// uses, and each Character of the project: whether it plays it and the Slots it lacks
export function summaryOf(id, data) {
  const set = data.skillsets?.[id]; if (!set) return null;
  const parsed = Skillset.schema.parse({ id, name: id, ...set });
  const slots = parsed.fills.map((f) => ({ slot: f.slot, layers: f.layers.map((l) => ({ name: l.name, kind: l.kind, part: layerKinds.get(l.kind)?.node ? 'value' : stageOf(l) })) }));
  const actions = new Map();
  for (const mapId of parsed.inputmaps) for (const b of data.inputmaps?.[mapId]?.bindings ?? []) {
    const row = actions.get(b.action) ?? actions.set(b.action, { action: b.action, devices: {} }).get(b.action), device = data.inputmaps[mapId].device;
    row.devices[device] = [...(row.devices[device] ?? []), ...b.controls];
  }
  const OWN = ['rules', 'inputmaps', 'characters', 'skillsets'], uses = {};
  for (const [c, used] of needsOf('skillsets', parsed)) if (!OWN.includes(c)) uses[c] = [...new Set([...(uses[c] ?? []), used])];
  const characters = Object.entries(data.characters ?? {}).map(([cid, c]) => {
    const has = new Set((c.layers ?? []).filter((l) => l.kind === 'slot').map((l) => l.name));
    return { id: cid, name: c.name ?? cid, plays: (c.skillsets ?? []).includes(id), lacks: slots.map((s) => s.slot).filter((s) => !has.has(s)) };
  });
  return { id, name: parsed.name, for: parsed.for, slots, actions: [...actions.values()], rules: parsed.rules, uses, characters };
}
