// The Atlas: Blender's UV editor applied to the latent space of actions, in a 3D view navigated as Blender's. Clips are
// points on the map, selected as in the Library with the toolbar's tools; actions are regions; the sidebar charts
// the active action's coverage of its measured axes.
import { ChartScatter } from '@lucide/vue';
import { defineEditor, defineMenu, definePanel } from '@/ui/registry.js';
import AtlasView from './AtlasView.vue';
import AtlasHeader from './AtlasHeader.vue';
import CoveragePanel from './CoveragePanel.vue';
import ToolsPanel from './ToolsPanel.vue';
import { display } from './atlas.js';
import './view.js';
import './tools.js';

defineEditor({ id: 'atlas', name: 'Atlas', icon: ChartScatter, main: AtlasView, header: AtlasHeader, toolbar: { size: 130 }, sidebar: { size: 320 }, single: true,
  keymaps: ['Atlas', 'Atlas View'], menus: ['ATLAS_MT_view', 'ATLAS_MT_select', 'ATLAS_MT_action'] });
definePanel({ id: 'ATLAS_PT_tools', editor: 'atlas', region: 'toolbar', label: 'Tools', component: ToolsPanel });
definePanel({ id: 'ATLAS_PT_coverage', editor: 'atlas', region: 'sidebar', category: 'Action', label: 'Coverage', component: CoveragePanel });

const shows = (input, label, checked) => ({ command: 'atlas.display', input, label, checked });
defineMenu({ id: 'ATLAS_MT_view', label: 'View', items: () => [
  'atlas.view_all', 'atlas.view_selected', '-',
  { command: 'atlas.view_axis', input: { type: 'top' }, label: 'Top' }, { command: 'atlas.view_axis', input: { type: 'front' }, label: 'Front' },
  { command: 'atlas.view_axis', input: { type: 'right' }, label: 'Right' }, 'atlas.view_persportho', '-',
  shows({ colour: 'source' }, 'Colour by Source', display.colour === 'source'), shows({ colour: 'style' }, 'Colour by Style', display.colour === 'style'), '-',
  shows({ points: 'atoms' }, 'Atoms', display.points === 'atoms'), shows({ points: 'clips' }, 'One Point per Clip', display.points === 'clips'), '-',
  shows({ atoms: 'all' }, 'Cycles and Moves', display.atoms === 'all'), shows({ atoms: 'cycles' }, 'Gait Cycles', display.atoms === 'cycles'), shows({ atoms: 'moves' }, 'Moves', display.atoms === 'moves'), '-',
  shows({ actions: !display.actions }, 'Actions', display.actions),
] });
const ALL = [{ command: 'atlas.select_all', input: { action: 'select' }, label: 'All' }, { command: 'atlas.select_all', input: { action: 'deselect' }, label: 'None' },
  { command: 'atlas.select_all', input: { action: 'invert' }, label: 'Invert' }];
defineMenu({ id: 'ATLAS_MT_select', label: 'Select', items: () => [...ALL, '-', 'ui.select_box', 'ui.select_circle'] });
defineMenu({ id: 'ATLAS_MT_action', label: 'Action', items: () => [{ command: 'atlas.label', label: 'Label as Action...' }] });
defineMenu({ id: 'ATLAS_MT_context_menu', label: 'Atlas', items: (ctx) => [
  ...(ctx.selection.length === 1 ? [{ command: 'motions.open', input: { clip: ctx.selection[0] }, label: 'Open' }, '-'] : []),
  { command: 'atlas.label', label: 'Label as Action...' }, { menu: 'MOTIONS_MT_rate' }, '-', ...ALL,
] });
