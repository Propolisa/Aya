<script setup>
// View > Wire Types: each type a wire carries, with its colour, its socket's shape and its wire's weight, in two columns
// in the bottom right corner (LEGEND, its size, which framing keeps clear).
import { SOCKETS, colourOf } from './types.js';
import NodeSocket from './NodeSocket.vue';
</script>
<script>
export const LEGEND = [236, 112];
</script>

<template>
  <div data-node-legend class="absolute right-2 bottom-2 grid grid-cols-2 gap-x-3 rounded-widget border border-foreground/10 bg-node-back/90 px-2 py-1 text-[11px] text-foreground/85"
    :style="{ width: `${LEGEND[0] - 8}px` }">
    <div v-for="(t, type) in SOCKETS" :key="type" class="flex h-[19px] items-center gap-1.5">
      <span class="relative h-full w-3"><NodeSocket :socket="{ id: type, type }" side="in" node="legend" /></span>
      <svg width="24" height="8"><path d="M2,4 H22" :stroke="colourOf(type)" :stroke-width="t.weight" :stroke-dasharray="t.dash" stroke-linecap="round" /></svg>
      <span>{{ t.label }}</span>
    </div>
  </div>
</template>
