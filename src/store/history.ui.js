// The History editor (docs/revisions.md) and what it shows: the datablock last made active anywhere (ui.active).
import { defineAsyncComponent, shallowRef, watch } from 'vue';
import { History } from '@lucide/vue';
import { types } from '@/core/doc.js';
import { defineEditor, ui } from '@/ui/registry.js';
import './history.commands.js';

// [collection, id] of the datablock whose history shows
export const subject = shallowRef(null);
watch(() => ({ ...ui.active }), (now, was = {}) => {
  const changed = Object.keys(now).find((c) => now[c] !== was[c] && types.get(c)?.history !== false && now[c]);
  if (changed) subject.value = [changed, now[changed]];
}, { immediate: true });

defineEditor({ id: 'history', name: 'History', icon: History, group: 'Data', main: defineAsyncComponent(() => import('./HistoryEditor.vue')) });
