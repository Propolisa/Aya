<script setup>
// A recorded move looping as stored: its library clip, retargeted as the Motions player shows it, over the move's span.
// It plays only while on screen.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { play } from '@/motions/player.js';
import { load, moveOf } from '@/motions/clips.js';
import { clipOf } from './action-picker.js';

const props = defineProps({ move: { type: Object, required: true } });
const canvas = ref(null), clip = computed(() => clipOf(props.move));
let playing = null, seen = null, visible = false;
const stop = () => { playing?.stop(); playing = null; };
const start = () => { stop(); if (visible && clip.value) playing = play(canvas.value, clip.value, false, { motion: load(clip.value).then((m) => moveOf(m, props.move.span)) }); };
onMounted(() => {
  seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !playing) start(); else if (!visible) stop(); });
  seen.observe(canvas.value);
});
watch(() => [clip.value, props.move], start);
onBeforeUnmount(() => { seen.disconnect(); stop(); });
</script>

<template>
  <div class="relative overflow-hidden rounded-field bg-field-inset" :title="`${move.clip}, ${move.span?.[0].toFixed(1)} to ${move.span?.[1].toFixed(1)} s`">
    <canvas ref="canvas" class="block size-full touch-pan-y"></canvas>
    <span v-if="!clip" class="absolute inset-0 grid place-items-center text-center text-[10px] leading-tight text-label">no clip</span>
  </div>
</template>
