<script setup>
// What a pad player can do from where they are (prompts.js legend), as a game's button legend: a slim line at the
// bottom, out of the way, only while a pad is in hand and no menu is open.
import { computed } from 'vue';
import { layered, legend } from './prompts.js';
import { used } from './devices.js';
import PromptGlyph from '@/components/PromptGlyph.vue';

const shown = computed(() => (used.kind === 'gamepad' && !layered() ? legend.filter((e) => !e.when || e.when()) : []));
</script>

<template>
  <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition-opacity duration-300" leave-active-class="transition-opacity duration-150">
    <div v-if="shown.length" class="pointer-events-none fixed bottom-8 left-1/2 z-40 flex -translate-x-1/2 items-center gap-4 rounded-full bg-hud-back/70 px-4 py-1.5 font-sans text-xs font-semibold text-hud-text shadow-[0_8px_24px_var(--hud-shade)] backdrop-blur-md" data-pad-legend>
      <span v-for="e in shown" :key="e.id" class="flex items-center gap-1.5"><PromptGlyph :pad="e.pad" small />{{ e.label }}</span>
    </div>
  </Transition>
</template>
