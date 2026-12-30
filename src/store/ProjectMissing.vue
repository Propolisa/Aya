<script setup>
// A project named in the URL that is not where Aya keeps projects: said plainly, nothing made in its place.
import { run } from '@/aya.js';
import { storage } from './storage.js';
</script>

<template>
  <div v-if="storage.missing" class="pointer-events-none fixed inset-0 z-50 grid place-items-center" data-project-missing>
    <div class="pointer-events-auto flex max-w-sm flex-col gap-2 rounded-panel bg-panel p-3 shadow-lg">
      <p class="m-0">{{ storage.missing }}</p>
      <div class="flex justify-end gap-1">
        <button type="button" class="ui-button" autofocus @click="run('wm.open_mainfile', { project: 'project' })">Open Default Project</button>
      </div>
    </div>
  </div>
</template>
