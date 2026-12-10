<script setup>
// The status bar's sync state, shown once the project has a sync target or a store that needs attention: synced,
// syncing, conflicts, or a folder to allow (a dev server that does not answer is no news). A click opens Preferences >
// Storage.
import { computed } from 'vue';
import { Check, LoaderCircle, TriangleAlert } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { storage } from './storage.js';

const shown = computed(() => {
  const stores = storage.stores.filter((s) => s.state !== 'offline'), of = (state) => stores.filter((s) => s.state === state);
  if (stores.length < 2 && stores.every((s) => s.state === 'synced')) return null;
  const conflicts = stores.reduce((n, s) => n + s.conflicts.length, 0), waiting = of('permission'), broken = of('error');
  if (conflicts) return { icon: TriangleAlert, text: `${conflicts} ${conflicts === 1 ? 'Conflict' : 'Conflicts'}`, tone: 'text-weak' };
  if (waiting.length) return { icon: TriangleAlert, text: `Allow ${waiting[0].label}`, tone: 'text-weak' };
  if (broken.length) return { icon: TriangleAlert, text: `${broken[0].label}: ${broken[0].error}`, tone: 'text-fail' };
  if (of('syncing').length) return { icon: LoaderCircle, text: 'Syncing', spin: true };
  return { icon: Check, text: 'Synced' };
});
</script>

<template>
  <button v-if="shown" v-tip="{ command: 'storage.status', label: 'Storage', description: storage.stores.map((s) => `${s.label}: ${s.state}`).join(', ') }" type="button"
    data-command="storage.status" class="bl-ui flex min-w-0 shrink-0 items-center gap-1 hover:text-foreground" :class="shown.tone"
    @click="run('screen.userpref_show', { section: 'storage' }).catch(() => {})">
    <component :is="shown.icon" class="size-3 shrink-0" :class="shown.spin && 'animate-spin'" /><span class="max-w-64 truncate">{{ shown.text }}</span>
  </button>
</template>
