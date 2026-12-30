<script setup>
// The links, each type read by its colour, weight and dash (types.js). While the Character plays or is scrubbed an event's
// wire flashes as it fires, a wire from a muted node or one out of its range is dimmed, and hovering a wire reads out what
// it carries. A wire longer than half the view is a named variable, set at its source and got where it is used (hover
// either to see it whole), as is one layout.js stubbed names (its graph marks it a variable, it passes over its lane, or it is read as the step before left it: ↺, dotted); Alt click a wire to switch. A wire between two nodes lit live is lit, one at a node that
// fires (a transition taken) flashes, and one leaving a node in progress (a cross-fade) shows how far along it is. A bus (graph.js bundled) is drawn thick with its count.
import { computed, ref, watch } from 'vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { sourceOf, wireKey } from './graph.js';
import { STUB, linkGeometries, wireName } from './layout.js';
import { SOCKETS, colourOf, socketColour } from './types.js';
import { drag } from './editor.js';

const props = defineProps({ graph: { type: Object, required: true }, boxes: { type: Map, required: true }, playing: Object, readouts: Map, pulses: Map, activity: Map, span: Number, area: String, zoom: Number });
const FLASH = 400, BUS = 5, LAST = '1.5 3';

// when each event last fired, by its name
const fired = new Map(), now = ref(0);
watch(() => props.playing, (p) => { now.value = performance.now(); for (const name of p?.fired ?? []) fired.set(name, now.value); });
// the joints as last read out, for which moved most since
let before = null, latest = null;
watch(() => props.playing?.joints, (j) => { before = latest; latest = j; });

// (a playing rule's wire drawn brighter)
const gives = (node, rule) => !!rule && (node.kind === 'rule' ? node.rule === rule : !!node.rules?.some((r) => r.on && r.id === rule));
const inserting = (l) => drag.area === props.area && drag.insert && l.from.node === drag.insert.from.node && l.to.node === drag.insert.to.node;
const middle = (points) => points[Math.floor(points.length / 2)];
// (each wire's route, worked out again only when the graph or its boxes change, never as it plays)
const routes = computed(() => linkGeometries(props.graph, props.boxes));
const wires = computed(() => {
  const g = props.graph, named = (g.full ?? g).character.ui?.wires ?? {}, layers = props.playing?.layers;
  return g.links.map((l, i) => {
    const from = g.nodes.get(l.from.node), def = from.outputs.find((s) => s.id === l.from.socket), type = def.type, source = sourceOf(g, l), geo = routes.value[i];
    const key = (g.prefix ?? '') + wireKey(l), long = Math.abs(geo.b[0] - geo.a[0]) > props.span / 2;
    const off = source.node?.muted || (layers && source.node?.runtimeKey && layers[source.node.runtimeKey] === 0);
    const firedAt = (link) => fired.get(sourceOf(g, link).name) ?? -Infinity;
    const ra = props.readouts?.get(l.from.node), rb = props.readouts?.get(l.to.node);
    return { i, l, key, type, colour: socketColour(def), source, geo, name: l.bus && !l.last ? def.items.map((s) => s.label).join(', ') : wireName(g, l), variable: !!l.last || (!l.bus && (named[key] ?? (long || geo.stub))), last: !!l.last, dim: !!off, hot: inserting(l), live: gives(from, props.playing?.move?.rule) || !!(ra?.on && rb?.on), glow: props.activity?.get(l.from.node) ?? 0,
      pulse: props.pulses?.get(wireKey(l)), flash: (type === 'events' && (l.bus ?? [l]).some((m) => now.value - firedAt(m) < FLASH)) || !!(ra?.flash || rb?.flash), progress: ra?.progress };
  });
});
// (a bus: the links between two nodes, as graph.js bundles them; one read as the step before left it a stub)
const buses = computed(() => wires.value.filter((w) => w.l.bus && !w.l.last).map((w) => ({ key: w.key, d: w.geo.d, at: middle(w.geo.points), type: w.type, flash: w.flash, names: w.name, count: w.l.bus.length })));
const shown = computed(() => wires.value.filter((w) => !w.l.bus || w.l.last));
const drawn = computed(() => shown.value.filter((w) => !w.variable || revealed.value === w.key));
const variables = computed(() => shown.value.filter((w) => w.variable));

