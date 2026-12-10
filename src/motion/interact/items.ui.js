// Items in the Outliner and the Properties editor: an Item's size and mass, where it is held, and its sockets.
import { h } from 'vue';
import { Package } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import Prop from '@/ui/props/Prop.vue';

defineTypeUI('items', { context: 'collection', icon: Package, detail: (i) => `${i.mass} kg, ${i.sockets.length} sockets` });
const props = (fields) => () => h('div', { class: 'flex flex-col gap-1' }, fields.map((f) => h(Prop, { path: `${activePath('items')}.${f}` })));
const panel = (id, label, render) => definePanel({ id, label, editor: 'properties', region: 'main', category: 'items', poll: () => !!activePath('items'), component: { render } });
panel('ITEM_PT_item', 'Item', props(['size', 'mass', 'hold']));
panel('ITEM_PT_sockets', 'Sockets', props(['sockets']));
