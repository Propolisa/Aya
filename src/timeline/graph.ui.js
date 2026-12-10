// The Graph Editor: the quality checks on, as series over the Timeline's time, under the Timeline in the Play workspace.
import { markerEdit } from '@/clips/marker-band.js';
import { clipEditor } from '@/clips/editor.js';
import { ChartSpline } from '@lucide/vue';
import { defineEditor, defineKeymap, defineMenu, menus } from '@/ui/registry.js';
import GraphEditor from './GraphEditor.vue';
import GraphHeader from './GraphHeader.vue';
import { graph } from './graph.js';
import { TOOL_SETTING_KEYS } from '@/clips/tool-settings.commands.js';
import { graphEdit } from '@/clips/graph-keys.js';
import '@/clips/graph-keys.commands.js';

defineEditor({ id: 'graph', name: 'Graph Editor', icon: ChartSpline, group: 'Animation', main: GraphEditor, header: GraphHeader,
  keymaps: ['Graph Editor', 'Clip Time', 'Frames', 'View2D'], menus: ['GRAPH_MT_view', 'GRAPH_MT_select', 'GRAPH_MT_key', 'CLIP_MT_marker'] });

// (a Clip's curves, as Blender's Graph Editor; the checks, as lanes or overlaid on the Timeline's time)
defineMenu({ id: 'GRAPH_MT_view', label: 'View', items: () => [
  ...(graph.mode === 'clip' ? [
    { command: 'graph.toggle', input: { option: 'sidebar' }, label: 'Sidebar', checked: graphEdit.sidebar }, '-',
    { command: 'graph.toggle', input: { option: 'normalize' }, label: 'Normalize', checked: graphEdit.normalize },
    { command: 'graph.toggle', input: { option: 'onlySelected' }, label: 'Only Show Selected', checked: graphEdit.onlySelected },
    { command: 'marker.lines_toggle', checked: markerEdit.lines }, { command: 'clip.warped_toggle', checked: clipEditor.warped }, '-',
    { command: 'graph.view_frame', label: 'Frame All' }, { command: 'graph.view_frame', input: { selected: true }, label: 'Frame Selected' }] : [
    { command: 'graph.layout_set', input: { layout: 'lanes' }, label: 'Lanes', checked: graph.layout === 'lanes' },
    { command: 'graph.layout_set', input: { layout: 'overlay' }, label: 'Overlay', checked: graph.layout === 'overlay' }, '-',
    { command: 'view2d.view_all', label: 'Frame All' }, { command: 'view2d.view_selected', label: 'Frame Range' }]),
  '-', { menu: 'SCREEN_MT_area' },
] });
// (right-click: a Clip's keys, or the Timeline's range)
defineMenu({ id: 'GRAPH_MT_context_menu', label: 'Graph', items: (ctx) => menus.get(graph.mode === 'clip' ? 'GRAPH_MT_context_menu_keys' : 'TIMELINE_MT_context_menu').items(ctx) });

defineKeymap('Graph Editor', [['RIGHTMOUSE', 'wm.call_menu', { name: 'GRAPH_MT_context_menu' }], ...TOOL_SETTING_KEYS]);
// a click near a peak moves the playhead onto it; a drag scrubs
defineKeymap('Graph Body', [['LEFTMOUSE click', 'graph.peak_select'], ['LEFTMOUSE drag', 'anim.change_frame']]);
