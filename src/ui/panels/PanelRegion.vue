<script setup>
// The registry's panels for an editor's region whose poll passes, in their saved order and open state; in the sidebar,
// Blender's vertical category tabs choose which show. Panels move by their grip: the others slide aside as it passes.
import { computed, reactive, ref } from 'vue';
import Panel from './Panel.vue';
import { panelsIn } from './shown.js';
import { layoutOf, ordered, reorder } from './panel-state.js';

const props = defineProps({ editor: { type: String, required: true }, region: { type: String, required: true }, category: String, area: String });
const layout = computed(() => layoutOf(props.editor, props.region));

// (the same panels keep the same list, so a drag's previews do not redraw the region)
const same = (a, b) => a?.length === b.length && a.every((p, i) => p === b[i]);
const shown = computed((before) => {
  const now = panelsIn(props.editor, props.region, props.area);
  return same(before, now) ? before : now;
});
const categories = computed(() => [...new Set(shown.value.filter((p) => !p.parent && p.category).map((p) => p.category))]);
const tabbed = computed(() => props.region === 'sidebar' && !props.category && categories.value.length > 0);
const tab = computed(() => props.category ?? (!tabbed.value ? null : categories.value.includes(layout.value.tab) ? layout.value.tab : categories.value[0]));
const top = computed(() => ordered(layout.value, shown.value.filter((p) => !p.parent && (!tab.value || p.category === tab.value))));
const children = computed(() => shown.value.filter((p) => p.parent));

const root = ref(null), offsets = reactive({}), lifted = ref(null);
function startMove(panel, e) {
  const ids = top.value.map((p) => p.id), from = ids.indexOf(panel.id);
  const rects = ids.map((id) => root.value.querySelector(`[data-panel="${id}"]`).getBoundingClientRect());
  const gap = rects.length > 1 ? rects[1].top - rects[0].bottom : 0, span = rects[from].height + gap, startY = e.clientY;
  let to = from;
  lifted.value = panel.id;
  const move = (ev) => {
    const dy = ev.clientY - startY, center = rects[from].top + rects[from].height / 2 + dy;
    to = rects.filter((r, i) => i !== from && r.top + r.height / 2 < center).length;
    ids.forEach((id, i) => { offsets[id] = id === panel.id ? dy : i > from && i <= to ? -span : i < from && i >= to ? span : 0; });
  };
  const drop = () => {
    removeEventListener('pointermove', move);
    lifted.value = null;
    ids.forEach((id) => delete offsets[id]);
    if (to !== from) reorder(layout.value, ids, from, to);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', drop, { once: true });
}
const placed = (id) => ({ transform: offsets[id] ? `translateY(${offsets[id]}px)` : undefined });
</script>

<template>
  <div class="bl-ui flex min-h-0 bg-region text-xs">
    <div ref="root" class="flex min-w-0 flex-1 flex-col gap-(--panel-gap) overflow-y-auto p-(--panel-gap)">
      <div v-for="p in top" :key="p.id" :style="placed(p.id)"
        :class="lifted && (lifted === p.id ? 'relative z-10 shadow-lg' : 'transition-transform duration-150 ease-out')">
        <Panel :panel="p" :layout :siblings="top" :children :area @grip="startMove(p, $event)" />
      </div>
    </div>
    <nav v-if="tabbed" class="flex flex-col gap-px bg-region-tabs py-(--panel-gap)" aria-label="Categories">
      <button v-for="c in categories" :key="c" type="button" class="rounded-r-field px-0.5 py-2 text-xs [writing-mode:vertical-rl]"
        :class="c === tab ? 'bg-region text-panel-title' : 'bg-tab text-label hover:bg-tab-hover'" @click="layout.tab = c">{{ c }}</button>
    </nav>
  </div>
</template>
