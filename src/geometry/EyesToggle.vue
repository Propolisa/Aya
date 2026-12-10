<script setup>
// Procedural Eyes on or off for the playing Character, where the face is worked on
import { computed } from 'vue';
import { Eye } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { playing } from '@/playground/character.js';

defineProps({ buttonClass: { type: [String, Array], default: '' }, onClass: { type: String, default: '' } });
const on = computed(() => !!state.value.characters?.[playing.character]?.geometry?.some((e) => e.kind === 'eyes' && e.enabled !== false));
const toggle = () => playing.character && run('geometry.eyes', { character: playing.character }).catch(() => {});
</script>

<template>
  <button v-tip="{ command: 'geometry.eyes' }" type="button" :class="[buttonClass, on && onClass]" :aria-pressed="on" :disabled="!playing.character" data-procedural-eyes @click="toggle">
    <Eye class="size-3.5" />Eyes
  </button>
</template>
