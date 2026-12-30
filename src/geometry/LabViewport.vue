<script setup>
// A 3D Viewport that shows the Cloth Lab: a stage of its own on flat empty ground, the active Lab Scene played on it
// (lab-view.js), its readouts over the view as a HUD, each in its pass or fail colour.
import { onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue';
import { useBabylon } from '@/engines/babylon/index.js';
import { makeStage, statsOf } from '@/viewport/stage.js';
import { listenTouch } from '@/playground/free-view.js';
import { shown } from '@/playground/overlays.js';
import ViewText from '@/playground/ViewText.vue';
import LabReadouts from './LabReadouts.vue';
import { lab, playLabOn, stepsOn } from './lab-view.js';

const props = defineProps({ area: { type: String, required: true } });
const EMPTY = { boxes: [], start: [0, 0, 0] }, NO_SHEET = { e: 0 };
const canvas = useTemplateRef('canvas'), host = useTemplateRef('host'), view = shallowRef(null), stats = ref('');
let stage = null, gone = false;
onMounted(async () => {
  await useBabylon(); if (gone) return;
  const made = await makeStage(canvas.value, { kind: 'level', level: EMPTY });
  if (gone) return made.dispose();
  stage = made;
  stage.camera.detachControl(); listenTouch(host.value, () => stage.camera);
  view.value = playLabOn(stage, { area: props.area, host: host.value });
  stage.step = () => view.value.step();
  stage.drawn = (now) => { const text = statsOf(stage.timing, now); if (text) stats.value = text; };
});
onBeforeUnmount(() => { gone = true; view.value?.dispose(); stage?.dispose(); });
</script>

<template>
  <div ref="host" class="playground relative size-full" data-lab-viewport tabindex="-1">
    <canvas ref="canvas" class="fill block size-full touch-none outline-none" />
    <ViewText :sheet="NO_SHEET">
      <span v-show="shown('text')" class="truncate">{{ lab.label || 'Cloth Lab' }}</span>
      <span v-if="lab.status" class="truncate">{{ lab.status }}</span>
      <span v-else class="truncate">{{ stepsOn() }}</span>
      <span v-show="shown('stats')" class="truncate">{{ stats }}</span>
    </ViewText>
    <LabReadouts hud class="pointer-events-none absolute top-2 right-3 z-[3]" />
  </div>
</template>
