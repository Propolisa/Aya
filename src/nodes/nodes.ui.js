// The Node Editor, as Blender's: a Character's motion process as a graph, its header menus (View, Select, Add, Node), its
// keys (Shift A adds, Shift D duplicates, Alt D duplicates linked, Ctrl C and Ctrl V copy and paste, X deletes, M mutes,
// G moves, H collapses, Ctrl H hides unlinked sockets, Ctrl J frames, Tab enters a group or a behaviour, Ctrl click or a drag from a socket links, Home frames all, Numpad . the selected) and the
// Sidebar's Node tab.
import { h } from 'vue';
import { Shapes, Workflow } from '@lucide/vue';
import { defineEditor, defineKeymap, defineMenu, definePanel, defineTypeUI, ui } from '@/ui/registry.js';
import { selectAll } from '@/ui/keymaps/default.js';
import { defineSelection } from '@/ui/input/index.js';
import { contextTarget } from '@/ui/input/events.js';
import { layout as screenLayout, regionState, showEditor } from '@/ui/screen/screen.js';
import { activeId } from '@/ui/props/active.js';
import { run, state } from '@/aya.js';
import { readoutFor } from '@/timeline/live.js';
import { addable, buildGraph } from './graph.js';
import { CATEGORIES } from '../motion/stages.js';
import { learns } from '../motion/model.js';
import { editorAt, shown, toGraph } from './editor.js';
import { crossingsOf, linkGeometry } from './layout.js';
import { selection, overlays, legendShown } from './state.js';
import NodeEditor from './NodeEditor.vue';
import NodeHeader from './NodeHeader.vue';
import NodeSidebar from './NodeSidebar.vue';

defineEditor({ id: 'nodes', name: 'Node Editor', icon: Workflow, group: 'Animation', main: NodeEditor, header: NodeHeader, sidebar: { size: 280 },
  keymaps: ['Node Editor', 'View2D'], menus: ['NODE_MT_view', 'NODE_MT_select', 'NODE_MT_add', 'NODE_MT_node'] });
// a project's own Behaviour opens in the Node Editor, entered as its node is (node.group_edit)
defineTypeUI('behaviours', { icon: Shapes, detail: (b) => `${b.rules.length} rules`, open: (id) => { showEditor('nodes'); run('node.group_edit', { group: `behaviour:${id}` }).catch(() => {}); } });

defineSelection('nodes', { selected: () => (selection.character === (selection.inside ?? activeId('characters')) ? [...selection.selected] : []), select: (nodes) => run('node.select', { nodes }) });

// (a drag starts a link on a socket, else moves the node under it, else draws a box)
defineKeymap('Node Editor', [
  ['LEFTMOUSE drag', 'node.link_drag'],
  ['LEFTMOUSE drag', 'node.translate'],
  ['LEFTMOUSE drag', 'ui.select_box'],
  ['shift LEFTMOUSE drag', 'ui.select_box', { mode: 'add' }],
  ['LEFTMOUSE click', 'ui.select_pick'],
  ['shift LEFTMOUSE click', 'ui.select_pick', { mode: 'toggle' }],
  ['ctrl LEFTMOUSE click', 'node.link_make'],
  ['B', 'ui.select_box'],
  ['C', 'ui.select_circle'],
  ...selectAll('node.select_all'),
  ['G', 'node.translate'],
  ['shift D', 'node.duplicate_move'],
  ['alt D', 'node.duplicate_move_linked'],
  ['ctrl C', 'node.clipboard_copy'],
  ['ctrl V', 'node.clipboard_paste'],
  ['X', 'node.delete'],
  ['DEL', 'node.delete'],
  ['M', 'node.mute_toggle'],
  ['I', 'node.isolate_toggle'], ['shift I', 'node.isolate_toggle', { extend: true }],
  ['ctrl shift LEFTMOUSE click', 'node.viewer_set'],
  ['H', 'node.hide_toggle'],
  ['ctrl H', 'node.hide_socket_toggle'],
  ['F', 'node.link_make'],
  ['ctrl J', 'node.join'],
  ['ctrl G', 'node.group_make'],
  ['alt G', 'node.group_ungroup'],
  ['TAB', 'node.group_edit'],
  ['shift A', 'wm.call_menu', { name: 'NODE_MT_add' }],
  ['alt V', 'node.live_values_toggle'],
  ['RIGHTMOUSE', 'wm.call_menu', { name: 'NODE_MT_context_menu' }],
]);

