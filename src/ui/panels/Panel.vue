<script setup>
// A panel as Blender draws one: a header (disclosure chevron, label, and on a top-level panel the grip that drags it to
// a new place) over its body and sub-panels. Header clicks are Blender's (panel-state.js); a right-click opens its menu.
import { computed } from 'vue';
import { ChevronDown, ChevronRight, GripHorizontal } from '@lucide/vue';
import { ctx } from '@/aya.js';
import { openMenu } from '@/ui/menu.js';
import { crossHeader, isOpen, pressHeader } from './panel-state.js';
import { vTip } from './tooltip.js';

const props = defineProps({ panel: { type: Object, required: true }, area: String, layout: { type: Object, required: true }, siblings: { type: Array, required: true },
  children: { type: Array, default: () => [] }, sub: Boolean });
const emit = defineEmits(['grip']);
const open = computed(() => isOpen(props.layout, props.panel));
const kids = (p) => props.children.filter((c) => c.parent === p.id);

function onHeaderDown(e) {
  if (e.button !== 0) return;
  e.preventDefault();
  pressHeader(e, props.layout, props.panel, props.siblings);
}
function onHeaderMenu(e) {
  const items = props.panel.menu?.(ctx);
  if (!items?.length) return;
  e.preventDefault();
  openMenu(items, { x: e.clientX, y: e.clientY });
}
</script>

<template>
  <section v-if="panel.hideHeader" :data-panel="panel.id"><component :is="panel.component" :panel :area /></section>
  <section v-else :data-panel="panel.id" class="flex flex-col" :class="sub ? '' : 'rounded-panel bg-panel shadow-panel'">
    <header class="flex h-(--panel-header-height) cursor-default select-none items-center gap-1 pr-1 text-xs text-panel-title"
      :class="sub ? '-mx-(--panel-pad) pl-(--subpanel-indent)' : 'pl-1'"
      @pointerdown="onHeaderDown" @pointerenter="crossHeader(layout, panel)" @contextmenu="onHeaderMenu">
      <component :is="open ? ChevronDown : ChevronRight" class="size-3.5 shrink-0 opacity-80" />
      <span class="min-w-0 flex-1 truncate">{{ panel.label }}</span>
      <span v-if="!sub" v-tip="{ label: 'Move Panel', description: 'Drag to place this panel above or below the others' }"
        class="flex h-full cursor-grab items-center px-1 opacity-30 hover:opacity-70" @pointerdown.stop.prevent="emit('grip', $event)">
        <GripHorizontal class="size-3.5" />
      </span>
    </header>
    <div v-if="open" class="flex flex-col gap-(--panel-gap)" :class="sub ? 'py-1' : 'p-(--panel-pad)'">
      <component :is="panel.component" :panel :area />
      <Panel v-for="child in kids(panel)" :key="child.id" :panel="child" :layout :siblings="kids(panel)" :children :area sub />
    </div>
  </section>
</template>
