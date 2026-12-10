<script setup>
// Preferences > Assistant: aya.config.yaml's settings as Aya reads them, each with the file's own comment as its tooltip.
// Read only: the file is where they change, and Aya reads it on every request.
import { onMounted, ref } from 'vue';
import { humanize } from '@/ui/props/schema.js';
import { vTip } from '@/ui/panels/tooltip.js';
import Split from '@/ui/props/Split.vue';

const config = ref(null), error = ref('');
const load = async () => {
  const res = await fetch('/api/config').catch(() => null);
  if (res?.ok) { config.value = await res.json(); error.value = ''; } else error.value = res ? await res.text() : 'the dev server does not answer';
};
onMounted(load);
const label = (path) => path.split('.').slice(1).map(humanize).join(' ');
</script>

<template>
  <div class="flex flex-col gap-1">
    <p v-if="error" class="m-0 text-fail">Could not read the settings: {{ error }}</p>
    <template v-if="config">
      <Split v-for="s in config.settings" :key="s.path" :label="label(s.path)">
        <span v-tip="{ label: label(s.path), description: s.describe, path: s.path }" class="flex h-(--row) min-w-0 flex-1 items-center truncate rounded-field bg-field-inset px-2 text-field-foreground">{{ s.value }}</span>
      </Split>
      <p class="m-0 mt-1 text-label">From <span class="font-mono text-field-foreground select-all">{{ config.file }}</span>. Edit the file to change them; Aya reads it on every request.</p>
      <button type="button" class="h-(--row) self-start rounded-field bg-field px-3 text-field-foreground shadow-field hover:bg-field-hover" @click="load">Read Again</button>
    </template>
  </div>
</template>
