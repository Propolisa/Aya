<script setup>
// A 3D Viewport that shows a Clip: a stage of its own (viewport/stage.js makeStage) on flat empty ground, the Clip
// played on a copy of the Character there (clip-view.js), an instance with every capability of the 3D Viewport
// (playground/capabilities.js). It navigates as every 3D view does (playground/navigation-keys.js); Home frames the
// bones the Clip keys again. Showing Mocap, it plays the capture alone (mocap/live-view.js), with what streams and how
// it plays over the view.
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
import { showsIn } from '@/playground/shows.js';
import { setAreaSetting } from '@/ui/screen/screen.js';
import { run } from '@/aya.js';
import { LIVE, liveIn, stream } from '@/mocap/live-view.js';

const props = defineProps({ area: { type: String, required: true } });
// (an empty level: flat ground and nothing on it)
const EMPTY = { boxes: [], start: [0, 0, 0] };
const canvas = useTemplateRef('canvas'), host = useTemplateRef('host'), view = shallowRef(null), stats = ref('');
// what plays (editor.js libraryPlays)
const playing = computed(() => (libraryPlays() ? libraryPreview.key : clipEditor.path && clipNameAt(clipEditor.path)) || 'No Clip');
const mocap = computed(() => showsIn(props.area) === 'mocap');
const setLive = (id) => (id === 'play' ? run('view3d.shows_set', { shows: 'play', area: props.area }) : setAreaSetting(props.area, 'live', id));
let stage = null, gone = false;
onMounted(async () => {
  await useBabylon(); if (gone) return;
  const made = await makeStage(canvas.value, { kind: 'level', level: EMPTY });
  if (gone) return made.dispose();
  stage = made;
  stage.camera.detachControl(); listenTouch(host.value, () => stage.camera);
  view.value = playClipOn(stage, { area: props.area, host: host.value, live: () => (mocap.value ? liveIn(props.area) : null) });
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
    <div v-if="mocap" class="absolute right-2 top-2 flex items-center gap-2 text-xs" data-mocap-live-view>
      <span class="flex h-row items-center gap-1.5 rounded-widget bg-black/60 px-2 text-white" :title="stream.detail" data-mocap-stream><span class="size-2 rounded-full" :class="stream.dot" />{{ stream.label }}<span v-if="stream.on" class="text-white/70">{{ stream.detail }}</span></span>
      <span class="flex overflow-hidden rounded-widget" role="group" aria-label="Plays">
        <button v-for="(m, id) in LIVE" :key="id" type="button" :title="m.tip" :aria-pressed="liveIn(area) === id" class="h-row px-2" :class="liveIn(area) === id ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover'" @click="setLive(id)">{{ m.label }}</button>
      </span>
    </div>
    <ViewText :sheet="sheetOf(view)">
      <span v-show="shown('text')" class="truncate">{{ mocap ? (!stream.on ? stream.detail : `Capture${liveIn(area) === 'clip' ? (clipEditor.path ? ` over ${playing}` : ', no Clip shown') : ''}`) : playing }}</span>
      <span v-if="shown('text') && clipPlayer.status" class="truncate">{{ clipPlayer.status }}</span>
      <span v-show="shown('stats')" class="truncate">{{ stats }}</span>
    </ViewText>
  </div>
</template>
