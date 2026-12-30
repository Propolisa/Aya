<script setup>
// The Node Editor: the active Character's motion process as a graph (graph.js), a view of the same datablocks the
// Properties editor edits. Frames behind, links (SVG) over them, nodes (DOM) on top, on Blender's dot grid; the wheel
// zooms, the middle button pans, Home frames all, and a minimap shows where the view is while part of the graph is out of
// it. Each node reads out what its Character does at the frame the Timeline shows, playing or scrubbed.
import { computed, onBeforeUnmount, onMounted, provide, shallowRef, useTemplateRef, watch } from 'vue';
import { useElementSize } from '@vueuse/core';
import { FoldHorizontal } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { activeId } from '@/ui/props/active.js';
import { defineView2D } from '@/ui/input/index.js';
import { frame } from '@/ui/input/view2d.commands.js';
import { vTip, tip } from '@/ui/panels/tooltip.js';
import { termCards } from '@/docs/terms.js';
import { readoutFor } from '@/timeline/live.js';
import { layerKinds } from '@/motion/stages.js';
import { kindLabel } from '@/motion/stack.js';
import { mainGraph, insideGraph, bundled } from './graph.js';
import { layout, frameBox, linkGeometry, sizeOf, HEADER } from './layout.js';
import { readoutOf } from './readout.js';
import { activityOf } from './activity.js';
import { liveSockets } from './live.js';
import { causes, STEP } from './pulse.js';
import { colourOf } from './types.js';
import { selection, overlays, legendShown, legendSize } from './state.js';
import { nodeView, seesOf } from './view.js';
import { drag, shown } from './editor.js';
import GraphNode from './GraphNode.vue';
import NodeMinimap from './NodeMinimap.vue';
import NodeWires from './NodeWires.vue';
import NodeLegend from './NodeLegend.vue';

const props = defineProps({ area: { type: String, required: true } });
const GRID = 24, name = `nodes ${props.area}`;
const el = useTemplateRef('el'), { width, height } = useElementSize(el);

const id = computed(() => activeId('characters'));
const built = computed(() => (id.value && selection.inside && insideGraph(selection.inside, id.value, state.value, selection.insideKey)) || (id.value && mainGraph(id.value, state.value)));
// laid out with each bus between folds one socket on each
const compact = computed(() => built.value && bundled(built.value));
const placed = computed(() => (compact.value ? layout(compact.value) : new Map()));
// the graph as drawn: the nodes selected shown whole, a fold selected or its bus socket hovered with its buses fanned
// out, over their neighbours, laid out as they are unselected
const fanned = shallowRef(null);
const graph = computed(() => {
  const g = built.value, keys = selection.character === g?.id ? selection.selected : [], open = [...keys, ...(fanned.value ? [fanned.value] : [])];
  if (!g || !open.length) return compact.value;
  const b = bundled(g, open);
  return { ...b, nodes: new Map([...b.nodes].map(([k, n]) => [k, keys.includes(k) && !n.open ? { ...n, open: true } : n])) };
});
// (a fold's bus socket hovered fans it out until the pointer leaves the fold)
function hoverBus(e) {
  const socket = e.target.closest?.('[data-socket]')?.dataset.socket.split('|');
  if (socket?.[2].startsWith('bus:')) fanned.value = socket[0];
  else if (fanned.value && !e.target.closest?.(`[data-node="${fanned.value}"]`)) fanned.value = null;
}
// the boxes: those a grab moves, moved; as drawn, those shown whole as tall as they are (their frames as they were)
const moved = computed(() => {
  const g = drag.area === props.area ? drag.grab : null;
  if (!g?.keys.length) return placed.value;
  return new Map([...placed.value].map(([k, b]) => [k, g.keys.includes(k) ? { ...b, x: b.x + g.dx, y: b.y + g.dy } : b]));
});
const boxes = computed(() => (graph.value === compact.value ? moved.value
  : new Map([...moved.value].map(([k, b]) => [k, graph.value.nodes.get(k) === compact.value.nodes.get(k) ? b : { ...b, h: sizeOf(graph.value.nodes.get(k), graph.value)[1] }]))));
