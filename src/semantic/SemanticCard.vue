<script setup>
// A search result: the clip's best matching span, still until hovered, then looping; its score and where it is.
import { onMounted, ref } from 'vue';
import { play } from '@/motions/player.js';
import { draw } from '@/motions/stick.js';
import { load, moveOf } from '@/motions/clips.js';

const props = defineProps({ result: { type: Object, required: true } });
const emit = defineEmits(['open']);
const canvas = ref(null), span = [props.result.from, props.result.to];
const motion = () => load(props.result.item).then((m) => moveOf(m, span));
let playing = null;
// (a card gone before its clip loads draws nothing)
const still = () => motion().then((m) => canvas.value && draw(canvas.value, m, Math.floor(m.n / 2)), () => {});
onMounted(still);
const hover = () => { playing ??= play(canvas.value, props.result.item, false, { motion: motion(), stick: true }); };
const leave = () => { playing?.stop(); playing = null; still(); };
</script>

<template>
  <div class="relative flex cursor-pointer flex-col overflow-hidden rounded-[10px] border bg-card" role="option" :data-key="result.key"
    @pointerenter="hover" @pointerleave="leave" @dblclick="emit('open')">
    <canvas ref="canvas" class="block aspect-square w-full touch-pan-y"></canvas>
    <span class="absolute top-1.5 right-1.5 rounded-full bg-primary px-1.5 text-[11px] tabular-nums text-primary-foreground">{{ result.score.toFixed(2) }}</span>
    <div class="px-2 pt-1.5 pb-2">
      <div class="text-[13px] font-semibold break-words">{{ result.item.name }}</div>
      <div class="text-[11.5px] text-muted-foreground tabular-nums">{{ result.item.set }}, {{ result.from.toFixed(1) }} to {{ result.to.toFixed(1) }} s</div>
    </div>
  </div>
</template>
