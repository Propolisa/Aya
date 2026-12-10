// Blender's Properties editor: a tab per kind of datablock, and the active datablock's panels. An Action shows its clips
// and axes.
import { h } from 'vue';
import { z } from 'zod';
import { Wrench } from '@lucide/vue';
import { defineRefs, ref } from '@/core/refs.js';
import { types } from '@/core/doc.js';
import { defineCommand } from '@/core/commands.js';
import { defineEditor, definePanel } from '@/ui/registry.js';
import { layoutOf } from '@/ui/panels/panel-state.js';
import PropertiesEditor from './PropertiesEditor.vue';
import Prop from './Prop.vue';
import { activePath } from './active.js';

defineRefs('collections', () => [...types.values()].map((t) => ({ id: t.collection, name: t.name, describe: t.describe })));

defineCommand({ name: 'properties.context', label: 'Properties Tab', describe: 'Show a kind of datablock in the Properties editor, by its collection', effect: 'view',
  input: z.object({ context: ref('collections', 'The kind of datablock') }),
  run: (_, { context }) => { layoutOf('properties', 'main').tab = context; } });

// a panel that draws one field of the active datablock of a collection, without a label (the panel names it)
const fieldPanel = (collection, field) => ({ render: () => h(Prop, { path: `${activePath(collection)}.${field}`, text: '' }) });
const actionPanel = (id, label, field) => definePanel({ id, label, editor: 'properties', region: 'main', category: 'actions',
  poll: () => !!activePath('actions'), component: fieldPanel('actions', field) });
actionPanel('ACTION_PT_clips', 'Clips', 'clips');
actionPanel('ACTION_PT_axes', 'Axes', 'axes');

defineEditor({ id: 'properties', name: 'Properties', icon: Wrench, group: 'Data', main: PropertiesEditor });
