<script setup>
import { computed } from 'vue';
import { ChevronLeft, ChevronRight } from '@lucide/vue';
import { panelsIn } from '@/ui/panels/shown.js';
import { REGION_MIN, hideRegion, layout, regionState, regionsOf, resizeRegion, setCategory } from './screen.js';
import PanelRegion from '@/ui/panels/PanelRegion.vue';

// A side region (toolbar or sidebar): its panels, its category tabs on the outer edge, and its inner edge to resize it.
// Dragged under half its minimum width it hides, as in Blender. Its size is at resolution scale 1 and grows with it. On a
// touch screen a half circle on that edge takes a finger: dragged it resizes, tapped it hides the region.
const props = defineProps({ area: { type: String, required: true }, region: { type: String, required: true }, side: { type: String, required: true } });
const editor = computed(() => layout.value.areas[props.area].editor);
const state = computed(() => regionState(layout.value.areas[props.area], props.region));
const categories = computed(() => [...new Set(panelsIn(editor.value, props.region, props.area).filter((p) => !p.parent).map((p) => p.category).filter(Boolean))]);
const category = computed(() => (categories.value.includes(state.value.category) ? state.value.category : categories.value[0]));
const left = props.side === 'left';
const pick = (c) => setCategory(props.area, props.region, c);

// (TAP: px a press may move and still count as a tap)
const TAP = 6;
function resize(e, tapHides = false) {
  if (e.button !== 0) return;
  e.preventDefault();
  const handle = e.currentTarget, x = e.clientX, start = state.value.size, min = regionsOf(editor.value)[props.region].min ?? REGION_MIN[props.region];
  const scale = parseFloat(getComputedStyle(handle).getPropertyValue('--ui-scale')) || 1;
  const main = handle.closest('[data-area]').querySelector('[data-region=main]'), max = start + (main.clientWidth - parseFloat(getComputedStyle(main).minWidth)) / scale;
  handle.setPointerCapture(e.pointerId);
  let moved = false;
  handle.onpointermove = (m) => {
    moved ||= Math.abs(m.clientX - x) > TAP;
    if (!moved) return;
    const size = start + (left ? m.clientX - x : x - m.clientX) / scale;
    if (size < min / 2) hideRegion(props.area, props.region); else resizeRegion(props.area, props.region, Math.max(min, Math.min(max, size)));
  };
  handle.onpointerup = () => { handle.onpointermove = null; handle.onpointerup = null; if (tapHides && !moved) hideRegion(props.area, props.region); };
}
</script>

<template>
  <aside :data-region="region" :class="['relative flex min-w-0 bg-region-side', !left && 'flex-row-reverse']" :style="{ flex: `0 1 calc(${state.size}px * var(--ui-scale, 1))` }">
    <nav v-if="categories.length > 1" class="flex shrink-0 flex-col gap-px bg-window pt-1" aria-label="Categories">
      <button v-for="c in categories" :key="c" type="button" :class="['px-0.5 py-2 [writing-mode:vertical-rl]', left ? 'rotate-180 rounded-l-widget' : 'rounded-r-widget', c === category ? 'bg-region-side text-text-hi' : 'text-muted-foreground hover:text-foreground']"
        @click="pick(c)">{{ c }}</button>
    </nav>
    <div class="min-w-0 flex-1 overflow-y-auto"><PanelRegion :editor="editor" :region="region" :category="category" :area="area" /></div>
    <div :class="['absolute inset-y-0 z-10 w-edge cursor-ew-resize touch-none hover:bg-select/40', left ? 'right-0' : 'left-0']" @pointerdown="resize"></div>
    <button type="button" :aria-label="`Hide or resize the ${region}`" :title="`Tap to hide the ${region}, drag to resize it`" data-region-grip
      :class="['absolute top-1/2 z-10 hidden h-12 w-6 -translate-y-1/2 touch-none place-items-center bg-region-side text-muted-foreground pointer-coarse:grid', left ? 'left-full rounded-r-full' : 'right-full rounded-l-full']"
      @pointerdown="(e) => resize(e, true)"><component :is="left ? ChevronLeft : ChevronRight" :class="['size-4', left ? '-translate-x-0.5' : 'translate-x-0.5']" /></button>
  </aside>
</template>
