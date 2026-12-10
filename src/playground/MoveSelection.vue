<script setup>
// The Move Selection overlay's panel: the last move the followed Character picked, its rule, and the candidates it beat,
// each with its total and every scorer's weighted cost and reason (motion/selection), a rejected one with why.
import { onBeforeUnmount, onMounted, shallowRef } from 'vue';
import { vTip } from '@/ui/panels/tooltip.js';
import { shown } from './overlays.js';
import { followed } from './character.js';

// (s between readings)
const EVERY = 250;
const pick = shallowRef(null);
let timer = null;
onMounted(() => { timer = setInterval(() => { pick.value = shown('selection') ? followed()?.character?.inspect?.().selection ?? null : null; }, EVERY); });
onBeforeUnmount(() => clearInterval(timer));
const fixed = (v) => (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2));
const clip = (id) => id.replace(/@.*/, ''), at = (id) => id.replace(/.*@/, '@');
const why = (c) => c.rejected ?? c.parts.map((p) => `${p.kind} ${fixed(p.cost)}${p.why ? ` (${p.why})` : ''}`).join('; ');
</script>

<template>
  <div v-if="pick" class="bl-ui pointer-events-none absolute right-2 top-2 z-[4] flex w-80 flex-col gap-0.5 rounded-widget bg-menu p-1.5 text-ui text-menu-foreground shadow-lg" data-move-selection>
    <div class="flex items-center gap-1.5 pb-0.5">
      <span class="min-w-0 flex-1 truncate font-medium">Move Selection</span>
      <span class="text-menu-muted">{{ pick.rule }}</span>
    </div>
    <div v-for="(c, i) in pick.candidates" :key="c.id" v-tip="{ label: c.id, description: why(c) }" class="pointer-events-auto flex flex-col rounded-widget px-1 hover:bg-widget" :data-candidate="c.id">
      <div class="grid grid-cols-[minmax(0,1fr)_3.5rem_3rem] items-center gap-1.5" :class="{ 'text-menu-muted': c.rejected }">
        <span class="truncate" :class="{ 'font-medium': i === 0 }">{{ clip(c.id) }}</span>
        <span class="text-right text-menu-muted tabular-nums">{{ at(c.id) }}</span>
        <span class="text-right tabular-nums">{{ c.rejected ? 'out' : fixed(c.total) }}</span>
      </div>
      <span class="truncate pl-2 text-ui-sm text-menu-muted">{{ why(c) }}</span>
    </div>
  </div>
</template>
