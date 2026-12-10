<script setup>
// A card floating over an editor, as Blender's redo panel floats: dragged by its header anywhere in the editor and left
// there, or docked as a panel in the editor's sidebar (`dock`: { editor, category }). The header holds its icon, title,
// what `#header` adds and the Dock button; the body is the slot, the same one its docked panel shows.
import { computed, ref } from 'vue';
import { PanelRight } from '@lucide/vue';
import { vTip } from './tooltip.js';
import { cards, dock as dockCard } from './cards.js';

const props = defineProps({ id: { type: String, required: true }, label: String, icon: [Object, Function], dock: Object, width: { type: String, default: '19rem' } });
const card = ref(null), dragging = ref(null);
const at = computed(() => dragging.value ?? cards.at[props.id]);
// (kept as shares of the editor, so a card stays in view when it is resized)
const place = computed(() => (at.value ? { left: `${at.value[0] * 100}%`, top: `${at.value[1] * 100}%` } : { right: '2.5rem', top: '0.5rem' }));
function drag(e) {
  if (e.button !== 0 || e.target.closest('button, input, select, a')) return;
  const el = card.value, host = el.offsetParent.getBoundingClientRect(), box = el.getBoundingClientRect(), dx = e.clientX - box.left, dy = e.clientY - box.top;
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const move = (m) => { dragging.value = [clamp(m.clientX - dx - host.left, 0, host.width - box.width) / host.width, clamp(m.clientY - dy - host.top, 0, host.height - box.height) / host.height]; };
  const up = () => { if (dragging.value) cards.at[props.id] = dragging.value; dragging.value = null; removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
  e.preventDefault();
}
</script>

<template>
  <section v-if="!cards.docked[id]" ref="card" class="bl-ui absolute z-[4] flex flex-col gap-1 rounded-panel bg-region/90 p-2 text-ui text-foreground shadow-lg backdrop-blur-sm"
    :style="{ ...place, width: `min(${width}, calc(100% - 1rem))` }" :aria-label="label" :data-card="id" data-own-pointer>
    <header class="-m-1 flex cursor-move touch-none items-center gap-2 rounded-widget p-1 select-none" data-card-handle @pointerdown="drag">
      <component :is="icon" v-if="icon" class="size-4 shrink-0" />
      <span class="min-w-0 flex-1 font-semibold">{{ label }}</span>
      <slot name="header" />
      <button v-if="dock" v-tip="{ label: 'Dock', description: `Keep it as a panel in the sidebar's ${dock.category} tab` }" type="button" class="grid size-6 shrink-0 place-items-center rounded-widget hover:bg-widget-hover" data-card-dock @click="dockCard(id, dock)"><PanelRight class="size-4" /></button>
    </header>
    <slot />
  </section>
</template>
