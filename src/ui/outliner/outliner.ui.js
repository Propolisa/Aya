// The Outliner editor: every datablock by type, or every value by its data path, with Blender's selection, rename,
// delete and context menu. Box select works on its rows as in any list.
import { z } from 'zod';
import { ListTree } from '@lucide/vue';
import { defineCommand } from '@/core/commands.js';
import { defineEditor, ui } from '@/ui/registry.js';
import { defineSelection } from '@/ui/input/select.commands.js';
import { openMenu } from '@/ui/menu.js';
import { run } from '@/aya.js';
import OutlinerEditor from './OutlinerEditor.vue';
import OutlinerHeader from './OutlinerHeader.vue';
import { blockOf, outliner } from './outliner.js';

// Blender's outliner.operation: a right click on a row not yet selected selects it, then its menu opens
defineCommand({ name: 'outliner.operation', label: 'Context Menu', describe: 'Open the Outliner\'s menu for the row under the pointer', effect: 'view', input: z.object({}),
  run: async () => {
    if (outliner.hovered && !outliner.selected.has(outliner.hovered)) await run('outliner.item_activate', { path: outliner.hovered });
    openMenu('OUTLINER_MT_context_menu');
  } });

defineCommand({ name: 'outliner.start_filter', label: 'Filter', describe: 'Type in the Outliner\'s search field', effect: 'view', input: z.object({}),
  run: () => document.querySelector(`[data-area="${ui.area}"] [data-filter]`)?.focus() });

// (a datablock drags as itself, a Clip also as a clip)
defineSelection('outliner', { selected: () => [...outliner.selected], select: (paths) => run('outliner.select', { paths }),
  drag: (paths) => paths.map(blockOf).filter((k) => k.length === 2).flatMap(([collection, id]) => [{ type: 'datablock', value: { collection, id }, label: id },
    ...(collection === 'clips' ? [{ type: 'clip', value: id, label: id }] : [])]) });
defineEditor({ id: 'outliner', name: 'Outliner', icon: ListTree, group: 'Data', main: OutlinerEditor, header: OutlinerHeader, keymaps: ['Outliner'] });
