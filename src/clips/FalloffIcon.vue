<script setup>
// A falloff drawn small, as Blender's falloff icons: its weight from the middle out to each side
import { computed } from 'vue';
import { FALLOFFS } from './tool-settings.js';

const props = defineProps({ falloff: { type: String, required: true } });
const N = 16, W = 14, H = 10;
const path = computed(() => Array.from({ length: 2 * N + 1 }, (_, k) => {
  const d = Math.abs(k - N) / N, w = props.falloff === 'random' ? FALLOFFS.random.of(d, 0.35 + 0.6 * ((k * 7919) % 13) / 13) : FALLOFFS[props.falloff].of(Math.min(1, d));
  return `${k ? 'L' : 'M'}${((k / (2 * N)) * W).toFixed(2)} ${(H - 1 - w * (H - 2)).toFixed(2)}`;
}).join(' '));
</script>

<template>
  <svg :viewBox="`0 0 ${W} ${H}`" class="h-2.5 w-3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path :d="path" /></svg>
</template>
