<script setup>
// A pose or motion Clip in the Library: drawn from the front at its middle, the bones it keys bright over the rest of
// the body, or the fingers it keys, or a face; its length, or Pose; and what of the body it covers.
import { computed } from 'vue';
import { state } from '@/aya.js';
import { keptResolver } from '@/clips/library.js';
import { bodyLines, handLines } from '@/clips/thumbs.js';
import { valuesAt } from '@/motions/assets.js';
import { clipSkeleton } from '@/clips/clip-view.js';

const props = defineProps({ asset: { type: Object, required: true }, selected: Boolean, playing: Boolean });
const emit = defineEmits(['open']);
const SIZE = 120;
const lines = computed(() => {
  const { asset } = props, values = valuesAt(asset.key, keptResolver(state.value), asset.length / 2);
  // (drawn on the skeleton of the Character a Clip viewport plays, once it loads)
  if (asset.parts.body) return bodyLines(clipSkeleton.value, values.body, SIZE);
  return asset.parts.hands ? handLines(values.hands, SIZE) : [];
});
const face = computed(() => !lines.value.length && (props.asset.parts.face || props.asset.parts.shapes));
const length = computed(() => (props.asset.pose ? 'Pose' : `${props.asset.length.toFixed(1)} s`));
</script>

<template>
  <div :class="['relative flex cursor-pointer flex-col overflow-hidden rounded-[10px] border bg-card hover:border-ring', selected && 'bg-selected outline-2 outline-ring', playing && 'border-select']"
    role="option" :aria-selected="selected" :data-asset="asset.key" @click="emit('open')">
    <svg :viewBox="`0 0 ${SIZE} ${SIZE}`" class="block aspect-square w-full text-text-hi">
      <line v-for="(l, i) in lines" :key="i" :x1="l[0]" :y1="l[1]" :x2="l[2]" :y2="l[3]" :stroke="l[4] ? 'var(--select)' : 'currentColor'" :stroke-opacity="l[4] ? 1 : 0.25"
        :stroke-width="l[4] ? 3 : 1.5" stroke-linecap="round" />
      <g v-if="face" fill="none" stroke="var(--select)" stroke-width="3" stroke-linecap="round">
        <circle :cx="SIZE / 2" :cy="SIZE / 2" :r="SIZE * 0.3" /><circle :cx="SIZE * 0.4" :cy="SIZE * 0.44" r="2" /><circle :cx="SIZE * 0.6" :cy="SIZE * 0.44" r="2" />
        <path :d="`M ${SIZE * 0.4} ${SIZE * 0.6} Q ${SIZE / 2} ${SIZE * 0.67} ${SIZE * 0.6} ${SIZE * 0.6}`" />
      </g>
    </svg>
    <span class="absolute top-1.5 right-1.5 rounded-full bg-widget px-1.5 text-[10.5px] tabular-nums text-muted-foreground">{{ length }}</span>
    <div class="px-2 pt-1 pb-2">
      <div class="truncate text-[13px] font-semibold" :title="asset.key"><span data-text>{{ asset.name }}</span></div>
      <div class="mt-0.5 flex flex-wrap gap-1">
        <span v-for="c in asset.covers" :key="c" class="rounded-full bg-widget px-1.5 text-[10.5px] text-muted-foreground">{{ c }}</span>
      </div>
    </div>
  </div>
</template>
