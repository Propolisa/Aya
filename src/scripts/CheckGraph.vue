<script setup>
// A check's value as the character plays: the latest, and its last seconds as a line.
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue';
import { checks, latest } from '@/checks/registry.js';

const props = defineProps({ id: { type: String, required: true } });
const SAMPLES = 180, W = 160, H = 16;
const values = shallowRef([]);
let frame = 0;
const sample = () => { values.value = [...values.value.slice(1 - SAMPLES), latest[props.id] ?? null]; frame = requestAnimationFrame(sample); };
onMounted(sample);
onBeforeUnmount(() => cancelAnimationFrame(frame));

const now = computed(() => values.value.at(-1));
const unit = computed(() => checks.get(props.id)?.unit ?? '');
const line = computed(() => {
  const known = values.value.filter((v) => v !== null), lo = Math.min(...known), span = Math.max(...known) - lo || 1;
  return values.value.map((v, i) => (v === null ? '' : `${(i / (SAMPLES - 1) * W).toFixed(1)},${(H - (v - lo) / span * H).toFixed(1)}`)).filter(Boolean).join(' ');
});
</script>

<template>
  <span class="ml-auto flex shrink-0 items-center gap-2" data-check-graph>
    <svg :width="W" :height="H" :viewBox="`0 0 ${W} ${H}`" class="overflow-visible"><polyline :points="line" fill="none" stroke="var(--series-1)" stroke-width="1.5" /></svg>
    <span class="w-16 text-right tabular-nums text-foreground">{{ now === null || now === undefined ? 'not playing' : `${now.toFixed(2)} ${unit}` }}</span>
  </span>
</template>
