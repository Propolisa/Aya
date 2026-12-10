<script setup>
// The changes to Aya's code since this page loaded, held until Update applies them in place
import { computed, ref } from 'vue';
import { RefreshCw } from '@lucide/vue';

const files = ref([]);
const loaded = performance.timeOrigin;
const fresh = computed(() => files.value.filter((f) => f.at > loaded));
const name = (path) => path.split('/').at(-1);
const tip = computed(() => `Apply the changes to Aya's code: ${fresh.value.map((f) => name(f.file)).join(', ')}`);
const accept = () => import.meta.hot?.send('aya:accept');
import.meta.hot?.on('aya:changes', (c) => { files.value = c.files; });
import.meta.hot?.send('aya:changes');
</script>

<template>
  <button v-if="fresh.length" type="button" class="flex shrink-0 items-center gap-1 rounded-full bg-select px-2 py-px text-text-hi hover:brightness-110" :title="tip" data-hot-chip @click="accept">
    <RefreshCw class="size-3" />{{ fresh.length === 1 ? `${name(fresh[0].file)} changed` : `${fresh.length} files changed` }} · Update
  </button>
</template>
