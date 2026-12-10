<script setup>
// The Clip editor, drawn as the Timeline is: a ruler to scrub on, a row per track with its strips, and under a strip
// unfolded its own Clip's rows, indented and in this Clip's time. A strip's colour says what its Clip is made of (data,
// basic, composite); one following a Clip by key has a link mark and a dashed rim, a baked one a stripe; an additive one
// starts with +. Double click folds a composite strip, Tab enters it, drag moves a strip, a drag on its end resizes it.
// A strip shows the markers of the Clip it plays; the Clip's own lie in the marker band at the bottom (marker-band.js),
// and the time selection shades what lies outside it (span.js).
import { computed, onMounted, onUnmounted, ref, useTemplateRef } from 'vue';
import { ChevronDown, ChevronRight, Link2, Layers, Box } from '@lucide/vue';
import { state } from '@/aya.js';
import { tip, vTip } from '@/ui/panels/tooltip.js';
import { token, useCanvas } from '@/timeline/canvas.js';
import { clock, tickLabel, tickStep, ticks } from '@/timeline/ruler.js';
import { clipEditor, clipView, describeItem, itemAt, pxAt, rows, rulerPx, shownAt, shownClip, shownLength, timeAtPx } from './editor.js';
import { drawWarpBadge, warpKeys } from './time-warp.ui.js';
import { clipHits } from './hits.js';
import { drawReach, reaching } from './proportional.js';
import { shapeOf } from './graph.js';
import { keyMarks } from './pose-mode.js';
import { drawSpan, drawSpanRuler } from './span.js';
import SpanEdges from './SpanEdges.vue';
import { BAND, colourOf, hoverBand, leaveBand, drawMarkers, markerEdit, placedMarkers } from './marker-band.js';

defineProps({ area: { type: String, required: true } });
const TICK_GAP = 64, LABEL_GAP = 24, EDGE = 5, KEY = 4, TIP_DELAY = 500, INDENT = 12, FILL = { data: '--strip', basic: '--strip', composite: '--strip-move' };

const canvas = useTemplateRef('canvas'), ruler = useTemplateRef('ruler'), channels = useTemplateRef('channels');
const geometry = () => ({ top: ruler.value?.offsetHeight ?? 20, row: channels.value?.querySelector('[data-row]')?.offsetHeight ?? 20 });

function drawItem(ctx, i, y, row, depth) {
  const x = pxAt(i.start), w = Math.max(2, pxAt(i.end) - x), h = row - 4 - Math.min(depth, 3);
  ctx.globalAlpha = i.muted ? 0.35 : 0.55 + 0.45 * (i.weight ?? 1);
  ctx.fillStyle = token(i.missing || i.recording ? '--fail' : FILL[i.shape.kind]); ctx.beginPath(); ctx.roundRect(x, y + 2, w, h, 2); ctx.fill(); ctx.globalAlpha = 1;
  if (i.shape.baked) { ctx.save(); ctx.clip(); ctx.strokeStyle = token('--outline'); ctx.lineWidth = 1; for (let s = x - h; s < x + w; s += 6) { ctx.beginPath(); ctx.moveTo(s, y + 2 + h); ctx.lineTo(s + h, y + 2); ctx.stroke(); } ctx.restore(); }
  if (i.linked) { ctx.setLineDash([3, 2]); ctx.strokeStyle = token('--text-hi'); ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x + 0.5, y + 2.5, w - 1, h - 1, 2); ctx.stroke(); ctx.setLineDash([]); }
  if (edge.value?.path === i.path) { const ex = edge.value.side === 'start' ? x : x + w - 3; ctx.fillStyle = token('--text-hi'); ctx.beginPath(); ctx.roundRect(ex, y + 3, 3, h - 2, 1.5); ctx.fill(); }
  if (i.path === clipEditor.selected) { ctx.strokeStyle = token('--select'); ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(x + 1, y + 3, w - 2, h - 2, 2); ctx.stroke(); }
  drawStripMarkers(ctx, i, y + 2, h);
  for (let k = 1; k < i.repeat; k++) { const rx = x + (w * k) / i.repeat; ctx.fillStyle = token('--outline'); ctx.fillRect(rx, y + 4, 1, h - 4); }
  if (w < LABEL_GAP) return;
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w - 2, row); ctx.clip(); ctx.fillStyle = token('--foreground');
  const mark = `${i.composite ? (i.open ? '▾ ' : '▸ ') : ''}${i.mode === 'add' ? '+ ' : ''}${i.linked ? '⛓ ' : ''}`;
  ctx.fillText(`${mark}${i.label}`, Math.max(x, 0) + 4, y + row / 2); ctx.restore();
}

