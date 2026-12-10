<script setup>
// The status bar's unsaved state, as Blender marks an unsaved file: a dot while edits wait to be written. A click saves.
import { run, saving } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';

const { state } = saving;
const count = (n) => `${n} ${n === 1 ? 'datablock' : 'datablocks'}`;
</script>

<template>
  <button v-if="state.unsaved" v-tip="{ command: 'wm.save_mainfile', description: `${count(state.unsaved)} with unsaved edits` }" type="button" data-command="wm.save_mainfile"
    class="bl-ui flex shrink-0 items-center gap-1.5 hover:text-foreground" @click="run('wm.save_mainfile').catch(() => {})">
    <span class="size-1.5 shrink-0 rounded-full bg-weak"></span>{{ state.writing ? 'Saving' : 'Unsaved' }}
  </button>
</template>
