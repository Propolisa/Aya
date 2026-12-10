// The screen's commands, by Blender's operator names: what the area corners, edges, headers, menus, keys and the
// assistant use to arrange the areas. They change the view only, so undo leaves them alone.
import { z } from 'zod';
import { ref } from '@/core/refs.js';
import { defineCommand } from '@/core/commands.js';
import { defineMenu, editors, ui, workspaces } from '@/ui/registry.js';
import { siblings } from './layout.js';
import {
  areaId, backToPrevious, close, collapse, cycleWorkspace, join, layout, maximize, regionState, regionsOf, resetWorkspace, screen, setEditor,
  setWorkspace, split, swap, toggleRegion,
} from './screen.js';

const Area = z.string().optional().meta({ description: 'An area id (screen.areas lists them); the area under the pointer when left out' });
const Region = z.enum(['toolbar', 'sidebar', 'footer']).meta({ description: 'toolbar (T, left), sidebar (N, right) or footer' });
const hasLayout = () => !!layout.value;

defineCommand({
  name: 'screen.areas', label: 'Areas', describe: 'List the areas of the shown workspace (their ids, editors and regions, and how they split the screen), the editors and the workspaces', effect: 'read',
  input: z.object({}), poll: hasLayout,
  run: () => {
    const { tree, areas, maximized } = layout.value;
    return { workspace: ui.workspace, pointer: ui.area, maximized, tree,
      areas: Object.entries(areas).map(([id, a]) => ({ id, editor: a.editor, regions: Object.fromEntries(Object.keys(regionsOf(a.editor)).map((r) => [r, regionState(a, r).shown])) })),
      editors: [...editors.values()].map(({ id, name }) => ({ id, name })), workspaces: [...workspaces.values()].map(({ id, name }) => ({ id, name })) };
  },
});

defineCommand({
  name: 'screen.screen_full_area', label: 'Toggle Maximize Area', describe: 'Maximize an area to fill the screen, or bring the others back',
  doc: 'use_hide_panels also hides its header and regions (Toggle Fullscreen Area).', effect: 'view',
  input: z.object({ area: Area, use_hide_panels: z.boolean().default(false) }), poll: hasLayout,
  run: (_, { area, use_hide_panels }) => maximize(areaId(area), use_hide_panels),
});

defineCommand({
  name: 'screen.back_to_previous', label: 'Back to Previous', describe: 'Show the whole layout again after a maximized area, closing one shown only for a while (Preferences)',
  effect: 'view', input: z.object({}), poll: () => !!layout.value?.maximized, run: () => backToPrevious(),
});

defineCommand({
  name: 'screen.area_split', label: 'Split Area', describe: 'Split an area in two, both showing its editor; returns the new area', effect: 'view',
  doc: 'vertical puts the two side by side, horizontal stacks them. factor is where the edge goes from the left or top. The area keeps the left or top part. interactive lets the person place the edge with the pointer instead.',
  input: z.object({ area: Area, direction: z.enum(['vertical', 'horizontal']).default('vertical'), factor: z.number().min(0.05).max(0.95).default(0.5), interactive: z.boolean().default(false) }),
  poll: hasLayout,
  run: (_, { area, direction, factor, interactive }) => {
    if (!interactive) return split(areaId(area), direction, factor);
    screen.gesture = { kind: 'place', direction };
  },
});

defineCommand({
  name: 'screen.area_join', label: 'Join Areas', describe: 'Join two areas that share a whole edge: the area grows over the target, which closes', effect: 'view',
  input: z.object({ area: Area, target: z.string().meta({ description: 'The area that closes' }) }), poll: hasLayout,
  run: (_, { area, target }) => join(areaId(area), areaId(target)),
});

defineCommand({
  name: 'screen.area_swap', label: 'Swap Areas', describe: 'Swap two areas: each takes the other\'s place with its editor and regions', effect: 'view',
  input: z.object({ area: Area, target: z.string() }), poll: hasLayout,
  run: (_, { area, target }) => swap(areaId(area), areaId(target)),
});

