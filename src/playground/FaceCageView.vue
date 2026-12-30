<script setup>
// The Face editor's view: the stage's copy of the followed Character's model in rest pose, the cage over its face.
// Click or drag its points (the Face Cage keymap); it navigates as every 3D view does (navigation-keys.js).
// With As Played on, the face as the cage deforms it beside it, playing what the Character plays, seen as the editor is.
// A move or scale with proportional editing on rings its reach, shaded by its falloff.
import { LoaderCircle } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useBabylon } from '@/engines/babylon/index.js';
import { defineView } from '@/viewport/instances.js';
import { ownerOf } from '@/ui/screen/screen.js';
import { cageStage, showOn, showResultOn } from './face-cage-stage.js';
import { faceCage, frameFace, stepEditor } from './face-cage.js';
import { followed } from './character.js';
import { weight } from './ghost-shade.js';
import CageToggle from './CageToggle.vue';

const host = useTemplateRef('host'), canvas = useTemplateRef('canvas'), resultCanvas = useTemplateRef('resultCanvas'), ready = ref(false);
let observer = null, view = null, gone = false;
// (Babylon loaded first: the editor may open with the page, before any 3D Viewport has loaded it)
onMounted(async () => {
  await useBabylon(); if (gone) return;
  faceCage.shown = true; showOn(canvas.value);
  const { scene } = cageStage();
  view = defineView({ play: false, area: () => ownerOf('face_cage'), scene, canvas: canvas.value, host: host.value, followed, frame: () => frameFace() });
  observer = scene.onBeforeRenderObservable.add(stepEditor);
  ready.value = true;
});
watch([ready, resultCanvas], ([on, el]) => on && showResultOn(el ?? null));
onBeforeUnmount(() => {
  gone = true; faceCage.shown = false; view?.dispose(); if (!observer) return;
  cageStage().scene.onBeforeRenderObservable.remove(observer); showResultOn(null); showOn(null);
});

// the ring's fill: the falloff's weight from its middle out, faint
const shading = computed(() => `radial-gradient(closest-side, ${Array.from({ length: 11 }, (_, k) => `color-mix(in srgb, var(--text-hi) ${(weight(faceCage.falloff, k / 10) * 35).toFixed(1)}%, transparent) ${k * 10}%`).join(', ')})`);
const ring = computed(() => { const c = faceCage.circle; return c && { left: `${c.x - c.r}px`, top: `${c.y - c.r}px`, width: `${2 * c.r}px`, height: `${2 * c.r}px`, background: shading.value, borderColor: 'var(--text-hi)' }; });
</script>

<template>
  <div ref="host" class="flex size-full overflow-hidden" @contextmenu.prevent>
    <div class="relative min-w-0 flex-1" data-select="faceCage" data-face-cage-view>
      <canvas ref="canvas" class="block size-full touch-none outline-none" />
      <div v-if="ring" class="pointer-events-none absolute rounded-full border transition-[left,top,width,height] duration-100 ease-out" :style="ring" data-proportional-ring />
      <CageToggle side="editor" />
      <div v-if="faceCage.fitting" class="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center" data-face-fitting>
        <p class="m-0 flex items-center gap-2 rounded-widget bg-panel px-3 py-1.5 text-ui"><LoaderCircle class="size-3.5 animate-spin" />Fitting the face, once for each model. {{ faceCage.status }}</p>
      </div>
      <p v-else-if="faceCage.status" class="pointer-events-none absolute bottom-2 left-2 m-0 text-ui text-label">{{ faceCage.status }}</p>
    </div>
    <div v-if="faceCage.result" class="relative min-w-0 flex-1 border-l border-outline" data-face-cage-result>
      <canvas ref="resultCanvas" class="block size-full touch-none outline-none" />
      <p class="pointer-events-none absolute top-2 left-2 m-0 text-ui text-label">As Played</p>
      <CageToggle side="result" />
      <p v-if="!faceCage.playing" class="pointer-events-none absolute bottom-2 left-2 m-0 text-ui text-label">{{ faceCage.fitting ? 'Shows once the face is fitted' : 'At rest. Start the camera or play a face Clip to see it move.' }}</p>
    </div>
  </div>
</template>
