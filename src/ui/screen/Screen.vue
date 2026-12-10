<script setup>
import { computed, reactive, watchEffect } from 'vue';
import { ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, Ban } from '@lucide/vue';
import { editors } from '@/ui/registry.js';
import { hosts, layout, ownerOf, screen } from './screen.js';
import { watchPlacing } from './gestures.js';
import Area from './Area.vue';
import Split from './Split.vue';

// Single-instance editors are made once, when first shown, and then only moved: into the area showing them, or parked.
const started = reactive(new Set());
watchEffect(() => { for (const e of editors.values()) if (e.single && ownerOf(e.id)) started.add(e.id); });
const singles = computed(() => [...started].map((id) => editors.get(id)));
const hostOf = (id) => hosts.get(ownerOf(id)) ?? '#aya-parking';
watchPlacing();

const ARROWS = { left: ArrowLeft, right: ArrowRight, up: ArrowUp, down: ArrowDown };
const px = (box) => box && { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` };
const line = computed(() => {
  const g = screen.gesture;
  if (!g?.box || (g.kind !== 'split' && g.kind !== 'place')) return null;
  const { left, top, width, height } = g.box;
  return g.direction === 'vertical' ? { left: left + g.factor * width - 1, top, width: 2, height } : { left, top: top + g.factor * height - 1, width, height: 2 };
});
</script>

<template>
  <div class="relative min-h-0 px-gap" data-screen>
    <template v-if="layout">
      <Area v-if="layout.maximized" :id="layout.maximized.area" :key="layout.maximized.area" :full="layout.maximized.full" />
      <Split v-else :node="layout.tree" />
    </template>
    <div id="aya-parking" hidden></div>
    <Teleport v-for="e in singles" :key="e.id" :to="hostOf(e.id)" defer><component :is="e.main" /></Teleport>
    <div v-if="line" class="pointer-events-none fixed z-40 bg-text-hi shadow-[0_0_0_1px_var(--window)]" :style="px(line)"></div>
    <div v-if="screen.gesture?.target" :class="['pointer-events-none fixed z-40 grid place-items-center rounded-area', !screen.gesture.ok ? 'bg-fail/25' : screen.gesture.kind === 'swap' ? 'bg-select-soft shadow-[inset_0_0_0_2px_var(--select)]' : 'bg-overlay']" :style="px(screen.gesture.box)">
      <Ban v-if="!screen.gesture.ok" class="size-14 text-fail" />
      <ArrowLeftRight v-else-if="screen.gesture.kind === 'swap'" class="size-14 text-text-hi" />
      <component :is="ARROWS[screen.gesture.toward]" v-else class="size-14 text-text-hi" />
    </div>
  </div>
</template>
