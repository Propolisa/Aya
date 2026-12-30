<script setup>
// A body's teeth and gums set by hand: a set to begin from, and each thing they are made of on a slider. They are bared while one works on them.
import { Dices } from '@lucide/vue';
import { computed, onMounted, onUnmounted } from 'vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { TEETH, TEETH_COLOURS, TEETH_SETS, wholeTeeth } from '../aya/teeth.js';
import { goTo } from './acting.js';
import { creator } from './creator.js';
import Sliders from './Sliders.vue';

const props = defineProps({ body: String, teeth: Object }), emit = defineEmits(['failed']), BARED = Object.fromEntries([['upper_lip_raiser', 0.8], ['lower_lip_depressor', 0.75], ['lip_stretcher', 0.5], ['lip_corner_puller', 0.35]].flatMap(([n, v]) => ['l', 'r'].map((s) => [`${n}_${s}`, v])));
const now = computed(() => wholeTeeth(creator.teeth ?? props.teeth)), keep = (set) => run('body.teeth', { body: props.body, set }).then(() => emit('failed', ''), (e) => emit('failed', e.message)).finally(() => { creator.teeth = null; }), start = (preset) => run('body.teeth', { body: props.body, preset }).then(() => emit('failed', ''), (e) => emit('failed', e.message)).finally(() => { creator.teeth = null; });
let was = null; onMounted(() => { was = creator.face; if (!was) goTo({ actions: BARED }, 0.35); }); onUnmounted(() => { creator.teeth = null; if (!was) goTo({}, 0.35); });
const css = (stops, u) => { const k = Math.min(stops.length - 2, Math.floor(u * (stops.length - 1))), f = u * (stops.length - 1) - k; return `rgb(${stops[k].map((v, e) => Math.round(v + f * (stops[k + 1][e] - v))).join(' ')})`; }, RUNS = { shade: [[240, 238, 230], [226, 211, 184], [180, 146, 100]], gums: [[230, 170, 162], [205, 122, 116], [96, 58, 52]] };
</script>

<template>
  <div class="flex flex-col gap-4" data-creator-teeth>
    <div class="grid grid-cols-4 gap-1.5">
      <button v-for="(set, name) in TEETH_SETS" :key="name" v-tip="{ command: 'body.teeth', label: name, description: 'Teeth to begin from' }" type="button" :data-teeth="name" class="rounded-md bg-widget py-1.5 text-xs hover:bg-widget-hover" @pointerenter="creator.teeth = wholeTeeth({ ...set, own: now.own })" @pointerleave="creator.teeth = null" @click="start(name)">{{ name }}</button>
    </div>
    <button v-tip="{ command: 'body.teeth', label: 'Another Like This', description: 'The same settings on another person: each tooth stands and is coloured a little otherwise' }" type="button" class="flex items-center justify-center gap-2 rounded-lg bg-widget py-2 hover:bg-widget-hover" data-teeth-own @click="keep({ own: 1 + Math.floor(9998 * Math.random()) })"><Dices class="size-4" />Another like this</button>
    <Sliders :numbers="TEETH" :colours="TEETH_COLOURS" :now="now" command="body.teeth" :paint="(k, t) => (RUNS[k] ? css(RUNS[k], t[k]) : null)" @show="(t) => (creator.teeth = t)" @keep="keep" @drop="creator.teeth = null" />
  </div>
</template>
