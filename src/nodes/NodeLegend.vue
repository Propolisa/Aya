<script setup>
// View > Wire Types: each type a wire carries, with its colour, its socket's shape and its wire's weight, then each kind of
// node by its header's colour and icon, in two columns in the bottom right corner. A chip (CHIP) until hovered or clicked,
// when it opens; clicked, it stays open (LEGEND). Framing keeps its size clear (legendSize).
import { provide, ref } from 'vue';
import { BookOpen, FileCode, Layers, LogIn, PersonStanding, Pin, Rows3, Swords, Workflow } from '@lucide/vue';
import { overlays, LEGEND, CHIP } from './state.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { CATEGORIES } from '@/motion/stages.js';
import { SOCKETS, colourOf } from './types.js';
import NodeSocket from './NodeSocket.vue';

// (its sockets drawn with their icons, whatever the zoom)
provide('nodeZoom', { value: Infinity });
const hovered = ref(false);
const pin = () => { overlays.legendOpen = !overlays.legendOpen; };
const NODES = [
  { label: 'Lane', term: 'lane', icon: Rows3, colour: 'linear-gradient(90deg, var(--node-tint-0), var(--node-tint-2), var(--node-tint-4))', describe: 'A frame of value nodes folded to one, tinted its own; its sockets name the parts it works with' },
  { label: 'Slot', term: 'slot', icon: Swords, colour: 'var(--node-skillset)', describe: 'Where Skillsets play their layers' },
  { label: 'Stages', term: 'fold', icon: Workflow, colour: 'var(--node-stage)', describe: 'The Pipeline, its stages and other folds of them' },
  { label: 'Body', icon: PersonStanding, colour: 'var(--node-body)', describe: 'What the Character is drawn as, after its Output: the pose its one wire in; Tab enters its geometry' },
  { label: 'Group Input', term: 'group-input', icon: LogIn, colour: 'var(--node-groupin)', describe: "What a fold or Group takes and gives: its input and output" },
  ...Object.entries(CATEGORIES).map(([id, c]) => ({ label: c.label, term: id === 'script' ? 'script' : 'layer', icon: id === 'script' ? FileCode : Layers, colour: `var(--node-category-${id})`, describe: `${c.describe}. A pose layer takes and gives the pose, a value node values alone` })),
];
</script>

<template>
  <div data-node-legend data-region="buttons" class="absolute right-2 bottom-2 z-10 rounded-widget border border-foreground/10 bg-node-back/90 text-[11px] text-foreground/85" @pointerenter="hovered = true" @pointerleave="hovered = false">
    <button v-if="!overlays.legendOpen && !hovered" v-tip="{ label: 'Legend', description: 'What each wire colour, socket and node header means. Hover to open it, click to keep it open' }" type="button" data-legend-chip
      class="flex h-[22px] items-center gap-1.5 px-2" :style="{ width: `${CHIP[0] - 8}px` }" @click="pin"><BookOpen class="size-3" />Legend</button>
    <div v-else class="px-2 py-1" :style="{ width: `${LEGEND[0] - 8}px` }">
    <button v-tip="{ label: overlays.legendOpen ? 'Unpin' : 'Pin', description: 'Keep the legend open, or fold it to a chip' }" type="button" data-legend-pin class="mb-0.5 flex w-full items-center gap-1.5 text-label hover:text-foreground focus:outline-none focus-visible:outline focus-visible:outline-1" @click="pin">
      <BookOpen class="size-3" />Legend<Pin class="ml-auto size-3" :class="overlays.legendOpen && 'text-foreground'" />
    </button>
    <div class="grid grid-cols-2 gap-x-3">
      <div v-for="(t, type) in SOCKETS" :key="type" class="flex h-[19px] items-center gap-1.5">
        <span class="relative h-full w-3"><NodeSocket :socket="{ id: type, type }" side="in" node="legend" /></span>
        <svg width="24" height="8"><path d="M2,4 H22" :stroke="colourOf(type)" :stroke-width="t.weight" :stroke-dasharray="t.dash" stroke-linecap="round" /></svg>
        <span>{{ t.label }}</span>
      </div>
    </div>
    <div class="mt-1 grid grid-cols-2 gap-x-3 border-t border-foreground/10 pt-1">
      <div v-for="n in NODES" :key="n.label" v-tip="{ label: n.label, description: n.describe }" :data-term="n.term" data-legend-node class="flex h-[19px] items-center gap-1.5">
        <span class="grid h-3.5 w-6 place-items-center rounded-sm text-text-hi" :style="{ background: n.colour }"><component :is="n.icon" class="size-2.5" /></span>
        <span class="truncate">{{ n.label }}</span>
      </div>
    </div>
    </div>
  </div>
</template>
