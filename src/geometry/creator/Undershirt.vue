<script setup>
// The undershirt a body is looked at in, cut by hand: its neckline, its straps and its colour.
import { computed, onUnmounted } from 'vue';
import { run } from '@/aya.js';
import { SHIRT, SHIRT_COLOURS, wholeShirt } from '../aya/shirt.js';
import { creator } from './creator.js';
import Sliders from './Sliders.vue';

const props = defineProps({ body: String, shirt: Object }), emit = defineEmits(['failed']), now = computed(() => wholeShirt(creator.shirt ?? props.shirt));
const keep = (set) => run('body.shirt', { body: props.body, set }).then(() => emit('failed', ''), (e) => emit('failed', e.message)).finally(() => { creator.shirt = null; });
onUnmounted(() => { creator.shirt = null; });
</script>

<template>
  <div class="flex flex-col gap-4" data-creator-shirt><Sliders :numbers="SHIRT" :colours="SHIRT_COLOURS" :now="now" command="body.shirt" @show="(s) => (creator.shirt = s)" @keep="keep" @drop="creator.shirt = null" /></div>
</template>
