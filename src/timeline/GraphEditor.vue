<script setup>
// The Graph Editor, as Blender's: each check on (chosen in the header) drawn as a series over time on the Timeline's own
// time axis, playhead and range, in a lane of its own or overlaid (each against its limit). A check's limit is a dashed
// line and the frames past it are marked; it shows the branch shown on the Timeline. Its channels
// give each check's value at the playhead. A click near a peak moves the playhead onto it; a drag scrubs. In Clip mode
// it shows the Clip editor's Clip as curves to edit instead (ClipGraph.vue).
import { computed, useTemplateRef, watch } from 'vue';
import { checks } from '@/checks/registry.js';
import { token, useCanvas } from './canvas.js';
import { enabled } from './checks.js';
import { shownHistory, timeline } from './live.js';
import { graph, lanesAt } from './graph.js';
import ClipGraph from '@/clips/ClipGraph.vue';
import { pxAt, shownSpan, timeView, follow } from './view.js';
import { tickLabel, tickStep, ticks } from './ruler.js';

defineProps({ area: { type: String, required: true } });
const TICK_GAP = 64, PAD = 4, PAST = 0.18, LABEL = 7;

const canvas = useTemplateRef('canvas'), ruler = useTemplateRef('ruler');
const series = computed(() => (timeline.version, enabled().map((c, k) => ({ ...c, colour: `--series-${(k % 8) + 1}` }))));
const valueAt = (id) => { const h = shownHistory(); if (!h?.count) return NaN; const s = h.frameAt(timeline.time); return h.value(id, s); };
const shownValue = (c) => { const v = valueAt(c.id); return Number.isFinite(v) ? `${v.toFixed(2)} ${c.unit}` : '–'; };
const past = (c) => c.limit !== null && valueAt(c.id) > c.limit;

// the frames from s0 to s1 as one polyline, min and max kept per pixel column so thousands of frames draw as few
function trace(ctx, h, id, s0, s1, y) {
  let column = null, low = 0, high = 0, started = false;
  const flush = () => { if (column === null) return; ctx[started ? 'lineTo' : 'moveTo'](column, y(low)); if (high !== low) ctx.lineTo(column, y(high)); started = true; };
  for (let s = s0; s <= s1; s++) {
    const v = h.value(id, s); if (!Number.isFinite(v)) { flush(); column = null; started = false; continue; }
    const x = Math.round(pxAt(h.time(s)));
    if (x === column) { low = Math.min(low, v); high = Math.max(high, v); continue; }
    flush(); column = x; low = high = v;
  }
  flush();
}

// the frames past a limit as bands behind the series
function pastBands(ctx, h, id, limit, s0, s1, top, height) {
  let from = null;
  for (let s = s0; s <= s1 + 1; s++) {
    const over = s <= s1 && h.value(id, s) > limit;
    if (over && from === null) from = pxAt(h.time(s) - h.step(s));
    if (!over && from !== null) { ctx.fillRect(from, top, Math.max(1, pxAt(h.time(s - 1)) - from), height); from = null; }
  }
}

function drawLane(ctx, h, c, { top, height, width, scale }) {
  const { t0, t1 } = shownSpan(width), s0 = Math.max(h.first, h.frameAt(t0) - 1), s1 = Math.min(h.end - 1, h.frameAt(t1) + 1), y = (v) => top + height - PAD - (v / scale(c)) * (height - 2 * PAD);
  if (c.limit !== null) {
    ctx.fillStyle = token('--fail'); ctx.globalAlpha = PAST; pastBands(ctx, h, c.id, c.limit, s0, s1, top, height); ctx.globalAlpha = 1;
    ctx.strokeStyle = token('--fail'); ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(0, Math.round(y(c.limit)) + 0.5); ctx.lineTo(width, Math.round(y(c.limit)) + 0.5); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = token('--fail'); ctx.textAlign = 'right'; ctx.fillText(`${c.limit} ${c.unit}`, width - PAD, y(c.limit) - LABEL);
  }
  if (graph.layout === 'lanes') { ctx.fillStyle = token('--muted-foreground'); ctx.textAlign = 'left'; ctx.fillText(`${+scale(c).toPrecision(2)} ${c.unit}`, PAD, top + LABEL + PAD); }
  ctx.strokeStyle = token(c.colour); ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
  ctx.beginPath(); trace(ctx, h, c.id, s0, s1, y); ctx.stroke();
  ctx.lineWidth = 1;
}

