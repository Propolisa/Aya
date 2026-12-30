// What a stack's layers use (core/cycles.js): the datablocks each layer's settings name by its kind's schema, as a group
// layer names its Group and a Clip's node its Clip, so a Group or Clip that plays itself, directly or through others, is
// found as a cycle; and the script a kind names where no built-in has it (a layer's or node's kind, a stage's method), so
// a link brings it and a project without it is told.
import { defineUses, needsOf } from '../core/cycles.js';
import { walkRefs } from '../core/refs.js';
import { layerKinds, stages } from './stages.js';

// (a kind of a registry no built-in has: the script of that id)
const scriptOf = (registry, kind) => (registry?.get(kind) && !registry.get(kind).script ? [] : [['scripts', kind]]);

const layersUse = (block) => {
  const found = [];
  for (const [i, layer] of (block.layers ?? []).entries()) {
    walkRefs(layerKinds.get(layer.kind)?.settings, layer.settings, (kind, id, keys) => found.push([kind, id, ['layers', i, 'settings', ...keys]]));
    found.push(...scriptOf(layerKinds, layer.kind));
  }
  return found;
};
for (const collection of ['characters', 'groups', 'rules', 'clips']) defineUses(collection, layersUse);
// (a Skillset's: each fill's layers, at their place in it)
defineUses('skillsets', (block) => (block.fills ?? []).flatMap((fill, i) => layersUse(fill).map(([c, id, keys]) => [c, id, keys && ['fills', i, ...keys]])));
defineUses('pipelines', (block) => Object.entries(block.stages ?? {}).flatMap(([stage, s]) => (s?.method && stages.has(stage) ? scriptOf(stages.get(stage).methods, s.method) : [])));

// each script a project's datablocks name that the project does not have, as what names it and the script
export const missingScripts = (data) => [...new Set(Object.entries(data).flatMap(([collection, blocks]) => Object.entries(blocks ?? {})
  .flatMap(([id, block]) => needsOf(collection, block).filter(([kind, name]) => kind === 'scripts' && !data.scripts?.[name]).map(([, name]) => `${collection}["${id}"] plays script ${name}, which the project does not have`))))];