const sidebarShown = () => { const area = screenLayout.value?.areas[ui.area]; return !!area && regionState(area, 'sidebar').shown; };
defineMenu({ id: 'NODE_MT_view', label: 'View', items: () => [
  { command: 'screen.region_toggle', input: { region: 'sidebar' }, label: 'Sidebar', checked: sidebarShown() }, '-',
  { command: 'view2d.view_all', label: 'Frame All' }, { command: 'view2d.view_selected', label: 'Frame Selected' }, '-',
  { command: 'node.wire_types_toggle', label: 'Wire Types', checked: legendShown() }, { command: 'node.live_values_toggle', label: 'Live Values', checked: overlays.liveValues }, '-',
  'node.arrange', '-',
  { menu: 'SCREEN_MT_area' },
] });

defineMenu({ id: 'NODE_MT_select', label: 'Select', items: () => [
  { command: 'node.select_all', input: { action: 'select' }, label: 'All' }, { command: 'node.select_all', input: { action: 'deselect' }, label: 'None' },
  { command: 'node.select_all', input: { action: 'invert' }, label: 'Invert' }, '-',
  { command: 'ui.select_box', label: 'Box Select' }, { command: 'ui.select_circle', label: 'Circle Select' },
] });

// where the pointer was in the editor the Add menu opened over, for a node placed there
const here = () => { const ed = editorAt(contextTarget()); return ed?.pointer ? toGraph(ed, ...ed.pointer).map(Math.round) : undefined; };
const shownGraph = () => { const id = activeId('characters'); return id && buildGraph(id, state.value); };
// (the kinds by category, as Blender's Add menu: a submenu each, the coefficient kinds before the pose ones, by name)
// (a coefficient kind acts on learned motion: greyed out, saying why, where the Character's pipeline learns none)
const learnsHere = () => { const c = state.value.characters?.[activeId('characters')]; return !c || learns(state.value.pipelines?.[c.pipeline]); };
const learnedOnly = (item) => (typeof item !== 'object' || learnsHere() ? item : { ...item, disabled: true, describe: `${item.describe}. Needs learned motion: this Character's pipeline learns none` });
const kindItems = (category) => addable().layers.filter((k) => k.category === category).sort((a, b) => (a.part === b.part ? a.label.localeCompare(b.label) : a.part === 'coefficients' ? -1 : 1))
  .map((k) => { const item = { command: 'node.add_node', input: { kind: k.kind }, label: k.label, describe: k.describe }; return k.part === 'coefficients' ? learnedOnly(item) : item; });
for (const [id, c] of Object.entries(CATEGORIES)) defineMenu({ id: `NODE_MT_add_${id}`, label: c.label, describe: c.describe, items: () => kindItems(id) });
// (inside a State Machine: its states and aliases)
const STATE_ITEMS = () => [{ command: 'node.state_add', input: { what: 'state', at: here() }, label: 'State' }, { command: 'node.state_add', input: { what: 'alias', at: here() }, label: 'State Alias' }];
defineMenu({ id: 'NODE_MT_add', label: 'Add', items: () => selection.inside?.startsWith('machine:') ? STATE_ITEMS() : [...Object.keys(CATEGORIES).filter((id) => kindItems(id).length).map((id) => ({ menu: `NODE_MT_add_${id}` })), '-',
  { menu: 'NODE_MT_add_behaviour' }, { menu: 'NODE_MT_add_rule' }, { menu: 'NODE_MT_add_stage' }, '-', { menu: 'NODE_MT_add_layout' }] });
defineMenu({ id: 'NODE_MT_add_behaviour', label: 'Behaviour', items: () => {
  const graph = shownGraph();
  return addable(state.value).behaviours.filter((b) => !graph?.nodes.has(`behaviour:${b.behaviour}`)).map((b) => ({ command: 'node.add_behaviour', input: { behaviour: b.behaviour, at: here() }, label: b.label, describe: b.describe })).map(learnedOnly);
} });
defineMenu({ id: 'NODE_MT_add_rule', label: 'Rule', items: () => {
  const graph = shownGraph(), shownRules = new Set([...(graph?.nodes.values() ?? [])].flatMap((n) => n.rules ?? []).map((r) => r.id));
  const others = Object.values(state.value.rules ?? {}).filter((r) => !shownRules.has(r.id)).map((r) => ({ command: 'node.add_rule', input: { rule: r.id }, label: r.name, describe: `The project's rule ${r.id}` }));
  return [...addable().situations.map((s) => ({ command: 'node.add_rule', input: { situation: s.situation }, label: `New ${s.label}`, describe: s.describe })), ...(others.length ? ['-', ...others] : [])].map(learnedOnly);
} });
// each stage's methods: picking one is the stage's node running that method
defineMenu({ id: 'NODE_MT_add_stage', label: 'Stage Method', items: () => {
  const pipeline = state.value.pipelines?.[shownGraph()?.pipeline];
  return pipeline ? addable().stages.map((s) => ({ menu: `NODE_MT_stage_${s.stage}`, label: s.label })) : [{ command: 'character.new', label: 'No pipeline: pick one in the Model node' }];
} });
for (const s of addable().stages) {
  defineMenu({ id: `NODE_MT_stage_${s.stage}`, label: s.label, items: () => {
    const graph = shownGraph(), chosen = state.value.pipelines?.[graph?.pipeline]?.stages?.[s.stage]?.method ?? s.methods[0]?.name;
    return s.methods.map((m) => ({ command: 'pipeline.set_method', input: { pipeline: graph?.pipeline, stage: s.stage, method: m.name }, label: m.name, describe: m.describe, checked: m.name === chosen }));
  } });
}
defineMenu({ id: 'NODE_MT_add_layout', label: 'Layout', items: () => [{ command: 'node.join', label: 'Frame' }] });

