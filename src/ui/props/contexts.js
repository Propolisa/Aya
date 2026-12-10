// The Properties editor's contexts, as Blender's (space_buttons: bl_context): each datablock kind shown there declares
// the context it stands in (defineTypeUI's `context`), which gives its tab's place, group and icon colour. A kind with
// none (a Gym, a Recording) gets a tab only while it is the one chosen, as it has its own editor.
import { typeUIs } from '../registry.js';

// Blender's tab groups, in order: a gap between each
export const CONTEXT_GROUPS = [['tool'], ['render', 'output', 'view_layer', 'scene', 'world', 'collection'],
  ['object', 'modifier', 'particles', 'physics', 'constraint', 'data', 'bone', 'bone_constraint'], ['material', 'texture']];
const ORDER = CONTEXT_GROUPS.flat();
// each context's icon colour role (--icon-<role>), as Blender's theme colours its tab icons
export const ICON_ROLE = { tool: 'scene', render: 'scene', output: 'scene', view_layer: 'scene', scene: 'scene', world: 'shading', collection: 'collection',
  object: 'object', modifier: 'modifier', particles: 'modifier', physics: 'modifier', constraint: 'modifier', data: 'object-data', bone: 'object-data',
  bone_constraint: 'modifier', material: 'shading', texture: 'shading' };

// (whole class names, so Tailwind finds them)
const ICON_CLASS = { scene: 'text-icon-scene', collection: 'text-icon-collection', object: 'text-icon-object', 'object-data': 'text-icon-object-data',
  modifier: 'text-icon-modifier', shading: 'text-icon-shading' };

export const contextOf = (collection) => typeUIs.get(collection)?.context ?? null;
export const iconClass = (collection) => ICON_CLASS[ICON_ROLE[contextOf(collection)]] ?? '';
// the kinds to show as tabs, in Blender's order, each with whether a gap goes before it
export function tabsOf(collections, chosen) {
  const placed = collections.filter((c) => contextOf(c)).sort((a, b) => ORDER.indexOf(contextOf(a)) - ORDER.indexOf(contextOf(b)) || a.localeCompare(b));
  const own = collections.filter((c) => !contextOf(c) && c === chosen);
  const group = (c) => (contextOf(c) ? CONTEXT_GROUPS.findIndex((g) => g.includes(contextOf(c))) : CONTEXT_GROUPS.length);
  return [...placed, ...own].map((c, i, all) => ({ collection: c, gap: i > 0 && group(c) !== group(all[i - 1]) }));
}
