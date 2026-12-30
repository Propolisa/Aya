<script setup>
import { onMounted, shallowRef, useTemplateRef } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import PanelRows from '@/playground/PanelRows.vue';
import PlayArea from '@/playground/PlayArea.vue';
import ClipInfluence from '@/clips/ClipInfluence.vue';
import ViewText from '@/playground/ViewText.vue';
import ProbeView from '@/geometry/cloth/ProbeView.vue';
import { HELD, PANELS } from '@/playground/panels.js';
import { shown } from '@/playground/overlays.js';
import { sheetOf } from '@/playground/sprite-sheet.js';
import { startCompare } from '@/playground/compare.js';
import { startCapabilities } from '@/playground/capabilities.js';
import { startPlayView } from '@/playground/play-view.js';
import { startTimeline } from '@/timeline/live.js';
import { load as loadLibrary } from '@/motions/library.js';
import { startView } from '../viewport/view.js';
import { startStage } from '../viewport/stage.js';
import { startCamera } from '@/playground/camera.js';
import { useSeeThrough } from '@/engines/babylon/index.js';
import { playing, characterOnLoad } from '@/playground/character.js';
import { startTime, timeStats } from '@/playground/time.js';
import { slots } from '@/playground/slots.js';
import { run, state } from '@/aya.js';
import { sceneLevel } from '../scenes/level.js';
import { viewport } from '../viewport/stage.js';

defineProps({ area: { type: String, default: '' } });
// ?world=level&gym=<id>: the view plays on that gym's level; ?runtime=character:<id> chooses what plays (characterOnLoad)
const gym = state.value.gyms?.[new URLSearchParams(location.search).get('gym')];
const resized = () => dispatchEvent(new Event('resize'));
// The stage resizes its engine on a window resize; the area resizes without one.
let frame = 0;
useResizeObserver(useTemplateRef('root'), () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(resized); });
// (a Character to play is named from the first frame)
const character = characterOnLoad();
if (character) Object.assign(playing, { character, status: 'loading its model' });
// (Play's 3D Viewport instance, once its stage runs)
const view = shallowRef(null);
onMounted(async () => {
  const B = await import('babylonjs'); window.BABYLON = B.default ?? B; await import('babylonjs-loaders'); useSeeThrough();
  if (gym) viewport.level ??= sceneLevel(gym.level);
  startTime();
  await startStage();
  await startView(); startCamera(); view.value = startPlayView(); startCapabilities(view.value); startCompare(); loadLibrary(); startTimeline();
  if (character) run('character.play', { character }).catch(() => {});
});
</script>

<template>
  <div ref="root" class="playground bl-ui flex size-full flex-col bg-background text-ui">
    <div class="relative min-h-0 flex-1">
      <PlayArea :area :sheet="sheetOf(view)" />
      <!-- Blender's text info over the view: the Clip editor's Clip playing on it (a toggle), the Character that plays and any error; then the statistics: what is loaded and plays, frame rate and Time. -->
      <ViewText :sheet="sheetOf(view)">
        <ClipInfluence />
        <span v-show="shown('text')" id="runtime" class="truncate">{{ playing.character ? `${state.characters?.[playing.character]?.name ?? playing.character} ` : 'No Character' }}</span>
        <span v-if="playing.error" class="truncate text-fail">{{ playing.error }}</span>
        <span v-else-if="shown('stats') && playing.status" class="truncate">{{ `${playing.status}${playing.move ? `, playing ${playing.move}` : ''}` }}</span>
        <template v-if="shown('text') && playing.cast.length > 1">
          <span v-for="c in playing.cast" :key="c.player" class="truncate" data-player-hud>Player {{ c.player }}: {{ c.name }}{{ c.paused ? ', paused' : c.move ? `, playing ${c.move}` : '' }}</span>
        </template>
        <span v-show="shown('stats')" id="perf" class="truncate"></span>
        <span v-if="shown('stats') && playing.character && timeStats.text" id="time" class="truncate">{{ timeStats.text }}</span>
        <ProbeView legend />
      </ViewText>
    </div>
    <!-- Each panel's rows sit in its sidebar panel while one shows, else here hidden: the stage binds these elements. -->
    <div id="play-panels" hidden><PanelRows :rows="HELD" /></div>
    <Teleport v-for="p in PANELS" :key="p.title" :to="slots.get(p.title) ?? '#play-panels'" defer><PanelRows :rows="p.rows" /></Teleport>
  </div>
</template>

<style>
.playground canvas.fill { display: block; width: 100%; height: 100%; background: var(--card); }
/* sliders as Blender's: a field filled to the value (the thumb's shadow fills to its left), the value text inside */
.playground input[type=range] { appearance: none; min-width: 0; height: var(--row); margin: 0; overflow: hidden; border-radius: var(--field-radius); background: var(--field); box-shadow: var(--field-shadow); cursor: ew-resize; touch-action: pan-y; }
.playground input[type=range]:hover { background: var(--field-hover); }
.playground input[type=range]::-webkit-slider-thumb { appearance: none; width: 1px; height: var(--row); background: var(--selection); box-shadow: -100vw 0 0 100vw var(--selection); }
.playground input[type=range]::-moz-range-progress { height: 100%; background: var(--selection); }
.playground input[type=range]::-moz-range-thumb { width: 0; border: 0; }
.playground .field-check:checked::after { content: ''; position: absolute; inset: 0; background: var(--selection-foreground); mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E") center / 80% no-repeat; }
.playground .action { flex: 1; height: var(--row); border: 0; border-radius: var(--widget-radius); background: var(--widget); color: var(--foreground); font: inherit; font-weight: 500; cursor: pointer; }
.playground .action:hover:not(:disabled) { background: var(--widget-hover); }
.playground .action:disabled { opacity: 0.45; cursor: default; }
.playground .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(56px, 1fr)); gap: 4px; max-height: 260px; overflow-y: auto; }
.playground .gallery button { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 3px; border: 1px solid var(--border); border-radius: 8px; background: var(--background); color: var(--foreground); font: inherit; font-size: 10px; cursor: pointer; }
.playground .gallery button span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.playground .gallery button.on { border-color: var(--ring); background: var(--selected); }
.playground .gallery img { width: 100%; aspect-ratio: 1; border-radius: 6px; }
</style>