// hovering: a wire read out, a variable drawn whole
const hovered = ref(null), revealed = ref(null), hoveredWire = computed(() => hovered.value && wires.value.find((w) => w.key === hovered.value.key));
const fixed = (v) => (typeof v === 'number' ? v.toFixed(3) : typeof v === 'boolean' ? (v ? 'on' : 'off') : Array.isArray(v) ? `(${v.map((x) => fixed(x)).join(', ')})` : String(v));
function mostMoved() {
  if (!before || !latest) return null;
  const rel = (j, i) => j[i].map((v, k) => v - j[0][k]), moved = latest.map((_, i) => (i ? Math.hypot(...rel(latest, i).map((v, k) => v - rel(before, i)[k])) : 0));
  const i = moved.indexOf(Math.max(...moved));
  return `${props.playing.names?.[i] ?? `joint ${i}`} moved most, ${(moved[i] * 100).toFixed(1)} cm`;
}
function readout(w) {
  const p = props.playing, what = `${w.name}: ${SOCKETS[w.type].label}`;
  if (!p) return `${what}. Play or scrub to read it`;
  if (w.dim) return `${what}, not flowing: its source is muted or out of its range`;
  if (w.type === 'events') return `${what}, ${fired.has(w.source.name) ? `last fired ${((now.value - fired.get(w.source.name)) / 1000).toFixed(1)} s ago` : 'not fired yet'}`;
  if (w.type === 'pose') return `${what}, ${mostMoved() ?? 'still'}`;
  const v = p.values?.[w.source.name];
  return `${v === undefined ? what : `${what} = ${fixed(v)}`}${w.last ? ', as the step before left it' : ''}`;
}
const LAST_STEP = { set: 'Set here, read by a node that runs before this one: it gets the value as the step before left it', get: 'Read here as the step before left it: its source runs after this node' };
// (a pulse starting at `t`, ms: its delay from now)
const delayOf = (t) => ({ animationDelay: `${Math.round(t - performance.now())}ms` });
const toggle = (e, w) => {
  if (!e.altKey) return;
  e.stopPropagation();
  run('node.wire_toggle', { character: (props.graph.full ?? props.graph).id, wire: w.key, variable: !w.variable }).catch(() => {});
};
</script>

