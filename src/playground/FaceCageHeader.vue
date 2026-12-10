<script setup>
// The Face Cage editor's header: Fit to Face, Mirror, Symmetrize, proportional editing and its falloff, the model's
// wireframe, the result beside it, the cage's reach, what is selected, and Done.
import { computed } from 'vue';
import EyesToggle from '@/geometry/EyesToggle.vue';
import { Check, ChevronDown, Columns2, Grid3x3, ScanFace, SquareSplitHorizontal, Target } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { openMenu } from '@/ui/menu.js';
import { FALLOFF_CURVES } from './ghost-shade.js';
import { faceCage } from './face-cage.js';
import { playing } from './character.js';

const attempt = (name, input) => run(name, input).catch(() => {});
const BUTTON = 'ui-button shrink-0';
const face = computed(() => state.value.characters?.[playing.character]?.face ?? {});
const ON = 'primary';
const title = (name) => name[0].toUpperCase() + name.slice(1);
const pickFalloff = (e) => openMenu(Object.keys(FALLOFF_CURVES).map((f) => ({ label: title(f), checked: faceCage.falloff === f, run: () => attempt('face.falloff', { falloff: f }) })), e.currentTarget, { title: 'Proportional Falloff' });
const setReach = (e) => attempt('data.set', { path: `characters["${playing.character}"].face.reach`, value: +e.target.value });
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5 text-ui">
    <button v-tip="{ command: 'face.fit' }" type="button" :class="BUTTON" @click="attempt('face.fit')"><ScanFace class="size-3.5" />Fit to Face</button>
    <button v-tip="{ command: 'face.mirror' }" type="button" :class="[BUTTON, faceCage.mirror && ON]" :aria-pressed="faceCage.mirror" @click="attempt('face.mirror')"><SquareSplitHorizontal class="size-3.5" />Mirror</button>
    <button v-tip="{ command: 'face.symmetrize' }" type="button" :class="BUTTON" @click="attempt('face.symmetrize')">Symmetrize</button>
    <div class="ml-1 flex">
      <button v-tip="{ command: 'face.proportional' }" type="button" :class="[BUTTON, 'rounded-r-none', faceCage.proportional && ON]" :aria-pressed="faceCage.proportional" data-proportional @click="attempt('face.proportional')"><Target class="size-3.5" /></button>
      <button v-tip="{ command: 'face.falloff' }" type="button" :class="[BUTTON, 'rounded-l-none border-l border-outline']" data-falloff @click="pickFalloff">{{ title(faceCage.falloff) }}<ChevronDown class="size-3" /></button>
    </div>
    <button v-tip="{ command: 'face.wireframe' }" type="button" :class="[BUTTON, faceCage.wire && ON]" :aria-pressed="faceCage.wire" data-wireframe @click="attempt('face.wireframe')"><Grid3x3 class="size-3.5" />Wireframe</button>
    <EyesToggle :button-class="BUTTON" :on-class="ON" />
    <button v-tip="{ command: 'face.result' }" type="button" :class="[BUTTON, faceCage.result && ON]" :aria-pressed="faceCage.result" data-result @click="attempt('face.result')"><Columns2 class="size-3.5" />Result</button>
    <label v-tip="{ label: 'Reach', description: 'How far from the cage the skin it carries reaches, in eye widths' }" class="ml-1 flex items-center gap-1.5 text-label">
      Reach
      <input type="range" min="0.1" max="1" step="0.05" :value="face.reach ?? 0.3" class="w-28" @change="setReach" />
      <span class="w-8 tabular-nums">{{ (face.reach ?? 0.3).toFixed(2) }}</span>
    </label>
    <span class="ml-1 text-muted-foreground tabular-nums">{{ faceCage.selected.length }} selected</span>
    <button v-tip="{ command: 'face.done' }" type="button" :class="[BUTTON, 'ml-1']" @click="attempt('face.done')"><Check class="size-3.5" />Done</button>
  </div>
</template>
