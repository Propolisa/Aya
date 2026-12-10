<script setup>
// The 3D Viewport: Play's scene, or in an area that shows a Clip, an instance of the stage of its own.
import { defineAsyncComponent } from 'vue';
import { showsIn } from '@/playground/shows.js';

defineProps({ area: { type: String, default: '' } });
const PlaygroundView = defineAsyncComponent(() => import('./PlaygroundView.vue'));
const ClipViewport = defineAsyncComponent(() => import('@/clips/ClipViewport.vue'));
</script>

<template>
  <ClipViewport v-if="showsIn(area) === 'clip'" :area="area" />
  <PlaygroundView v-else :area="area" />
</template>