function draw(ctx, { width, height }) {
  const h = shownHistory(), top = ruler.value?.offsetHeight ?? 0, step = tickStep(timeView.zoom, TICK_GAP), span = shownSpan(width);
  follow(width);
  ctx.fillStyle = token('--view-back'); ctx.fillRect(0, top, width, height - top);
  ctx.fillStyle = token('--view-grid');
  for (const t of ticks(span.t0, span.t1, step)) ctx.fillRect(Math.round(pxAt(t)), top, 1, height - top);
  const lanes = lanesAt(series.value, top, height);
  lanes.forEach((lane, k) => {
    ctx.fillStyle = token(k % 2 ? '--view-back' : '--region'); ctx.globalAlpha = 0.5; ctx.fillRect(0, lane.top, width, lane.height); ctx.globalAlpha = 1;
    if (h?.count) for (const c of lane.series) drawLane(ctx, h, c, { ...lane, width });
  });
  ctx.fillStyle = token('--header'); ctx.fillRect(0, 0, width, top);
  ctx.fillStyle = token('--muted-foreground'); ctx.textAlign = 'left';
  for (const t of ticks(span.t0, span.t1, step)) { const x = Math.round(pxAt(t)) + 0.5; ctx.fillRect(x, 0, 1, top); ctx.fillText(tickLabel(t, step), x + 3, top / 2 - 1); }
  if (timeline.range) {
    const a = pxAt(timeline.range.from), b = pxAt(timeline.range.to);
    ctx.globalAlpha = 0.55; ctx.fillStyle = token('--window'); ctx.fillRect(0, 0, a, height); ctx.fillRect(b, 0, width - b, height); ctx.globalAlpha = 1;
    ctx.fillStyle = token('--select'); ctx.fillRect(a - 1, 0, 2, height); ctx.fillRect(b - 1, 0, 2, height);
  }
  if (h?.count) { ctx.fillStyle = token('--playhead'); ctx.fillRect(Math.round(pxAt(timeline.time)) - 1, 0, 2, height); }
}
useCanvas(canvas, draw, () => [timeline.version, timeline.time, timeView.x, timeView.zoom, timeline.range, graph.layout, series.value.map((c) => [c.id, c.limit])]);
watch(canvas, (el) => { if (el) el.lanes = () => lanesAt(series.value, ruler.value?.offsetHeight ?? 0, el.clientHeight); }, { immediate: true });
const lanes = computed(() => lanesAt(series.value, 0, 1));
</script>

<template>
  <ClipGraph v-if="graph.mode === 'clip'" />
  <div v-else class="bl-ui grid size-full grid-cols-[var(--channels)_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] bg-region text-ui-sm select-none [--channels:9rem]">
    <div class="h-header border-b border-outline bg-region-side"></div>
    <div class="relative col-start-2 row-span-2 row-start-1 overflow-hidden">
      <canvas ref="canvas" data-view2d="time" data-keymap="Graph Body" data-graph class="absolute inset-0 size-full"></canvas>
      <div ref="ruler" data-view2d="time" data-keymap="Time Scrub" class="absolute inset-x-0 top-0 h-header cursor-ew-resize touch-none"></div>
    </div>
    <div class="flex min-h-0 flex-col bg-region-side">
      <div v-for="lane in lanes" :key="lane.key" class="flex min-h-0 flex-1 flex-col justify-center gap-0.5 border-b border-outline px-2">
        <div v-for="c in lane.series" :key="c.id" class="flex items-center gap-1.5" :title="checks.get(c.id)?.describe">
          <span class="size-2 shrink-0 rounded-full" :style="{ background: `var(${c.colour})` }"></span>
          <span class="min-w-0 flex-1 truncate text-foreground">{{ c.label }}</span>
          <span :class="['tabular-nums', past(c) ? 'text-fail' : 'text-muted-foreground']">{{ shownValue(c) }}</span>
        </div>
      </div>
      <p v-if="!series.length" class="m-0 p-2 text-muted-foreground">Turn checks on in the header to draw them here.</p>
    </div>
  </div>
</template>
