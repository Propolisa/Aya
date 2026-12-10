<script setup>
// Blender's Preferences editor: its sections down the left, the active one's panels beside them.
import { run } from '@/aya.js';
import PanelRegion from '@/ui/panels/PanelRegion.vue';
import { vTip } from '@/ui/panels/tooltip.js';
import { SECTIONS, section } from './preferences.js';

const show = (id) => run('screen.userpref_show', { section: id }).catch(() => {});
</script>

<template>
  <div class="bl-ui flex h-full min-h-0 bg-region text-xs">
    <nav class="flex w-32 shrink-0 flex-col gap-px bg-region-side p-(--panel-gap)" aria-label="Preferences sections">
      <button v-for="s in SECTIONS" :key="s.id" v-tip="{ label: s.label, description: s.describe }" type="button" :aria-current="s.id === section ? 'page' : undefined"
        :class="['flex h-(--row) items-center rounded-field px-2 text-left', s.id === section ? 'bg-select text-text-hi' : 'text-foreground hover:bg-field-hover']" @click="show(s.id)">
        {{ s.label }}
      </button>
    </nav>
    <PanelRegion editor="preferences" region="main" :category="section" class="min-h-0 min-w-0 max-w-3xl flex-1" />
  </div>
</template>
