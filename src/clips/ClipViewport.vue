<script setup>
// A 3D Viewport that shows a Clip: a stage of its own (viewport/stage.js makeStage) on flat empty ground, the Clip
// played on a copy of the Character there (clip-view.js), an instance with every capability of the 3D Viewport
// (playground/capabilities.js). It navigates as every 3D view does (playground/navigation-keys.js); Home frames the
// bones the Clip keys again.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue';
import { useBabylon } from '@/engines/babylon/index.js';
import { makeStage, statsOf } from '@/viewport/stage.js';
import { startCapabilities } from '@/playground/capabilities.js';
import { listenTouch } from '@/playground/free-view.js';
import { shown } from '@/playground/overlays.js';
import { sheetOf } from '@/playground/sprite-sheet.js';
import ViewText from '@/playground/ViewText.vue';
import SheetLabels from '@/playground/SheetLabels.vue';
import PoseComposition from '@/playground/PoseComposition.vue';
import { libraryPreview } from '@/motions/assets.js';
import { clipEditor, clipNameAt, libraryPlays } from './editor.js';
import { clipPlayer, playClipOn } from './clip-view.js';
import { refocus } from './clip-focus.js';

const props = defineProps({ area: { type: String, required: true } });
// (an empty level: flat ground and nothing on it)
const EMPTY = { boxes: [], start: [0, 0, 0] };
const canvas = useTemplateRef('canvas'), host = useTemplateRef('host'), view = shallowRef(null), stats = ref('');
// what plays (editor.js libraryPlays)
const playing = computed(() => (libraryPlays() ? libraryPreview.key : clipEditor.path && clipNameAt(clipEditor.path)) || 'No Clip');
let stage = null, gone = false;
onMounted(async () => {
  await useBabylon(); if (gone) return;
  stage = makeStage(canvas.value, { kind: 'level', level: EMPTY });
  stage.camera.detachControl(); listenTouch(host.value, () => stage.camera);
  view.value = playClipOn(stage, { area: props.area, host: host.value });
  startCapabilities(view.value);
  stage.step = (dt) => view.value.step(dt);
  stage.drawn = (now) => { const text = statsOf(stage.timing, now); if (text) stats.value = text; };
  refocus();
});
onBeforeUnmount(() => { gone = true; view.value?.dispose(); stage?.dispose(); });
</script>

<template>
  <div ref="host" class="playground relative size-full" data-clip-viewport tabindex="-1">
    <canvas ref="canvas" class="fill block size-full touch-none outline-none" />
    <SheetLabels :sheet="sheetOf(view)" />
    <PoseComposition :area />
    <ViewText :sheet="sheetOf(view)">
      <span v-show="shown('text')" class="truncate">{{ playing }}</span>
      <span v-if="shown('text') && clipPlayer.status" class="truncate">{{ clipPlayer.status }}</span>
      <span v-show="shown('stats')" class="truncate">{{ stats }}</span>
    </ViewText>
  </div>
</template>
