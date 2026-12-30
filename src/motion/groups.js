// Node groups: layers kept together as a Group datablock any Character can use, as Blender's node groups are. A group
// layer in a stack plays its group's layers in its place, each weighted by the group layer's weight, on when both are
// on, within both masks; a group holds layers of one part of the stack (coefficient or pose). Its interface's inputs
// are the scope its layers read (interface.js), each given by the group layer's bindings or its default.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { defineLayer } from './stages.js';
import { Layer } from './stack.js';
import { NodeLayout } from './bones.js';
import { Bindings, Interface } from './interface.js';
import { cycleText, cycleThrough, usable, usesOf } from '../core/cycles.js';
import './uses.js';
import { rewiredAll } from '../core/wires.js';

export const PARTS = ['coefficients', 'pose'];
export const Group = defineType({
  name: 'Group', collection: 'groups',
  describe: 'Layers kept together for any Character to use: a group layer in a stack plays them in its place',
  doc: 'node.group_make makes one from selected layer nodes; a group layer (layer.add kind group, settings.group) plays it; node.group_ungroup puts its layers back in the stack.',
  schema: z.object({
    part: z.enum(PARTS).default('pose').meta({ description: 'The part of the stack its layers work in' }),
    layers: z.array(Layer).default([]).meta({ description: 'Its layers, in the order they apply' }),
    ...Interface,
    ui: NodeLayout.default({ nodes: {}, frames: [] }).meta({ description: 'How the Node Editor lays out its graph' }),
  }),
  layout: ['ui'],
});

defineLayer({
  kind: 'group', category: 'animation', stage: 'pose', stageOf: (s) => s.part ?? 'pose', describe: 'A Group\'s layers, played in its place in the stack',
  settings: z.object({
    group: z.string().default('').meta({ ref: 'groups', description: 'The group it plays' }),
    part: z.enum(PARTS).default('pose').meta({ description: 'The part of the stack its group works in' }),
    inputs: Bindings,
  }),
  // (expanded into its group's layers before the runtime runs them: groupLayers)
  make: () => () => {},
});

// a stack with each group layer replaced by its group's layers, groups within groups as well, weighted, enabled and
// masked by it, each called with its group's inputs as its scope (within the calls it is in). A group that would play
// itself (A uses B uses A) plays nothing there, reported with its path (core/cycles.js).
export const groupLayers = (layers, data = {}, from = null) => layers.flatMap((l) => {
  if (l.kind !== 'group') return [l];
  const path = `groups/${l.settings?.group}`, group = data.groups?.[l.settings?.group];
  if (!group) return [];
  if (from && !usable(data, from, path)) return reportCycle(l, cycleThrough(path, (p) => usesOf(data, p))), [];
  const call = group.inputs?.length ? [{ inputs: group.inputs, bindings: l.settings.inputs ?? {} }] : [];
  return scoped(groupLayers(group.layers ?? [], data, path), l.name).map((m) => ({ ...m, calls: [...call, ...(m.calls ?? [])], name: `${l.name}/${m.name}`,
    weight: l.weight * m.weight, enabled: l.enabled && m.enabled, masks: [...(l.masks ?? [l.mask]), ...(m.masks ?? [m.mask])] }));
});

// (a group's layers as the group layer `name` plays them: each named within it, as its scope keys their outputs, and its
// wires to one another wired so)
const scoped = (layers, name) => rewiredAll(layers, new Map(layers.map((m) => [m.name, `${name}/${m.name}`])));

// a use that would close a cycle, reported once on the layer that makes it: it plays its inputs' defaults there
const reported = new Set();
export function reportCycle(layer, cycle) {
  const text = `${layer.name}: ${cycleText(cycle ?? [])}, so it plays its inputs' defaults there`;
  if (!reported.has(text)) { reported.add(text); console.warn(text); }
}