defineCommand({
  name: 'screen.area_collapse_toggle', label: 'Fold Area', describe: 'Fold an area to its header, or open it to the height it had; tapping empty space in its header does the same', effect: 'view',
  input: z.object({ area: Area }), poll: hasLayout, run: (_, { area }) => collapse(areaId(area)),
});

defineCommand({
  name: 'screen.area_close', label: 'Close Area', describe: 'Close an area; its neighbour takes its space', effect: 'view',
  input: z.object({ area: Area }), poll: hasLayout, run: (_, { area }) => close(areaId(area)),
});

defineCommand({
  name: 'screen.region_toggle', label: 'Toggle Region', describe: 'Show or hide a region of an area: the toolbar (T), the sidebar (N) or the footer', effect: 'view',
  input: z.object({ region: Region, area: Area }), poll: hasLayout,
  run: (_, { region, area }) => toggleRegion(areaId(area), region),
});

defineCommand({
  name: 'screen.space_type_set_or_cycle', label: 'Set Editor Type', describe: 'Show another editor in an area', effect: 'view',
  input: z.object({ space_type: ref('editors', 'The editor to show'), area: Area }), poll: hasLayout,
  run: (_, { space_type, area }) => setEditor(areaId(area), space_type),
});

defineCommand({
  name: 'screen.workspace_set', label: 'Set Workspace', describe: 'Show a workspace: a layout of areas for one kind of work', effect: 'view',
  input: z.object({ workspace: ref('workspaces', 'The workspace') }),
  run: (_, { workspace }) => setWorkspace(workspace),
});

defineCommand({
  name: 'screen.workspace_cycle', label: 'Cycle Workspace', describe: 'Show the next or the previous workspace', effect: 'view',
  input: z.object({ direction: z.enum(['next', 'prev']).default('next') }),
  run: (_, { direction }) => cycleWorkspace(direction === 'next' ? 1 : -1),
});

defineCommand({
  name: 'screen.workspace_reset', label: 'Reset Workspace Layout', describe: 'Bring the shown workspace back to its first layout', effect: 'view',
  input: z.object({}), poll: hasLayout, run: () => resetWorkspace(),
});

const SPLITS = [['vertical', 'Vertical Split'], ['horizontal', 'Horizontal Split']];
const splits = (input = {}) => SPLITS.map(([direction, label]) => ({ command: 'screen.area_split', label, input: { direction, ...input } }));
const toggles = (area) => Object.keys(regionsOf(area.editor)).map((region) => ({
  command: 'screen.region_toggle', label: `Show ${region[0].toUpperCase()}${region.slice(1)}`, input: { region }, checked: regionState(area, region).shown,
}));
const areaItems = () => [...splits({ interactive: true }), '-',
  { command: 'screen.screen_full_area', label: 'Toggle Maximize Area' }, { command: 'screen.screen_full_area', label: 'Toggle Fullscreen Area', input: { use_hide_panels: true } },
  '-', 'screen.area_close'];

// View > Area in Blender's editors.
defineMenu({ id: 'SCREEN_MT_area', label: 'Area', items: areaItems });

// An area header's context menu: its regions, then the area's own items.
defineMenu({ id: 'SCREEN_MT_header', label: 'Header', items: () => {
  const area = layout.value?.areas[ui.area];
  return area ? [...toggles(area), '-', ...areaItems()] : areaItems();
} });

const JOINS = { row: ['Join Right', 'Join Left'], column: ['Join Down', 'Join Up'] };
// An area edge's context menu (Blender's Area Options): `screen.edge` holds the areas on its two sides, left or top first.
defineMenu({ id: 'SCREEN_MT_area_options', label: 'Area Options', items: () => {
  const { areas: [a, b], dir } = screen.edge ?? { areas: [] };
  if (!a || !b) return splits({ interactive: true });
  const joinable = siblings(layout.value.tree, a, b);
  return [...splits({ interactive: true }), '-',
    ...(joinable ? [{ command: 'screen.area_join', label: JOINS[dir][0], input: { area: a, target: b } }, { command: 'screen.area_join', label: JOINS[dir][1], input: { area: b, target: a } }, '-'] : []),
    { command: 'screen.area_swap', label: 'Swap Areas', input: { area: a, target: b } }];
} });