// the markers of a strip's Clip, in its time: a tick each, a range's span shaded
function drawStripMarkers(ctx, i, y, h) {
  for (const m of i.markers ?? []) {
    const x = Math.round(pxAt(m.at)) + 0.5; if (x < pxAt(i.start) || x > pxAt(i.end)) continue;
    ctx.fillStyle = ctx.strokeStyle = colourOf(m.marker);
    if (m.end !== undefined) { ctx.globalAlpha = 0.25; ctx.fillRect(x, y, Math.min(pxAt(m.end), pxAt(i.end)) - x, h); }
    ctx.globalAlpha = 0.9; ctx.setLineDash(m.marker.source === 'computed' ? [2, 2] : []); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + h); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.lineTo(x + 3, y); ctx.lineTo(x, y + 4); ctx.fill(); ctx.globalAlpha = 1;
  }
}

function draw(ctx, { width, height }) {
  const { top, row } = geometry(), step = tickStep(clipView.zoom, TICK_GAP), t0 = timeAtPx(0), t1 = timeAtPx(width);
  ctx.fillStyle = token('--view-back'); ctx.fillRect(0, top, width, height - top);
  ctx.fillStyle = token('--region'); ctx.fillRect(pxAt(0), top, pxAt(shownLength.value) - pxAt(0), height - top);
  // (the ruler's seconds: played ones with Warped Time on)
  const T0 = -clipView.x / clipView.zoom, T1 = (width - clipView.x) / clipView.zoom;
  ctx.fillStyle = token('--view-grid'); for (const T of ticks(T0, T1, step)) ctx.fillRect(Math.round(rulerPx(T)), top, 1, height - top);
  rows.value.forEach((r, k) => {
    const y = top + k * row;
    ctx.fillStyle = token('--outline'); ctx.fillRect(0, y + row - 1, width, 1);
    if (r.window) { ctx.globalAlpha = 0.25; ctx.fillStyle = token('--window'); ctx.fillRect(0, y, pxAt(r.window[0]), row); ctx.fillRect(pxAt(r.window[1]), y, width, row); ctx.globalAlpha = 1; }
    for (const i of r.items) if (i.end >= t0 && i.start <= t1) drawItem(ctx, i, y, row, r.depth);
  });
  drawSpan(ctx, { pxAt, width, height, top });
  drawMarkers(ctx, { pxAt, width, height, top });
  ctx.fillStyle = token('--header'); ctx.fillRect(0, 0, width, top); ctx.fillStyle = token('--muted-foreground'); ctx.textAlign = 'left';
  for (const T of ticks(T0, T1, step)) { const x = Math.round(rulerPx(T)) + 0.5; ctx.fillRect(x, 0, 1, top); ctx.fillText(tickLabel(T, step), x + 3, top / 2 - 1); }
  drawSpanRuler(ctx, { pxAt, top });
  drawWarpBadge(ctx, width, top);
  drawReach(ctx, { pxAt, timeAtPx }, clipEditor.path, top);
  ctx.fillStyle = token('--playhead'); ctx.fillRect(Math.round(pxAt(clipEditor.time)) - 1, top, 2, height - top);
  for (const k of keyMarks.value) drawKey(ctx, pxAt(k.at), top - KEY - 1, k);
}
// a key's diamond on the ruler: lit when a selected bone has a key there, filled under the playhead
function drawKey(ctx, x, y, { lit, here }) {
  ctx.beginPath(); ctx.moveTo(x, y - KEY); ctx.lineTo(x + KEY, y); ctx.lineTo(x, y + KEY); ctx.lineTo(x - KEY, y); ctx.closePath();
  ctx.fillStyle = token(here ? '--text-hi' : lit ? '--select' : '--header'); ctx.fill();
  ctx.strokeStyle = token(lit ? '--select' : '--muted-foreground'); ctx.lineWidth = here ? 2 : 1; ctx.stroke();
}
useCanvas(canvas, draw, () => [clipEditor.warped, warpKeys(), clipEditor.span, edge.value, rows.value, placedMarkers.value, markerEdit.selected, markerEdit.hover, markerEdit.lines, clipEditor.time, clipEditor.selected, clipView.x, clipView.zoom, shownLength.value, reaching.span, reaching.weight, keyMarks.value]);

// the row and item at a client point
function at(cx, cy) {
  const r = canvas.value.getBoundingClientRect(), { top, row } = geometry(), k = Math.floor((cy - r.top - top) / row), shownRow = cy - r.top >= top ? rows.value[k] : null;
  const t = timeAtPx(cx - r.left), x = cx - r.left;
  // (a strip of the Clip shown, its end under the pointer: one to drag)
  const ends = shownRow && !shownRow.depth ? shownRow.items.filter((i) => i.path.startsWith(`${clipEditor.path}.tracks`)) : [];
  const near = ends.flatMap((i) => [['start', i], ['end', i]]).map(([side, i]) => ({ side, item: i, d: Math.abs(pxAt(i[side]) - x) })).filter((e) => e.d <= EDGE).sort((a, b) => a.d - b.d)[0];
  return { row: shownRow, item: near?.item ?? itemAt(shownRow, t), edge: near?.side ?? null, time: t };
}
onMounted(() => { clipHits(canvas.value, at); clipEditor.shown++; });
onUnmounted(() => { clipEditor.shown--; });

