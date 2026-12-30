<script setup>
// How a body's muscles show as it moves: a set to begin from, and each number on a slider.
import { computed, onUnmounted } from 'vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { MUSCLE_SETS, MUSCLES, wholeMuscles } from '../aya/muscles.js';
import { creator } from './creator.js';
import Sliders from './Sliders.vue';

const props = defineProps({ body: String, muscles: Object }), emit = defineEmits(['failed']), now = computed(() => wholeMuscles(creator.muscles ?? props.muscles)), chosen = computed(() => { const kept = wholeMuscles(props.muscles); return Object.keys(MUSCLE_SETS).find((name) => Object.entries(MUSCLE_SETS[name]).every(([k, v]) => kept[k] === v)); });
const keep = (input) => run('body.muscles', { body: props.body, ...input }).then(() => emit('failed', ''), (e) => emit('failed', e.message)).finally(() => { creator.muscles = null; });
onUnmounted(() => { creator.muscles = null; });
</script>

<template>
  <div class="flex flex-col gap-4" data-creator-muscles>
    <div class="grid grid-cols-4 gap-1.5">
      <button v-for="(set, name) in MUSCLE_SETS" :key="name" v-tip="{ command: 'body.muscles', label: name, description: 'How much its muscles show, to begin from' }" type="button" :data-muscles="name" :aria-pressed="name === chosen" :class="['rounded-md py-1.5 text-xs', name === chosen ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @pointerenter="creator.muscles = { ...now, ...set }" @pointerleave="creator.muscles = null" @click="keep({ preset: name })">{{ name }}</button>
    </div>
    <div v-if="creator.laying && now.relief > 0" class="text-xs text-label" data-creator-laying>Laying its muscles under its skin…</div>
    <Sliders :numbers="MUSCLES" :colours="{}" :now="now" command="body.muscles" @show="(s) => (creator.muscles = s)" @keep="(set) => keep({ set })" @drop="creator.muscles = null" />
  </div>
</template>
