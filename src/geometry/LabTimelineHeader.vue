<script setup>
// The Timeline's header where a 3D Viewport shows the Cloth Lab: restart, play or pause, and the time shown.
import { Pause, Play, SkipBack } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { clock } from '@/timeline/ruler.js';
import { lab } from './lab-view.js';

const BUTTON = 'grid size-row shrink-0 place-items-center rounded-widget hover:bg-widget';
const attempt = (input) => run('lab.play', input).catch(() => {});
</script>

<template>
  <div class="contents">
    <span data-spacer class="flex-1"></span>
    <div class="flex items-center gap-px">
      <button v-tip="{ command: 'lab.play', input: { restart: true }, label: 'Restart', description: 'Play the Lab from its start, the cloth on its skinned pose' }" type="button" :class="BUTTON" @click="attempt({ restart: true })"><SkipBack class="size-3.5" /></button>
      <button v-tip="{ command: 'lab.play', label: lab.playing ? 'Pause' : 'Play' }" type="button" :class="BUTTON" data-lab-play @click="attempt({})"><component :is="lab.playing ? Pause : Play" class="size-3.5" /></button>
      <span class="ml-1 min-w-14 rounded-widget bg-field px-1.5 text-center leading-(--row) tabular-nums">{{ clock(lab.time) }}</span>
    </div>
    <span data-spacer class="flex-1"></span>
  </div>
</template>