const frames = computed(() => graph.value?.frames.map((f, _, all) => ({ ...f, box: frameBox(f, moved.value, all) })).filter((f) => f.box) ?? []);
// the nodes selected are looked at: what they see shows in the 3D Viewport (view.js)
watch(() => [graph.value, selection.selected, selection.character], () => {
  const g = graph.value; if (!g || selection.character !== g.id) return;
  const selected = selection.selected.map((k) => g.nodes.get(k)).filter((n) => n && seesOf(n)).map((n) => ({ node: n.key, keys: seesOf(n) }));
  if (nodeView.character !== g.id) { if (!selected.length) return; Object.assign(nodeView, { character: g.id, isolated: [], viewer: null, eyes: [] }); }
  nodeView.selected = selected;
}, { immediate: true });
const isSelected = (key) => selection.character === graph.value?.id && selection.selected.includes(key);
const playing = computed(() => readoutFor(id.value));
const pipeline = computed(() => state.value.pipelines?.[graph.value?.pipeline]);
const on = computed(() => ({ data: state.value, character: state.value.characters?.[graph.value?.id] }));
const readouts = computed(() => new Map([...(graph.value?.nodes ?? [])].map(([k, n]) => [k, readoutOf(n, playing.value, pipeline.value, on.value)])));
// how much each node contributes now, lit as it plays (activity.js), fading from the last readout's
const activity = shallowRef(new Map()), live = shallowRef(new Map());
let lastLive = null, lastAt = 0;
watch(readouts, () => {
  const at = performance.now();
  const now = playing.value, dt = lastAt ? (at - lastAt) / 1000 : 0;
  activity.value = graph.value ? activityOf(graph.value, now, lastLive, readouts.value, activity.value, dt, (n, l) => readoutOf(n, l, pipeline.value, on.value)) : new Map();
  live.value = graph.value && overlays.liveValues ? liveSockets(graph.value, now, lastLive, live.value, dt) : new Map();
  lastLive = now; lastAt = at;
});
// what pulses now, each by when it starts (ms, performance.now()), as the readouts change (pulse.js)
const PULSE_KEPT = 1500, pulses = shallowRef(new Map());
watch(readouts, (now, was) => {
  if (!graph.value?.machine || !was) return;
  const at = performance.now(), found = causes(graph.value, was, now); if (!found.size) return;
  pulses.value = new Map([...[...pulses.value].filter(([, t]) => at - t < PULSE_KEPT), ...[...found].map(([k, step]) => [k, at + step * STEP])]);
});

const dragged = computed(() => drag.area === props.area && drag.link && linkPathOf(drag.link));
const linkPathOf = ({ a, b }) => `M${a[0]},${a[1]} C${a[0] + Math.max(12, Math.abs(b[0] - a[0]) / 2)},${a[1]} ${b[0] - Math.max(12, Math.abs(b[0] - a[0]) / 2)},${b[1]} ${b[0]},${b[1]}`;
// a new layer being placed, drawn where the pointer is
const ghost = computed(() => {
  if (drag.area !== props.area || !drag.ghost) return null;
  const kind = layerKinds.get(drag.ghost.kind), types = kind.node ? [] : kind.stage === 'coefficients' ? ['coefficients'] : ['pose', 'contacts'];
  const sockets = types.map((t) => ({ id: t, type: t, label: kindLabel(t) }));
  const node = { key: 'ghost', kind: 'layer', layerKind: kind.kind, label: kindLabel(kind.kind), describe: kind.describe, part: kind.stage, inputs: sockets, outputs: sockets }, [w, h] = sizeOf(node, graph.value);
  return { node, box: { x: drag.ghost.at[0] - w / 2, y: drag.ghost.at[1] - HEADER / 2, w, h } };
});

const union = (list) => list.length && { x0: Math.min(...list.map((b) => b.x)), y0: Math.min(...list.map((b) => b.y)), x1: Math.max(...list.map((b) => b.x + b.w)), y1: Math.max(...list.map((b) => b.y + b.h)) };
const view = defineView2D(name, {
  zoomRange: [0.15, 3],
  corner: () => (legendShown() ? legendSize() : null),
  bounds: () => union([...frames.value.map((f) => f.box), ...boxes.value.values()]),
  selected: () => union((selection.character === graph.value?.id ? selection.selected : []).map((k) => boxes.value.get(k) ?? frames.value.find((f) => f.key === k)?.box).filter(Boolean)),
});
// (sockets draw their type's icon zoomed in)
provide('nodeZoom', computed(() => view.zoom));
// each graph framed whole when it shows: a character's, a group's on entering it
const shownKey = computed(() => selection.inside ?? id.value);
let framed = null;
watch([shownKey, width], () => { if (!el.value || !width.value || !graph.value || framed === shownKey.value) return; framed = shownKey.value; frame({ el: el.value, view }, view.bounds()); }, { immediate: true });
// (where the pointer last was over it, so a node the Add menu makes goes there)
const entry = { area: props.area, get el() { return el.value; }, view, graph: () => graph.value, boxes: () => boxes.value, pointer: null };
shown.set(props.area, entry);
// (the nodes selected are looked at only while a Node Editor shows them)
// (a word naming one of Aya's concepts opens its glossary card on a longer rest than a tooltip's, in place of it)
onMounted(() => termCards(el.value, { terms: '[data-term]', delay: 700, shown: () => { tip.value = null; } }));
onBeforeUnmount(() => { shown.delete(props.area); if (!shown.size) nodeView.selected = []; });
const grid = computed(() => ({ backgroundSize: `${GRID * view.zoom}px ${GRID * view.zoom}px`, backgroundPosition: `${view.x}px ${view.y}px` }));
</script>

