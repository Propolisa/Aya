<script setup>
// The Face editor's header: what is used most, the rest in its menus and sidebar (N). Fit to Face, then the tools for
// moving the cage's points: Mirror, Pin, proportional editing and its falloff; and the face as it plays, beside it.
import { ChevronDown, Columns2, Pin, ScanFace, SlidersHorizontal, SquareSplitHorizontal, Target, Check } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { openMenu } from '@/ui/menu.js';
import { FALLOFF_CURVES } from './ghost-shade.js';
import { layout } from '@/ui/screen/screen.js';
import { faceCage } from './face-cage.js';

const attempt = (name, input) => run(name, input).catch(() => {});
const BUTTON = 'ui-button shrink-0', ON = 'primary';
const title = (name) => name[0].toUpperCase() + name.slice(1);
const pickFalloff = (e) => openMenu(Object.keys(FALLOFF_CURVES).map((f) => ({ label: title(f), checked: faceCage.falloff === f, run: () => attempt('face.falloff', { falloff: f }) })), e.currentTarget, { title: 'Proportional Falloff' });
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5 text-ui">
    <button v-tip="{ command: 'face.fit' }" type="button" :class="BUTTON" :disabled="faceCage.fitting" @click="attempt('face.fit')"><ScanFace class="size-3.5" />Fit to Face</button>
    <button v-tip="{ command: 'face.result' }" type="button" :class="[BUTTON, faceCage.result && ON]" :aria-pressed="faceCage.result" data-result @click="attempt('face.result')"><Columns2 class="size-3.5" />As Played</button>
    <button v-tip="{ command: 'screen.region_toggle', input: { region: 'sidebar' }, label: 'Face Settings', description: 'How strongly the face plays, its eyes, mouth and lashes, and its shape' }" type="button" :class="BUTTON" @click="attempt('screen.region_toggle', { region: 'sidebar' })"><SlidersHorizontal class="size-3.5" />Settings</button>
    <span class="mx-1 h-4 w-px bg-border" />
    <button v-tip="{ command: 'face.mirror' }" type="button" :class="[BUTTON, faceCage.mirror && ON]" :aria-pressed="faceCage.mirror" @click="attempt('face.mirror')"><SquareSplitHorizontal class="size-3.5" /></button>
    <button v-tip="{ command: 'face.pinning' }" type="button" :class="[BUTTON, faceCage.pinning && ON]" :aria-pressed="faceCage.pinning" @click="attempt('face.pinning')"><Pin class="size-3.5" /></button>
    <div class="flex">
      <button v-tip="{ command: 'face.proportional' }" type="button" :class="[BUTTON, 'rounded-r-none', faceCage.proportional && ON]" :aria-pressed="faceCage.proportional" data-proportional @click="attempt('face.proportional')"><Target class="size-3.5" /></button>
      <button v-tip="{ command: 'face.falloff' }" type="button" :class="[BUTTON, 'rounded-l-none border-l border-outline']" data-falloff @click="pickFalloff"><ChevronDown class="size-3" /></button>
    </div>
    <button v-if="layout?.maximized" v-tip="{ command: 'face.done' }" type="button" :class="BUTTON" @click="attempt('face.done')"><Check class="size-3.5" />Done</button>
    <span v-if="faceCage.selected.length" class="ml-1 text-muted-foreground tabular-nums">{{ faceCage.selected.length }} selected</span>
  </div>
</template>
