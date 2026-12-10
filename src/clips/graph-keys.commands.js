// The Graph Editor's commands on a Clip's keys, with Blender's keys (graph-keys.js does the work; ClipGraph.vue draws)
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { run } from '@/aya.js';
import { defineKeymap, defineMenu } from '@/ui/registry.js';
import { defineSelection } from '@/ui/input/select.commands.js';
import { graph } from '@/timeline/graph.js';
import { TOOL_SETTING_KEYS } from './tool-settings.commands.js';
import { RELATIONS, copyKeys, deleteKeys, graphEdit, insertAt, insertKeys, isSelected, pasteKeys, pickKey, selectAll, selectKeys, selectRelated, setHandles, setInterpolation, shownChannels, transformKeys, channels, keyId } from './graph-keys.js';
import { INTERPOLATIONS } from './fcurve.js';
import { clipEditor } from './editor.js';
import { kindShown } from './curves.js';

// (the canvas drawing the keys: where things are on it, set by ClipGraph.vue)
export const canvasOf = { place: null, hits: null, keyAt: null, frame: null };
const shows = () => graph.mode === 'clip' && !!canvasOf.place;
const keys = () => shows() && graphEdit.selected.length > 0;
defineSelection('graph-keys', {
  selected: () => graphEdit.selected,
  select: (ids) => selectKeys(ids),
  hits: (test) => canvasOf.hits?.(test) ?? [],
  keyAt: (x, y) => canvasOf.keyAt?.(x, y)?.id,
});

