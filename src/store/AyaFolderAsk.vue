<script setup>
// The browser asks again for the Aya folder in each new session: one click lets Aya load its files from it.
import { run } from '@/aya.js';
import { ayaFolder } from './aya-folder.js';
</script>

<template>
  <div v-if="ayaFolder.state === 'ask'" class="fixed inset-0 z-50 grid place-items-center bg-black/40" data-aya-folder-ask>
    <div class="flex max-w-sm flex-col gap-2 rounded-panel bg-panel p-3 shadow-lg">
      <p class="m-0">Aya keeps its files in the folder <b>{{ ayaFolder.name }}</b>. The browser asks once in each session.</p>
      <div class="flex justify-end gap-1">
        <button type="button" class="ui-button" @click="run('storage.forget_aya_folder')">Use Browser Storage</button>
        <button type="button" class="ui-button" autofocus @click="run('storage.allow_aya_folder')">Allow</button>
      </div>
    </div>
  </div>
</template>
