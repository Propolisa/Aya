<script setup>
// A vertex weight map (cloth/map.js): the mesh it is painted on, how much of it is painted, and Paint, which enters
// Weight Paint on it in the 3D Viewport.
import { computed } from 'vue';
import { PaintBucket } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { paintedCount } from './cloth/map.js';
import { paintingMap } from './map-paint.ui.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: null, path: String, label: String });
const painted = computed(() => (props.modelValue?.mesh ? `${props.modelValue.mesh}: ${paintedCount(props.modelValue)} of ${props.modelValue.vertices} vertices` : 'Not painted'));
const on = computed(() => paintingMap(props.path));
</script>

<template>
  <div class="flex min-w-0 items-center gap-1 text-xs" data-weight-map>
    <span class="min-w-0 flex-1 truncate text-label">{{ painted }}</span>
    <button v-tip="{ command: 'geometry.weight_paint' }" type="button" :aria-pressed="on" data-weight-map-paint
      :class="['flex h-row shrink-0 items-center gap-1 rounded-widget px-2', on ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']"
      @click="run('geometry.weight_paint', { path }).catch(() => {})"><PaintBucket class="size-3.5" />Paint</button>
  </div>
</template>
