<script setup>
// Whether the face cage is drawn on one side of the Face Cage editor: the editor or the result
import { Hexagon } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { faceCage } from './face-cage.js';

const props = defineProps({ side: { type: String, required: true } });
const toggle = () => run('face.cage_shown', { side: props.side }).catch(() => {});
</script>

<template>
  <button v-tip="{ command: 'face.cage_shown', input: { side }, label: 'Cage' }" type="button" :aria-pressed="faceCage.cage[side]" :data-cage-toggle="side"
    :class="['absolute top-1.5 right-1.5 flex h-row items-center gap-1 rounded-widget px-1.5 text-ui', faceCage.cage[side] ? 'bg-select text-text-hi' : 'bg-widget hover:bg-widget-hover']"
    @click="toggle"><Hexagon class="size-3.5" />Cage</button>
</template>
