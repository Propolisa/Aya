<script setup>
// A Sprite Sheet's light HTML layer: the time under each cell and a frame round the centre cell, shown as the sheet settles.
import { overlays } from './overlays.js';

const props = defineProps({ sheet: { type: Object, required: true } });
const shown = () => Math.max(0, (props.sheet.e - 0.8) / 0.2);
</script>

<template>
  <div v-if="sheet.labels.length" class="bl-ui pointer-events-none absolute inset-0 overflow-hidden" :style="{ opacity: shown() }" data-sheet-labels>
    <div class="absolute top-1/2 left-1/2 -translate-1/2 rounded-widget border border-sheet-current/25" :style="{ width: `${overlays.onionSheetCell}px`, height: `${overlays.onionSheetCell}px` }"></div>
    <span v-for="(l, i) in sheet.labels" :key="i" class="absolute -translate-x-1/2 -translate-y-full text-ui-sm tabular-nums" :class="l.current ? 'font-semibold text-sheet-current' : 'text-sheet-label'"
      :style="{ left: `${l.x}px`, top: `${l.y}px` }">{{ l.time }}</span>
  </div>
</template>
