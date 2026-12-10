<script setup>
// The Outliner's header, as Blender's: the display mode, then the search field that filters the rows by name.
import { ref } from 'vue';
import { ChevronDown, Search, X } from '@lucide/vue';
import { run } from '@/aya.js';
import { openMenu } from '@/ui/menu.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { MODES, outliner } from './outliner.js';

const button = ref(null);
const chooseMode = () => openMenu(Object.entries(MODES).map(([mode, label]) => ({ command: 'outliner.display_mode', input: { mode }, label, checked: outliner.mode === mode })),
  button.value, { title: 'Display Mode' });
</script>

<template>
  <div class="bl-ui flex h-full min-w-0 grow items-center gap-1 text-xs">
    <button ref="button" v-tip="{ command: 'outliner.display_mode', label: 'Display Mode' }" type="button"
      class="flex h-(--row) shrink-0 items-center gap-1 rounded-field bg-field px-2 text-field-foreground hover:bg-field-hover" @click="chooseMode">
      {{ MODES[outliner.mode] }}<ChevronDown class="size-3 opacity-70" />
    </button>
    <label class="flex h-(--row) w-40 min-w-16 shrink items-center gap-1 rounded-field bg-field-inset px-1.5">
      <Search class="size-3 shrink-0 text-label" />
      <input v-model="outliner.filter" data-filter type="search" aria-label="Filter rows by name" placeholder="Search" class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-label [&::-webkit-search-cancel-button]:appearance-none"
        @keydown.esc="outliner.filter ? (outliner.filter = '') : $event.target.blur()">
      <button v-if="outliner.filter" type="button" aria-label="Clear search" class="text-label hover:text-foreground" @click="outliner.filter = ''"><X class="size-3" /></button>
    </label>
  </div>
</template>
