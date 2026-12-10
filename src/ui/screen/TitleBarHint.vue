<script setup>
// In the installed app with its own title bar, points at Chrome's chevron that merges the title bar into the top bar.
import { computed, watchEffect } from 'vue';
import { ChevronDown, X } from '@lucide/vue';
import { useLocalStorage, useMediaQuery } from '@vueuse/core';

const standalone = useMediaQuery('(display-mode: standalone)'), merged = useMediaQuery('(display-mode: window-controls-overlay)');
const done = useLocalStorage('aya:title-bar-hint', false);
watchEffect(() => { if (merged.value) done.value = true; });
const shown = computed(() => standalone.value && 'windowControlsOverlay' in navigator && !done.value);
</script>

<template>
  <div v-if="shown" role="note" class="fixed top-2.5 right-[150px] z-50 flex max-w-64 items-start gap-2 rounded-area border border-border bg-menu px-3 py-2 text-ui shadow-lg">
    <span class="absolute -top-1.5 right-7 size-3 rotate-45 border-t border-l border-border bg-menu" aria-hidden="true"></span>
    <span>Click the <ChevronDown class="inline size-3.5 align-[-3px] text-text-hi" /> arrow in the title bar above to merge it into Aya's top bar.</span>
    <button type="button" class="shrink-0 rounded-widget p-0.5 hover:bg-widget" aria-label="Dismiss" title="Dismiss" @click="done = true"><X class="size-3.5" /></button>
  </div>
</template>