defineMenu({ id: 'NODE_MT_node', label: 'Node', items: () => [
  'node.translate', '-', 'node.duplicate_move', 'node.duplicate_move_linked', 'node.clipboard_copy', 'node.clipboard_paste', '-', 'node.link_make', '-', 'node.delete', 'node.mute_toggle', 'node.isolate_toggle', 'node.viewer_set', 'node.overlay_toggle', 'node.pose_watch', 'node.reset_state', '-', 'node.hide_toggle', 'node.hide_socket_toggle', '-', 'node.group_make', 'node.group_ungroup', 'node.group_edit', 'node.fold_toggle', '-', 'node.join', 'node.arrange',
] });
defineMenu({ id: 'NODE_MT_context_menu', label: 'Node', items: () => ['node.duplicate_move', 'node.clipboard_copy', 'node.clipboard_paste', '-', 'node.delete', 'node.mute_toggle', 'node.isolate_toggle', 'node.overlay_toggle', 'node.pose_watch', 'node.hide_toggle', '-', 'node.group_make', 'node.group_ungroup', 'node.fold_toggle', 'node.join', '-', 'node.arrange', { menu: 'NODE_MT_add' }] });

const sidebar = (id, label, part) => definePanel({ id, label, editor: 'nodes', region: 'sidebar', category: 'Node', component: { render: () => h(NodeSidebar, { part }) } });
sidebar('NODE_PT_active_node', 'Node', 'node');
sidebar('NODE_PT_node_properties', 'Properties', 'properties');
sidebar('NODE_PT_move_selection', 'Move Selection', 'pick');
sidebar('NODE_PT_pose_watch', 'Pose Watch', 'watch');

// (a script drives a value as the assistant does: aya.drive('characters["hero"].layers[0].weight', 'clamp(speed / 4)'))
globalThis.aya = { ...globalThis.aya, drive: (path, expr, smooth) => run('driver.add', { path, expr, ...(smooth !== undefined && { smooth }) }) };
// (for scripts: the first Node Editor's graph as laid out: its nodes, the most that show whole at once at 100%, and the
// links that cross, by their ends)
globalThis.aya = { ...globalThis.aya, nodes: { graph: () => shown.values().next().value?.graph(), readout: () => readoutFor(activeId('characters')), metrics: () => {
  const ed = shown.values().next().value; if (!ed) return null;
  const graph = ed.graph(), boxes = ed.boxes(), { width, height } = ed.el.getBoundingClientRect(), all = [...boxes.values()];
  const within = (x, y) => all.filter((b) => b.x >= x && b.y >= y && b.x + b.w <= x + width && b.y + b.h <= y + height).length;
  const whole = Math.max(...all.flatMap((a) => all.map((b) => within(a.x, b.y))));
  const crossing = crossingsOf(graph.links.map((l) => ({ l, points: linkGeometry(graph, boxes, l).points }))).map((pair) => pair.map((l) => `${l.from.node}>${l.to.node}`).join(' x '));
  const span = (lo, hi) => Math.max(...all.map(hi)) - Math.min(...all.map(lo)), aspect = span((b) => b.x, (b) => b.x + b.w) / span((b) => b.y, (b) => b.y + b.h);
  return { nodes: graph.nodes.size, links: graph.links.length, whole, aspect: +aspect.toFixed(2), crossings: crossing.length, crossing, zoom: +ed.view.zoom.toFixed(3) };
} } };
