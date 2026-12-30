<script setup>
// A socket on a node's edge in its data's colour and shape (types.js), a multi-input a pill its links stack in; `at`, its
// height on a header. Zoomed in far enough for an icon to read, its type's icon fades in in place of the dot.
import { computed, inject } from 'vue';
import { vTip } from '@/ui/panels/tooltip.js';
import { SOCKETS, socketColour, socketIcon, socketTip } from './types.js';
import { iconNamed } from './icons.js';

const props = defineProps({ socket: { type: Object, required: true }, side: { type: String, required: true }, node: { type: String, required: true }, at: Number, lit: { type: Number, default: 0 } });
const SHAPES = { circle: 'size-2.5 rounded-full', diamond: 'size-2 rotate-45 rounded-[1px]', square: 'size-2 rounded-[1px]' };
// (from ICON_FROM to ICON_AT zoom, where a 10 px icon reads at about 12 px on screen)
const ICON_FROM = 1.05, ICON_AT = 1.3;
const zoom = inject('nodeZoom', null);
const shown = computed(() => (props.socket.multi && props.at === undefined ? 0 : Math.min(1, Math.max(0, ((zoom?.value ?? 0) - ICON_FROM) / (ICON_AT - ICON_FROM)))));
const round = computed(() => SOCKETS[props.socket.type].shape === 'circle' || (props.socket.multi && props.at === undefined));
const shape = computed(() => (props.socket.multi && props.at === undefined ? 'top-0.5 bottom-0.5 w-2.5 rounded-full' : `top-1/2 -translate-y-1/2 ${SHAPES[SOCKETS[props.socket.type].shape]}`));
const colour = computed(() => socketColour(props.socket)), icon = computed(() => shown.value > 0 && iconNamed(socketIcon(props.socket)));
const top = computed(() => props.at !== undefined && { top: `${props.at}px` });
// (lit while its value changes, View > Live Values)
const glow = computed(() => props.lit > 0 && { boxShadow: `0 0 0 ${props.lit * 1.5}px var(--node-live), 0 0 ${2 + 4 * props.lit}px var(--node-live)` });
</script>

<template>
  <span v-tip="socketTip(socket)" :data-socket="`${node}|${side}|${socket.id}`"
    :class="['absolute border border-black/70', shape, round ? (side === 'in' ? '-left-[5px]' : '-right-[5px]') : side === 'in' ? '-left-[4px]' : '-right-[4px]']"
    :style="{ background: colour, opacity: 1 - shown, ...top, ...glow }"></span>
  <span v-if="icon" data-socket-icon class="pointer-events-none absolute top-1/2 grid size-3.5 -translate-y-1/2 place-items-center rounded-full border bg-node-body" :class="side === 'in' ? '-left-[7px]' : '-right-[7px]'"
    :style="{ borderColor: colour, color: colour, opacity: shown, ...top, ...glow }"><component :is="icon" class="size-2.5" :stroke-width="2.5" /></span>
</template>
