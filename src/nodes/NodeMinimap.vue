<script setup>
// The whole graph small in the editor's corner while part of it is out of view, the part in view outlined; a click or a
// drag there brings that part into view.
import { computed } from 'vue';

const props = defineProps({ graph: { type: Object, required: true }, boxes: { type: Map, required: true }, view: { type: Object, required: true }, width: Number, height: Number });
const W = 160;
const bounds = computed(() => {
  const all = [...props.boxes.values()], x0 = Math.min(...all.map((b) => b.x)), y0 = Math.min(...all.map((b) => b.y));
  return { x0, y0, w: Math.max(...all.map((b) => b.x + b.w)) - x0, h: Math.max(...all.map((b) => b.y + b.h)) - y0 };
});
const scale = computed(() => W / bounds.value.w);
const toMap = (x, y) => [(x - bounds.value.x0) * scale.value, (y - bounds.value.y0) * scale.value];
const seen = computed(() => {
  const { x, y, zoom } = props.view, [mx, my] = toMap(-x / zoom, -y / zoom);
  return { x: mx, y: my, w: (props.width / zoom) * scale.value, h: (props.height / zoom) * scale.value };
});
const shown = computed(() => props.boxes.size && (seen.value.x > 1 || seen.value.y > 1 || seen.value.x + seen.value.w < W - 1 || seen.value.y + seen.value.h < bounds.value.h * scale.value - 1));
function look(e) {
  const r = e.currentTarget.getBoundingClientRect(), gx = bounds.value.x0 + (e.clientX - r.left) / scale.value, gy = bounds.value.y0 + (e.clientY - r.top) / scale.value;
  Object.assign(props.view, { x: props.width / 2 - gx * props.view.zoom, y: props.height / 2 - gy * props.view.zoom });
}
const press = (e) => { e.currentTarget.setPointerCapture(e.pointerId); look(e); };
</script>

<template>
  <svg v-if="shown" data-region="buttons" class="absolute right-2 bottom-2 cursor-pointer overflow-hidden rounded-widget border border-foreground/10 bg-node-back/85" :width="W" :height="bounds.h * scale"
    @pointerdown.stop="press" @pointermove="(e) => e.buttons && look(e)">
    <rect v-for="[key, b] in boxes" :key="key" :x="toMap(b.x, b.y)[0]" :y="toMap(b.x, b.y)[1]" :width="b.w * scale" :height="b.h * scale" rx="1" :fill="`var(--node-${graph.nodes.get(key)?.kind})`" />
    <rect :x="seen.x" :y="seen.y" :width="seen.w" :height="seen.h" fill="none" stroke="var(--foreground)" stroke-opacity="0.7" />
  </svg>
</template>