<template>
  <div ref="el" :data-view2d="name" data-select="nodes" :data-node-editor="area" @pointermove="entry.pointer = [$event.clientX, $event.clientY]" @pointerover="hoverBus" class="bl-ui relative size-full select-none overflow-hidden bg-node-back [--row:18px]"
    :style="[grid, { backgroundImage: 'radial-gradient(circle, var(--node-grid) 1.1px, transparent 1.3px)' }]">
    <div v-if="graph" class="absolute top-0 left-0 origin-top-left" :style="{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }">
      <div v-for="f in frames" :key="f.key" :data-key="f.part ? undefined : f.key"
        :class="['absolute rounded-md border', f.part ? 'border-transparent bg-node-frame-part' : 'bg-node-frame', isSelected(f.key) ? 'border-node-selected' : f.skillset ? 'border-2 border-dashed border-(--node-skillset)' : 'border-foreground/10']"
        :style="{ left: `${f.box.x}px`, top: `${f.box.y}px`, width: `${f.box.w}px`, height: `${f.box.h}px`, ...(f.colour && { background: `color-mix(in srgb, ${f.colour} 22%, transparent)` }) }">
        <span v-tip="{ label: f.label, description: f.describe ?? 'A frame: drag it to move its nodes' }" class="inline-block max-w-full truncate px-2 pt-1 text-[13px] font-medium text-foreground/55" :style="f.colour && { color: `color-mix(in srgb, ${f.colour}, white 55%)` }">{{ f.label }}</span>
        <button v-if="f.fold" v-tip="{ command: 'node.fold_toggle', label: 'Fold', description: 'Fold the frame to one node, as a node group: Tab enters it' }" type="button" data-fold data-region="buttons"
          class="absolute top-1 right-1 grid size-5 place-items-center rounded-field text-foreground/55 hover:bg-black/25" @click="run('node.fold_toggle', { character: graph.id, fold: f.fold }).catch(() => {})"><FoldHorizontal class="size-3.5" /></button>
      </div>
      <NodeWires :graph :boxes :playing :readouts :pulses :activity :span="width / view.zoom" :area :zoom="view.zoom" />
      <GraphNode v-for="[key, node] in graph.nodes" :key="key" :node :box="boxes.get(key)" :graph :selected="isSelected(key)" :style="isSelected(key) ? { zIndex: 1 } : undefined" :active="selection.character === graph.id && selection.active === key" :watched="!!selection.watches[key]"
        :readout="readouts.get(key)" :activity="activity.get(key) ?? 0" :pulses :live />
      <GraphNode v-if="ghost" :node="ghost.node" :box="ghost.box" :graph ghost />
      <svg v-if="dragged" class="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1">
        <g fill="none" stroke-linecap="round">
          <path :d="dragged" stroke="var(--node-link-outline)" stroke-width="4" />
          <path :d="dragged" :stroke="drag.link.refused ? 'var(--fail)' : colourOf(drag.link.type)" stroke-width="2" :stroke-dasharray="drag.link.refused ? '6 4' : undefined" />
        </g>
      </svg>
      <div v-if="dragged && drag.link.refused" class="absolute whitespace-nowrap rounded-widget bg-tooltip px-2 py-1 text-[11px] text-tooltip-foreground shadow"
        :style="{ left: `${drag.link.at[0] + 14}px`, top: `${drag.link.at[1] + 10}px`, transform: `scale(${1 / view.zoom})`, transformOrigin: 'top left' }">{{ drag.link.refused }}</div>
    </div>
    <p v-else class="m-0 grid size-full place-content-center text-center text-label">No Character yet: make one in the top bar's character picker, or with character.new.</p>
    <NodeMinimap v-if="graph" :graph :boxes :view :width :height :style="legendShown() && { marginBottom: `${legendSize()[1]}px` }" />
    <NodeLegend v-if="legendShown()" />
  </div>
</template>
