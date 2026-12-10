<script setup>
// The influence of the Clip editor's Clip: Weight Paint on or off, its Blend, the brush, and each bone's weight as a
// slider for exact values (a bone the Clip has no channels for moves nothing, whatever its weight).
import { computed } from 'vue';
import { z } from 'zod';
import { PaintBucket } from '@lucide/vue';
import Row from '@/ui/props/Row.vue';
import LayoutPanel from '@/ui/props/LayoutPanel.vue';
import { liveSetting } from '@/ui/props/live.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { run, state } from '@/aya.js';
import { GAME_SKELETON } from '@/motion/bones.js';
import { clipEditor, shownClip } from './editor.js';
import { programOf, resolver } from './library.js';
import { BLENDS } from './influence.js';
import { Brush, paint, weightNow } from './influence-paint.js';

const BRUSH = Brush.shape, BONE = z.number().min(0).max(1).meta({ description: 'How much the Clip moves this bone: 0 none, 1 all of its motion', step: 0.05 });
const attempt = (name, input) => run(name, input).catch((e) => { clipEditor.status = e.message; });
const live = liveSetting(paint, (key, value) => attempt('clip.influence_brush', { [key]: value }));
const has = computed(() => new Set(programOf(clipEditor.path, resolver(state.value), state.value)?.layout.kinds.get('body')?.parts ?? []));
const blend = computed(() => shownClip.value?.influence?.blend ?? 'auto');
const painted = computed(() => Object.keys(shownClip.value?.influence?.weights ?? {}).length > 0);
const preview = (bone, w) => { clipEditor.painting = { ...clipEditor.painting, [bone]: w }; };
const commit = (bone, w) => { clipEditor.painting = null; attempt('clip.influence_set', { weights: { [bone]: w } }); };
const ROW = 'flex h-row items-center gap-1', SEGMENT = 'flex-1 rounded-widget px-1 hover:bg-widget-hover';
</script>

<template>
  <div v-if="shownClip" class="flex flex-col gap-1 p-1 text-xs" data-influence-panel>
    <button v-tip="{ command: 'clip.influence_paint', label: 'Weight Paint' }" type="button" :aria-pressed="paint.on" data-influence-paint
      :class="['flex h-row items-center justify-center gap-1.5 rounded-widget px-2', paint.on ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']"
      @click="attempt('clip.influence_paint')"><PaintBucket class="size-3.5" />Weight Paint</button>
    <div :class="ROW">
      <span class="w-16 shrink-0 text-label">Blend</span>
      <div v-tip="{ label: 'Blend', description: 'Whether the Clip adds its change from its first frame to what it plays over, or replaces it; Auto adds when it moves only part of the body', command: 'clip.influence_set' }"
        class="flex flex-1 gap-px rounded-widget bg-widget" data-influence-blend>
        <button v-for="(label, v) in BLENDS" :key="v" type="button" :class="[SEGMENT, blend === v && 'bg-select text-text-hi']" @click="attempt('clip.influence_set', { blend: v })">{{ label }}</button>
      </div>
    </div>
    <LayoutPanel id="influence.brush" label="Brush" data-influence-brush>
      <Row v-for="key in Object.keys(BRUSH)" :key :name="key" :schema="BRUSH[key]" :model-value="paint[key]" v-bind="live(key)" />
    </LayoutPanel>
    <LayoutPanel id="influence.bones" label="Bones" data-influence-bones>
      <div v-for="bone in GAME_SKELETON.names" :key="bone" :class="!has.has(bone) && 'opacity-50'" :data-influence-bone="bone">
        <Row :name="bone" :text="bone" :schema="BONE" :model-value="weightNow(bone)" @preview="(w) => preview(bone, w)" @commit="(w) => commit(bone, w)" @cancel="clipEditor.painting = null" />
      </div>
      <button v-tip="{ command: 'clip.influence_clear' }" type="button" :disabled="!painted" class="flex h-row items-center justify-center rounded-widget bg-widget px-2 hover:bg-widget-hover disabled:opacity-40"
        @click="attempt('clip.influence_clear')">Clear Weights</button>
    </LayoutPanel>
  </div>
  <p v-else class="m-0 p-2 text-muted-foreground">Open a Clip in the Clip editor to paint its influence.</p>
</template>
