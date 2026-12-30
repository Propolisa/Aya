<script setup>
// Weight Paint on a vertex weight map: what is painted, the brush, and Done.
import { run } from '@/aya.js';
import WeightBrush from '@/viewport/WeightBrush.vue';
import { mapPaint } from './map-paint.ui.js';
</script>

<template>
  <div class="flex flex-col gap-1 p-1 text-xs" data-map-paint-panel>
    <p class="m-0 truncate text-label">{{ mapPaint.mesh }}</p>
    <WeightBrush />
    <button type="button" class="flex h-row items-center justify-center rounded-widget bg-widget px-2 hover:bg-widget-hover"
      @click="run('geometry.weight_paint', { path: mapPaint.path, on: false }).catch(() => {})">Done</button>
  </div>
</template>
