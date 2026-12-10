<script setup>
// The Mocap editor's sidebar (N): the playing Character's Mocap layer as the Properties editor draws it, its Body Match,
// filtering, what an unseen joint does and whose balance holds it; or a button that adds one.
import { computed } from 'vue';
import { state } from '@/aya.js';
import LayerPanel from '@/motion/LayerPanel.vue';
import { playing } from '@/playground/character.js';
import { mocapLayer, match, setMatch } from './session.js';

const path = computed(() => mocapLayer.value?.path.replace(/\.settings$/, ''));
const layer = computed(() => { const m = path.value?.match(/layers\[(\d+)\]$/); return m && state.value.characters?.[playing.character]?.layers?.[+m[1]]; });
</script>

<template>
  <div class="flex flex-col gap-1 p-1 text-xs" data-mocap-layer-panel>
    <LayerPanel v-if="layer" :path :layer :order="1" />
    <button v-else type="button" :disabled="!playing.character" class="h-row rounded-widget bg-widget px-2 hover:bg-widget-hover disabled:opacity-50" @click="setMatch(match)">Add Mocap Layer</button>
  </div>
</template>