defineCommand({
  name: 'graph.key_select', label: 'Select Keys', effect: 'view',
  describe: "Select the key or handle under the pointer, as Blender's Graph Editor: extend adds it (or lets the active one go), column takes every key at its frame, curve every key of its curve; on nothing, none",
  input: z.object({ extend: z.boolean().default(false), column: z.boolean().default(false), curve: z.boolean().default(false) }), poll: shows,
  run: () => graphEdit.selected,
  invoke: (_, { extend = false, column = false, curve = false }, event) => {
    const hit = canvasOf.keyAt(event.x, event.y);
    if (!hit) { if (!extend) selectKeys([]); return true; }
    if (column && hit.key) return selectKeys([...(extend ? graphEdit.selected : []), ...shownChannels.value.flatMap((c) => c.keys.filter((k) => k.f === hit.key.f).map((k) => keyId(c.id, k.f)))]), true;
    if ((curve || !hit.key) && hit.c) return selectKeys([...(extend ? graphEdit.selected : []), ...hit.c.keys.map((k) => keyId(hit.c.id, k.f))]), true;
    pickKey(hit.id, extend);
    return true;
  },
});
defineCommand({
  name: 'graph.key_tweak', label: 'Tweak Keys', effect: 'view',
  describe: 'Drag a key or handle: it is selected (the selection kept when it is in it) and moved with the pointer; on nothing, a box selects',
  input: z.object({}), poll: shows, run: () => {},
  invoke: (_, __, event) => {
    const hit = canvasOf.keyAt(event.x, event.y);
    if (!hit?.id || !hit.key) return run('ui.select_box', { mode: 'set' }, event).then(() => true).catch(() => false);
    if (!isSelected(hit.id)) pickKey(hit.id);
    return transformKeys('grab', canvasOf.place, { held: true });
  },
});
const ACTIONS = ['select', 'deselect', 'invert', 'toggle'];
defineCommand({ name: 'graph.key_select_all', label: 'Select All Keys', effect: 'view', describe: 'Select every key shown, none, the others, or toggle', input: z.object({ action: z.enum(ACTIONS).default('toggle') }), poll: shows, run: (_, { action }) => { selectAll(action); return graphEdit.selected.length; } });
const RELATION_LABELS = { more: 'More', less: 'Less', linked: 'Linked', columns: 'Columns on Selected Keys', left: 'Before Current Frame', right: 'After Current Frame' };
defineCommand({
  name: 'graph.key_select_related', label: 'Select Related Keys', effect: 'view',
  describe: 'Select keys by their relation to those selected: More and Less (a neighbour further or nearer), Linked (whole curves), Columns (their frames on every curve), before or after the current frame',
  input: z.object({ relation: z.enum(Object.keys(RELATIONS)), extend: z.boolean().default(false) }), poll: shows,
  run: (_, { relation, extend }) => { selectRelated(relation, extend); return graphEdit.selected.length; },
});
defineCommand({ name: 'graph.key_transform', label: 'Transform Keys', effect: 'view', describe: "Move (G) or scale (S) the selected keys and handles, as Blender's transform: X keeps the time, Y the value, Ctrl snaps to frames", input: z.object({ mode: z.enum(['grab', 'scale']) }), poll: keys, run: (_, { mode }) => transformKeys(mode, canvasOf.place) });
defineCommand({ name: 'graph.key_duplicate', label: 'Duplicate Keys', effect: 'view', describe: 'Copy the selected keys and move the copies', input: z.object({}), poll: keys, run: () => transformKeys('grab', canvasOf.place, { duplicate: true }) });
defineCommand({ name: 'graph.key_delete', label: 'Delete Keyframes', effect: 'edit', describe: 'Delete the selected keys', input: z.object({}), poll: keys, run: () => deleteKeys() });
defineCommand({ name: 'graph.key_insert', label: 'Insert Keyframes', effect: 'edit', describe: 'Key each channel shown (those selected in the list when any) at the playhead, the curves kept', input: z.object({}), poll: shows, run: () => insertKeys() });
defineCommand({
  name: 'graph.key_insert_at', label: 'Insert Key Here', effect: 'edit', describe: 'Key the active channel at the time and value under the pointer', input: z.object({}), poll: shows, run: () => {},
  invoke: (_, __, event) => {
    const id = graphEdit.channels.at(-1) ?? shownChannels.value[0]?.id; if (id == null) return false;
    const c = channels.value.find((x) => x.id === id), { t, v } = canvasOf.place.toLocal([event.x, event.y]);
    return insertAt(id, Math.max(0, t), canvasOf.place.valueOf(c, v));
  },
});
defineCommand({ name: 'graph.key_copy', label: 'Copy Keys', effect: 'view', describe: 'Copy the selected keys', input: z.object({}), poll: keys, run: () => copyKeys() });
defineCommand({ name: 'graph.key_paste', label: 'Paste Keys', effect: 'edit', describe: 'Paste the keys copied at the playhead, on the channels they came from', input: z.object({}), poll: shows, run: () => pasteKeys() });
defineCommand({ name: 'graph.key_interpolation', label: 'Interpolation Mode', effect: 'edit', describe: 'How the curve goes from each selected key to the next: constant, linear or bezier (a keys body)', input: z.object({ interp: z.enum(INTERPOLATIONS) }), poll: keys, run: (_, { interp }) => setInterpolation(interp) });
const HANDLES = { free: 'Free', aligned: 'Aligned', vector: 'Vector', auto_clamped: 'Auto Clamped' };
defineCommand({ name: 'graph.key_handles', label: 'Set Keyframe Handle Type', effect: 'edit', describe: "The selected keys' handles: Free, Aligned, Vector, or Auto Clamped as Blender's", input: z.object({ type: z.enum(Object.keys(HANDLES)) }), poll: keys, run: (_, { type }) => setHandles(type) });
defineCommand({
  name: 'graph.view_frame', label: 'Frame', effect: 'view', describe: 'Fit the view to every curve shown (Home) or the selected keys (Numpad .)',
  input: z.object({ selected: z.boolean().default(false) }), poll: shows, run: (_, { selected }) => canvasOf.frame(selected),
});
defineCommand({
  name: 'graph.channels_hide', label: 'Hide Curves', effect: 'view', describe: 'Hide the selected channels (H) or the others (Shift H), or show every one again (Alt H)',
  input: z.object({ action: z.enum(['selected', 'unselected', 'reveal']) }), poll: shows,
  run: (_, { action }) => {
    const ids = shownChannels.value.map((c) => c.id), chosen = graphEdit.channels.length ? graphEdit.channels : [...new Set(graphEdit.selected.map((k) => k.split('@')[0]))];
    graphEdit.hidden = action === 'reveal' ? [] : [...graphEdit.hidden, ...ids.filter((id) => chosen.map(String).includes(String(id)) === (action === 'selected'))];
  },
});
defineCommand({ name: 'graph.toggle', label: 'Graph Option', effect: 'view', describe: 'Normalize the curves to -1..1, show only the selected bones\' channels, or the sidebar', input: z.object({ option: z.enum(['normalize', 'onlySelected', 'sidebar']) }), run: (_, { option }) => { graphEdit[option] = !graphEdit[option]; } });

