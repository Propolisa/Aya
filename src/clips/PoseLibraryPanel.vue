<script setup>
// The Pose Library, as Blender's pose library shelf: the pose Clips (poses.js) each drawn small, the body seen from the
// front or the fingers fanned from their palms. A click applies one to the Clip shown at the playhead; a drag sideways or
// Ctrl wheel blends it in by an amount, shown over the playing pose until a release or click keys it (Esc cancels). Pose from Frame and New Clip from Pose.
import { computed, onBeforeUnmount, ref } from 'vue';
import { run, state } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { followed } from '@/playground/character.js';
import { clipKeys, keptResolver } from './library.js';
import { clipEditor } from './editor.js';
import { isPose, valuesOf } from './poses.js';
import { bodyLines, handLines } from './thumbs.js';
import { poseMode } from './pose-mode.js';

const attempt = (command, input = {}) => run(command, input).catch((e) => { clipEditor.status = e.message; });
const poses = computed(() => { const resolve = keptResolver(state.value); return clipKeys(state.value).map((key) => [key, resolve(key)]).filter(([, c]) => isPose(c, resolve)).map(([key, c]) => ({ key, values: valuesOf(c, resolve) })); });
const active = ref(''), amount = ref(1);
// (px a drag takes to blend a pose all the way in; the Ctrl wheel's step)
const SWEEP = 120, STEP = 0.1;

// (px a pose is drawn in)
const SIZE = 64;
const linesOf = (values) => (Object.keys(values.body ?? {}).length ? bodyLines(followed()?.model?.skeleton, values.body, SIZE) : handLines(values.hands, SIZE));

// ---- applying: a click all of it, a drag or the Ctrl wheel by an amount, shown live until it is keyed
// (the blend shown over the played pose each frame, the Clip playing or not, until it is keyed or Esc cancels it)
function preview(pose, by) {
  amount.value = Math.max(0, Math.min(1, by)); active.value = pose.key;
  const body = pose.values.body ?? {}, bones = Object.keys(body).filter((p) => !poseMode.selected.length || poseMode.selected.includes(p));
  poseMode.blend = bones.length ? { pose: Object.fromEntries(bones.map((p) => [p, body[p]])), amount: amount.value } : null;
}
const cancel = (e) => { if (e.key === 'Escape') { poseMode.blend = null; amount.value = 1; } };
addEventListener('keydown', cancel);
onBeforeUnmount(() => { removeEventListener('keydown', cancel); poseMode.blend = null; });
function press(pose, e) {
  const x0 = e.clientX; let moved = false;
  const move = (m) => { if (Math.abs(m.clientX - x0) > 3) { moved = true; preview(pose, (m.clientX - x0) / SWEEP); } };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    const by = moved || (active.value === pose.key && poseMode.blend) ? amount.value : 1, kept = !moved || poseMode.blend;
    poseMode.blend = null; if (kept) attempt('pose.apply', { pose: pose.key, amount: by });
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}
function wheel(pose, e) {
  if (!e.ctrlKey) return;
  e.preventDefault(); preview(pose, (active.value === pose.key ? amount.value : 0) - Math.sign(e.deltaY) * STEP);
}
const ROW = 'flex min-h-row items-center gap-1', BUTTON = 'ui-button flex-1';
</script>

<template>
  <div class="flex flex-col gap-1 p-1 text-xs" data-pose-library>
    <div class="grid grid-cols-3 gap-1">
      <button v-for="pose in poses" :key="pose.key" v-tip="{ label: pose.key, description: 'Click: apply it at the playhead. Drag sideways or Ctrl wheel: blend it in' }" type="button"
        :class="['flex flex-col items-center rounded-widget p-0.5 hover:bg-widget-hover', pose.key === active ? 'bg-widget-active' : 'bg-widget']" :data-pose="pose.key"
        @pointerdown.prevent="press(pose, $event)" @wheel="wheel(pose, $event)">
        <svg :width="SIZE" :height="SIZE" class="text-text-hi"><line v-for="(l, i) in linesOf(pose.values)" :key="i" :x1="l[0]" :y1="l[1]" :x2="l[2]" :y2="l[3]" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
        <span class="w-full truncate text-center">{{ pose.key.split('/').pop() }}</span>
        <span v-if="pose.key === active && amount < 1" class="text-muted-foreground">{{ Math.round(amount * 100) }}%</span>
      </button>
    </div>
    <p v-if="!poses.length" class="m-0 text-muted-foreground">No poses yet: Pose from Frame makes one from the playhead.</p>
    <div :class="ROW">
      <button v-tip="{ command: 'pose.from_frame' }" type="button" :class="BUTTON" @click="attempt('pose.from_frame')">Pose from Frame</button>
      <button v-tip="{ command: 'pose.to_clip' }" type="button" :class="BUTTON" :disabled="!active" @click="attempt('pose.to_clip', { pose: active })">New Clip</button>
    </div>
    <div :class="ROW">
      <button v-tip="{ command: 'pose.copy' }" type="button" :class="BUTTON" @click="attempt('pose.copy')">Copy</button>
      <button v-tip="{ command: 'pose.paste' }" type="button" :class="BUTTON" @click="attempt('pose.paste')">Paste</button>
    </div>
  </div>
</template>
