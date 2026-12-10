<script setup>
// A check's reading over a clip as a tiny line: over its limit (1, the dotted line) it reaches the top half.
import { computed } from 'vue';

const props = defineProps({ values: { type: Array, default: () => [] } });
const W = 40, H = 12, TOP = 2;
const points = computed(() => props.values.map((v, i) => `${(i / Math.max(1, props.values.length - 1) * W).toFixed(1)},${(H - Math.min(v, TOP) / TOP * H).toFixed(1)}`).join(' '));
</script>

<template>
  <svg :width="W" :height="H" :viewBox="`0 0 ${W} ${H}`" class="shrink-0 overflow-visible" aria-hidden="true">
    <line x1="0" :y1="H / 2" :x2="W" :y2="H / 2" class="stroke-muted-foreground/40" stroke-dasharray="1 2" />
    <polyline :points="points" fill="none" stroke="currentColor" stroke-width="1" stroke-linejoin="round" />
  </svg>
</template>