<template>
  <svg class="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1">
    <g fill="none" stroke-linecap="round">
      <path v-for="w in drawn.filter((d) => d.glow > 0.05 && !d.dim)" :key="`g${w.key}`" :d="w.geo.d" stroke="var(--node-live)" :stroke-width="SOCKETS[w.type].weight + 2 + 2 * w.glow" :opacity="0.3 + 0.5 * w.glow" />
      <path v-for="w in drawn" :key="`o${w.key}`" :d="w.geo.d" stroke="var(--node-link-outline)" :stroke-width="SOCKETS[w.type].weight + (w.hot || w.live || w.flash ? 4 : 2)" :opacity="w.dim ? 0.4 : 1" />
      <path v-for="w in drawn" :key="w.key" :d="w.geo.d" :data-wire="w.key" :stroke="w.hot ? 'var(--node-active)' : w.flash ? 'white' : w.colour" :stroke-width="SOCKETS[w.type].weight + (w.hot || w.live || w.flash ? 2 : 0)"
        :stroke-dasharray="w.last ? LAST : SOCKETS[w.type].dash" :opacity="w.dim ? 0.3 : w.variable ? 0.6 : 0.9" />
      <path v-for="w in drawn.filter((d) => d.glow > 0.05 && !d.dim)" :key="`f${w.key}`" class="wire-flow" :d="w.geo.d" stroke="white" :stroke-width="1 / zoom" :stroke-dasharray="`${3 / zoom} ${21 / zoom}`" :style="{ '--flow': `${-24 / zoom}px` }" :opacity="0.25 * w.glow" />
      <path v-for="w in wires.filter((w) => w.pulse && !w.variable)" :key="`u${w.key}${w.pulse}`" data-wire-pulse class="wire-pulse" :d="w.geo.d" pathLength="1" stroke="white" stroke-width="4" stroke-dasharray="0.25 1"
        :style="delayOf(w.pulse)" />
      <circle v-for="w in drawn.filter((d) => d.progress !== undefined)" :key="`p${w.key}`" data-wire-progress r="4" fill="white" stroke="var(--node-link-outline)"
        :cx="w.geo.points[Math.round(w.progress * (w.geo.points.length - 1))][0]" :cy="w.geo.points[Math.round(w.progress * (w.geo.points.length - 1))][1]" />
      <template v-for="w in variables" :key="`v${w.key}`">
        <path v-for="d in [`M${w.geo.a[0]},${w.geo.a[1]} h${STUB}`, `M${w.geo.b[0] - STUB},${w.geo.b[1]} H${w.geo.b[0]}`]" :key="d" :d="d" :stroke="w.colour" :stroke-width="SOCKETS[w.type].weight"
          :stroke-dasharray="w.last ? LAST : SOCKETS[w.type].dash" :opacity="w.dim ? 0.3 : 0.9" />
      </template>
      <template v-for="b in buses" :key="`b${b.key}`">
        <path :d="b.d" stroke="var(--node-link-outline)" :stroke-width="BUS + 2" />
        <path :d="b.d" :stroke="b.flash ? 'white' : colourOf(b.type)" :stroke-width="BUS" :data-wire="`bus ${b.names}`" />
      </template>
      <!-- (the wires as they are hit by the pointer) -->
      <path v-for="w in shown" :key="`h${w.key}`" :d="w.variable && revealed !== w.key ? `M${w.geo.a[0]},${w.geo.a[1]} h${STUB} M${w.geo.b[0] - STUB},${w.geo.b[1]} H${w.geo.b[0]}` : w.geo.d"
        stroke="transparent" stroke-width="10" pointer-events="stroke" :data-wire-hit="w.key" :data-type="w.type"
        @pointerenter="hovered = { key: w.key, at: middle(w.geo.points) }" @pointerleave="hovered = null" @click="toggle($event, w)" />
    </g>
  </svg>
  <div v-for="w in variables" :key="`p${w.key}`" class="contents">
    <span v-for="end in ['set', 'get']" :key="end" :data-variable="`${end}|${w.key}`" :data-term="w.last ? 'last-step-wire' : undefined" data-region="buttons"
      v-tip="{ label: w.name, description: `${w.last ? LAST_STEP[end] : `A variable: ${end === 'set' ? 'set here, got where it is used' : 'got here, set at its source'}`}. Alt click to draw the wire` }"
      class="absolute -translate-y-1/2 cursor-default whitespace-nowrap rounded-full border px-1.5 text-[10px] leading-4 text-foreground/85" :class="[end === 'get' && '-translate-x-full', w.last && 'border-dotted text-foreground/60']"
      :style="{ left: `${end === 'set' ? w.geo.a[0] + STUB : w.geo.b[0] - STUB}px`, top: `${end === 'set' ? w.geo.a[1] : w.geo.b[1]}px`, borderColor: w.colour, background: w.flash ? 'white' : 'var(--node-back)', color: w.flash ? 'black' : undefined, opacity: w.dim ? 0.5 : 1 }"
      :data-flash="w.flash || undefined" @pointerenter="revealed = w.key" @pointerleave="revealed = null" @click="toggle($event, w)">{{ end === 'set' ? `${w.name} ${w.last ? '↺' : '▸'}` : `${w.last ? '↺' : '▸'} ${w.name}` }}<span v-if="w.pulse" :key="w.pulse" data-pulse class="node-pulse pointer-events-none absolute inset-0 rounded-full" :style="delayOf(w.pulse)"></span></span>
  </div>
  <span v-for="b in buses" :key="`n${b.key}`" v-tip="{ label: `${b.count} wires`, description: `${b.names}. Select either node, or hover its bus socket, to fan them out` }" data-region="buttons" :data-bus-count="b.count"
    class="absolute -translate-1/2 rounded-full border px-1.5 text-[10px] font-semibold leading-4 text-foreground" :style="{ left: `${b.at[0]}px`, top: `${b.at[1]}px`, borderColor: colourOf(b.type), background: 'var(--node-back)' }">{{ b.count }}</span>
  <div v-if="hoveredWire" class="pointer-events-none absolute whitespace-nowrap rounded-widget bg-tooltip px-2 py-1 text-[11px] text-tooltip-foreground shadow" data-wire-readout
    :style="{ left: `${hovered.at[0] + 10}px`, top: `${hovered.at[1] + 10}px`, transform: `scale(${1 / zoom})`, transformOrigin: 'top left' }">{{ readout(hoveredWire) }}</div>
</template>
