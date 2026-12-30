<script setup>
// The 3D Viewport: Play's scene, or in an area that shows a Clip, the capture or the Cloth Lab, an instance of a stage of its own.
import { defineAsyncComponent } from 'vue';
import { showsIn } from '@/playground/shows.js';

defineProps({ area: { type: String, default: '' } });
const PlaygroundView = defineAsyncComponent(() => import('./PlaygroundView.vue'));
const ClipViewport = defineAsyncComponent(() => import('@/clips/ClipViewport.vue'));
const LabViewport = defineAsyncComponent(() => import('@/geometry/LabViewport.vue'));
</script>

<template>
  <ClipViewport v-if="showsIn(area) === 'clip' || showsIn(area) === 'mocap'" :key="showsIn(area)" :area="area" />
  <LabViewport v-else-if="showsIn(area) === 'lab'" :area="area" />
  <PlaygroundView v-else :area="area" />
</template>
