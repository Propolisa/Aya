<script setup>
// How wide a head's eyes are held at rest (gnm-lids.js), both as one or each its own.
import { computed, ref, watch } from 'vue';
import { run } from '@/aya.js';
import { OPEN } from '../gnm-lids.js';
import Sliders from './Sliders.vue';

const props = defineProps({ body: String, lids: Object, each: Boolean }), emit = defineEmits(['failed']), shown = ref(null);
const kept = computed(() => ({ right: props.lids?.right ?? 0, left: props.lids?.left ?? 0 })), now = computed(() => { const l = { ...kept.value, ...shown.value }; return { ...l, open: shown.value?.open ?? Math.round(50 * (l.right + l.left)) / 100 }; });
const numbers = computed(() => (props.each ? { right: { ...OPEN, label: 'Right Eye Opening' }, left: { ...OPEN, label: 'Left Eye Opening' } } : { open: OPEN })); watch(() => props.lids, () => (shown.value = null));
const keep = (set) => run('body.eyes_open', { body: props.body, ...set }).catch((e) => { shown.value = null; emit('failed', e.message); });
</script>

<template>
  <Sliders :numbers="numbers" :colours="{}" :now="now" command="body.eyes_open" @show="(v) => (shown = v)" @keep="keep" @drop="shown = null" />
</template>