// (Blender's Graph Editor menus, in its order)
const related = (...relations) => relations.map((relation) => ({ command: 'graph.key_select_related', input: { relation }, label: RELATION_LABELS[relation] }));
defineMenu({ id: 'GRAPH_MT_select', label: 'Select', items: () => [
  ...ACTIONS.slice(0, 3).map((action) => ({ command: 'graph.key_select_all', input: { action }, label: { select: 'All', deselect: 'None', invert: 'Invert' }[action] })), '-',
  'ui.select_box', 'ui.select_circle', 'ui.select_lasso', '-',
  ...related('columns', 'left', 'right'), '-', ...related('more', 'less'), '-', ...related('linked'),
] });
defineMenu({ id: 'GRAPH_MT_key_transform', label: 'Transform', items: () => [{ command: 'graph.key_transform', input: { mode: 'grab' }, label: 'Move' }, { command: 'graph.key_transform', input: { mode: 'scale' }, label: 'Scale' }] });
const keyItems = () => [
  'graph.key_copy', 'graph.key_paste', 'graph.key_duplicate', 'graph.key_delete', '-',
  { menu: 'GRAPH_MT_key_interpolation' }, { menu: 'GRAPH_MT_key_handles' },
];
defineMenu({ id: 'GRAPH_MT_key', label: 'Key', items: () => [{ menu: 'GRAPH_MT_key_transform' }, '-', 'graph.key_insert', '-', ...keyItems(), '-',
  { menu: 'GRAPH_MT_key_blending' }, { menu: 'GRAPH_MT_key_smoothing' },
  { command: 'clip.convert', input: { path: clipEditor.path || undefined, to: 'keys', kinds: [kindShown.value] }, label: 'Decimate' }] });
defineMenu({ id: 'GRAPH_MT_context_menu_keys', label: 'Keys', items: keyItems });
defineMenu({ id: 'GRAPH_MT_key_interpolation', label: 'Interpolation Mode', items: () => INTERPOLATIONS.map((interp) => ({ command: 'graph.key_interpolation', input: { interp }, label: interp[0].toUpperCase() + interp.slice(1) })) });
defineMenu({ id: 'GRAPH_MT_key_handles', label: 'Handle Type', items: () => Object.entries(HANDLES).map(([type, label]) => ({ command: 'graph.key_handles', input: { type }, label })) });

defineKeymap('Graph Keys', [
  ['LEFTMOUSE click', 'graph.key_select'], ['shift LEFTMOUSE click', 'graph.key_select', { extend: true }],
  ['alt LEFTMOUSE click', 'graph.key_select', { column: true }], ['ctrl alt LEFTMOUSE click', 'graph.key_select', { curve: true }],
  ['LEFTMOUSE drag', 'graph.key_tweak'], ['shift LEFTMOUSE drag', 'ui.select_box', { mode: 'add' }], ['ctrl LEFTMOUSE drag', 'ui.select_box', { mode: 'subtract' }],
  ['B', 'ui.select_box'], ['C', 'ui.select_circle'], ['ctrl RIGHTMOUSE drag', 'ui.select_lasso'], ['shift ctrl RIGHTMOUSE drag', 'ui.select_lasso', { mode: 'subtract' }],
  ['A', 'graph.key_select_all', { action: 'select' }], ['alt A', 'graph.key_select_all', { action: 'deselect' }], ['ctrl I', 'graph.key_select_all', { action: 'invert' }],
  ['ctrl NUMPAD_PLUS', 'graph.key_select_related', { relation: 'more' }], ['ctrl NUMPAD_MINUS', 'graph.key_select_related', { relation: 'less' }],
  ['L', 'graph.key_select_related', { relation: 'linked' }], ['K', 'graph.key_select_related', { relation: 'columns' }],
  ['LEFT_BRACKET', 'graph.key_select_related', { relation: 'left' }], ['RIGHT_BRACKET', 'graph.key_select_related', { relation: 'right' }],
  ['G', 'graph.key_transform', { mode: 'grab' }], ['S', 'graph.key_transform', { mode: 'scale' }], ['shift D', 'graph.key_duplicate'],
  ['X', 'graph.key_delete'], ['DEL', 'graph.key_delete'], ['I', 'graph.key_insert'], ['ctrl RIGHTMOUSE click', 'graph.key_insert_at'],
  ['ctrl C', 'graph.key_copy'], ['ctrl V', 'graph.key_paste'],
  ['T', 'wm.call_menu', { name: 'GRAPH_MT_key_interpolation' }], ['V', 'wm.call_menu', { name: 'GRAPH_MT_key_handles' }],
  ['HOME', 'graph.view_frame'], ['NUMPAD_PERIOD', 'graph.view_frame', { selected: true }],
  ['H', 'graph.channels_hide', { action: 'selected' }], ['shift H', 'graph.channels_hide', { action: 'unselected' }], ['alt H', 'graph.channels_hide', { action: 'reveal' }],
  ['N', 'graph.toggle', { option: 'sidebar' }],
  ...TOOL_SETTING_KEYS,
]);
