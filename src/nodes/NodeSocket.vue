<script setup>
// A socket on a node's edge in its data's colour and shape (types.js), a multi-input a pill its links stack in; `at`, its
// height on a header.
import { computed } from 'vue';
import { vTip } from '@/ui/panels/tooltip.js';
import { SOCKETS, colourOf } from './types.js';

const props = defineProps({ socket: { type: Object, required: true }, side: { type: String, required: true }, node: { type: String, required: true }, at: Number });
const SHAPES = { circle: 'size-2.5 rounded-full', diamond: 'size-2 rotate-45 rounded-[1px]', square: 'size-2 rounded-[1px]' };
const round = computed(() => SOCKETS[props.socket.type].shape === 'circle' || (props.socket.multi && props.at === undefined));
const shape = computed(() => (props.socket.multi && props.at === undefined ? 'top-0.5 bottom-0.5 w-2.5 rounded-full' : `top-1/2 -translate-y-1/2 ${SHAPES[SOCKETS[props.socket.type].shape]}`));
</script>

<template>
  <span v-tip="{ label: SOCKETS[socket.type].label, description: SOCKETS[socket.type].describe }" :data-socket="`${node}|${side}|${socket.id}`"
    :class="['absolute border border-black/70', shape, round ? (side === 'in' ? '-left-[5px]' : '-right-[5px]') : side === 'in' ? '-left-[4px]' : '-right-[4px]']"
    :style="{ background: colourOf(socket.type), ...(at !== undefined && { top: `${at}px` }) }"></span>
</template>