let hovered = null, timer = 0;
// the strip end under the pointer, lit with a resize cursor
const edge = ref(null);
function hover(e) {
  const { item, edge: side } = at(e.clientX, e.clientY);
  edge.value = side && !e.buttons ? { path: item.path, side } : e.buttons ? edge.value : null;
  if (item === hovered) return;
  hovered = item; clearTimeout(timer); tip.value = null;
  if (!item || e.buttons) return;
  timer = setTimeout(() => { tip.value = { label: item.label, description: `${describeItem(item)} · ${clock(item.start)} to ${clock(item.end)}`, rect: { left: e.clientX, right: e.clientX, top: e.clientY - 8, bottom: e.clientY + 8, width: 0, height: 16 } }; }, TIP_DELAY);
}
const leave = () => { edge.value = null; hovered = null; clearTimeout(timer); tip.value = null; };

const playheadAt = computed(() => `${pxAt(clipEditor.time)}px`);
// what the shown Clip is made of, for the rows' head
const shape = computed(() => shownClip.value && shapeOf(shownClip.value));
</script>

<template>
  <div class="bl-ui grid size-full grid-cols-[var(--channels)_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] bg-region text-ui-sm select-none [--channels:11rem]">
    <div class="flex h-header items-center gap-1 border-b border-outline bg-region-side px-2" data-clip-shape>
      <template v-if="shape">
        <component :is="shape.kind === 'composite' ? Layers : Box" class="size-3.5 text-muted-foreground" />
        <span class="text-foreground">{{ shape.kind === 'composite' ? 'Composite' : 'Basic' }}</span>
        <span v-if="shape.references.length" v-tip="{ label: 'Follows', description: shape.references.join(', ') }" class="flex items-center gap-0.5 text-muted-foreground"><Link2 class="size-3" />{{ shape.references.length }}</span>
        <span v-if="shape.baked" class="text-muted-foreground">Baked</span>
      </template>
    </div>
    <div class="relative col-start-2 row-span-2 row-start-1 overflow-hidden">
      <canvas ref="canvas" data-view2d="clip-time" data-keymap="Clip Body" data-clip-strips class="absolute inset-0 size-full" :class="edge && 'cursor-ew-resize'" @pointermove="hover" @pointerleave="leave"></canvas>
      <div ref="ruler" data-view2d="clip-time" data-keymap="Clip Scrub" class="absolute inset-x-0 top-0 h-header cursor-ew-resize touch-none"></div>
      <div v-if="shownClip" data-view2d="clip-time" data-keymap="Markers" data-marker-band @pointermove="hoverBand" @pointerleave="leaveBand" class="absolute inset-x-0 bottom-0 touch-none" :style="{ height: `${BAND}px` }"></div>
      <SpanEdges />
      <div v-if="shownClip" data-view2d="clip-time" data-keymap="Clip Scrub" class="absolute top-0 flex h-header -translate-x-1/2 cursor-ew-resize touch-none items-center rounded-widget bg-playhead px-1 text-text-hi tabular-nums" :style="{ left: playheadAt }">{{ clock(shownAt(clipEditor.time)) }}</div>
    </div>
    <div ref="channels" class="overflow-hidden bg-region-side">
      <div v-for="r in rows" :key="r.key" data-row class="flex h-row items-center gap-1 border-b border-outline pr-2" :style="{ paddingLeft: `${8 + r.depth * INDENT}px` }">
        <button v-if="r.folds" v-tip="{ command: 'clip.fold', input: { path: r.folds }, label: 'Fold' }" type="button" class="grid size-4 place-items-center rounded-widget hover:bg-widget" data-fold @click="clipEditor.open[r.folds] = false"><ChevronDown class="size-3" /></button>
        <ChevronRight v-else-if="r.depth" class="size-3 opacity-0" />
        <span class="min-w-0 flex-1 truncate" :class="r.muted ? 'text-muted-foreground line-through' : 'text-foreground'">{{ r.label }}</span>
        <span class="text-muted-foreground tabular-nums">{{ r.items.length }}</span>
      </div>
      <p v-if="!shownClip" class="m-0 p-2 text-muted-foreground">A new Clip: record into it, or add or drop strips here. It is kept, in mine/, once something is added; the header opens another.</p>
      <p v-else-if="!rows.length" class="m-0 p-2 text-muted-foreground">No strips yet: add a Clip from the header.</p>
    </div>
  </div>
</template>
