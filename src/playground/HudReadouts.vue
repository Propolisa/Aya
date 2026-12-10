<script setup>
// What the playing Character's nodes show on screen (NodeContext hud): each label and its value, as a game's HUD
// counters show a score or the arrows left, top right over the view (on a touch screen, below its View button).
import { computed } from 'vue';
import { hud, playing } from './character.js';

const shown = computed(() => (playing.character ? [...hud] : []));
</script>

<template>
  <div v-if="shown.length" class="bl-ui pointer-events-none absolute right-8 top-16 z-[3] flex pointer-coarse:top-32 flex-col items-end gap-1">
    <div v-for="[label, value] in shown" :key="label" class="flex items-baseline gap-2 rounded-full bg-hud-back/70 px-3 py-1 font-sans text-hud-text" :data-hud="label">
      <span class="text-xs opacity-75">{{ label }}</span><span class="text-lg font-semibold tabular-nums">{{ value }}</span>
    </div>
  </div>
</template>
