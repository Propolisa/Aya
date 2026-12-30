<script setup>
// The Timeline, as Blender's: a ruler to scrub on, under it the history's branches, a lane each off its parent at the
// frame it forked (play resumed from a frame scrubbed back to), and under them the clips the branch shown played as
// strips, a track per dataset. A drag on the ruler or the branches scrubs, onto the branch under the pointer; with the
// header's Select tool, or Ctrl held, it chooses a range along the chain joining its ends, lit on their lanes, and either
// edge of the range drags that end. The chain of the branch shown is lit; the playhead's circle sits on the branch of the
// frame shown. Outside the range is shaded; a marked moment (a watched scenario's problem) is a line with a flag on
// the ruler, its tooltip naming it. The markers of the Clips played show where they were passed, in the marker band.
// One canvas draws it all, on the time axis the Graph Editor shares; a strip's tooltip tells what the match saw, a
// double click opens its clip. Each branch has a tone, its lane's swatch and bar, as its Character has when compared; a
// compared branch's lane has an x to stop comparing it, any other a + to compare it.
// Where a 3D Viewport shows the Cloth Lab, it scrubs the Lab instead (geometry/LabTimeline.vue).
import { computed, onMounted, useTemplateRef } from 'vue';
import { Plus, X } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { LABEL } from '@/motions/clips.js';
import { tip, vTip } from '@/ui/panels/tooltip.js';
import { token, useCanvas } from './canvas.js';
import { branchLabel, comparedIds, laneOrder, shownHistory, shownTreeNow, timeline, toneOf } from './live.js';
import { clipOf, stripHits, strips } from './strips.js';
import { branchHits, follow, pxAt, shownSpan, timeView } from './view.js';
import { clock, tickLabel, tickStep, ticks } from './ruler.js';
import { drawMarkers, historyMarkers } from '@/clips/marker-band.js';
import LabTimeline from '@/geometry/LabTimeline.vue';
import { labViews } from '@/geometry/lab-view.js';

defineProps({ area: { type: String, required: true } });
const TICK_GAP = 64, LABEL_GAP = 28, TIP_DELAY = 500, FLAG = 5, BAR = 4, BEND = 6, KNOT = 2.5;

const tracks = computed(() => Object.entries(Object.groupBy(strips.value, (s) => s.set ?? 'other')).map(([set, items]) => ({ set, label: LABEL[set] ?? set, items })));
// the branches as lanes, each under its parent and older siblings (a depth-first walk); changes only when they do
const laneKey = computed(() => (timeline.version, laneOrder().join(' ')));
const lanes = computed(() => (laneKey.value ? laneKey.value.split(' ').map(Number) : []));
const compared = computed(() => (timeline.version, new Set(comparedIds())));
const attempt = (name, input) => run(name, input).catch(() => {});

const canvas = useTemplateRef('canvas'), ruler = useTemplateRef('ruler'), channels = useTemplateRef('channels'), lanesEl = useTemplateRef('lanesEl');
const geometry = () => {
  const top = ruler.value?.offsetHeight ?? 0, row = channels.value?.querySelector('[data-lane]')?.offsetHeight ?? ruler.value?.offsetHeight ?? 20;
  return { top, row, tracksTop: top + lanes.value.length * row };
};
// (measured once a draw, as reading the layout costs a reflow)
let measured = null;
const laneY = (id, { top, row } = measured ?? geometry()) => top + Math.max(0, lanes.value.indexOf(id)) * row + row / 2;
const endOf = (list, i, head) => list[i + 1]?.start ?? head;

function drawRuler(ctx, width, top, h, step) {
  ctx.fillStyle = token('--header'); ctx.fillRect(0, 0, width, top);
  const { t0, t1 } = shownSpan(width);
  ctx.fillStyle = token('--muted-foreground'); ctx.textAlign = 'left';
  for (const t of ticks(t0, t1, step)) { const x = Math.round(pxAt(t)) + 0.5; ctx.fillRect(x, 0, 1, top); ctx.fillText(tickLabel(t, step), x + 3, top / 2 - 1); }
  if (h?.count && timeline.taking) { ctx.globalAlpha = 0.35; ctx.fillStyle = token('--fail'); ctx.fillRect(pxAt(timeline.taking.from), 0, pxAt(h.head()) - pxAt(timeline.taking.from), top); ctx.globalAlpha = 1; }
}

// a chain's frames from s0 to s1 lit on their lanes, a bar of `size` px on each branch it runs through
function lightChain(ctx, h, size, s0 = h.first, s1 = h.end - 1) {
  for (const g of h.segments()) {
    const a = Math.max(g.s0, s0), b = Math.min(g.s1, s1); if (b < a) continue;
    const x = pxAt(h.time(a) - h.step(a));
    ctx.beginPath(); ctx.roundRect(x, laneY(g.id) - size / 2, Math.max(2, pxAt(h.time(b)) - x), size, size / 2); ctx.fill();
  }
}

function drawBranches(ctx, width, top, row) {
  const tree = shownTreeNow(), h = shownHistory(); if (!tree || !h) return;
  const list = tree.branches(), by = new Map(list.map((b) => [b.id, b]));
  ctx.fillStyle = token('--outline');
  lanes.value.forEach((_, k) => ctx.fillRect(0, top + (k + 1) * row - 1, width, 1));
  if (timeline.range) {
    const r = timeline.range, chain = tree.path(r.branch);
    if (chain?.count) { ctx.fillStyle = token('--select-soft'); lightChain(ctx, chain, row - 4, chain.frameAt(r.from) + 1, chain.frameAt(r.to)); }
  }
  // (the chain shown: a rim around its branches' bars)
  ctx.fillStyle = token('--branch-shown');
  if (h.count) lightChain(ctx, h, BAR + 4);
  ctx.strokeStyle = token('--branch'); ctx.lineWidth = 2;
  for (const b of list) {
    ctx.fillStyle = token('--branch');
    const y = laneY(b.id), parent = by.get(b.parent);
    if (parent) {
      const x = pxAt(b.fork), yp = laneY(parent.id);
      ctx.beginPath(); ctx.moveTo(x, yp); ctx.lineTo(x, y - BEND); ctx.quadraticCurveTo(x, y, x + BEND, y); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, yp, KNOT, 0, 2 * Math.PI); ctx.fill();
    }
    ctx.fillStyle = token(toneOf(b.id)); ctx.globalAlpha = compared.value.has(b.id) || b.id === timeline.branch ? 1 : 0.5;
    if (b.frames) { const x = pxAt(b.from); ctx.beginPath(); ctx.roundRect(x, y - BAR / 2, Math.max(2, pxAt(b.to) - x), BAR, BAR / 2); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
}

function drawStrips(ctx, width, top, row, head) {
  const { t0, t1 } = shownSpan(width);
  tracks.value.forEach((track, k) => {
    const y = top + k * row;
    ctx.fillStyle = token('--outline'); ctx.fillRect(0, y + row - 1, width, 1);
    track.items.forEach((s, i) => {
      const end = endOf(track.items, i, head); if (end < t0 || s.start > t1) return;
      const x = pxAt(s.start), w = Math.max(2, pxAt(end) - x);
      ctx.fillStyle = token(s.kind ? '--strip-move' : '--strip'); ctx.globalAlpha = clipOf(s) ? 1 : 0.6;
      ctx.beginPath(); ctx.roundRect(x, y + 2, w, row - 4, 2); ctx.fill(); ctx.globalAlpha = 1;
      if (w < LABEL_GAP) return;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w - 2, row); ctx.clip();
      ctx.fillStyle = token('--foreground'); ctx.fillText(s.kind ? `${s.kind} · ${s.name}` : s.name, Math.max(x, 0) + 4, y + row / 2); ctx.restore();
    });
  });
}

function drawMarks(ctx, top, height) {
  ctx.fillStyle = token('--fail');
  for (const { t } of timeline.marks) {
    const x = Math.round(pxAt(t));
    ctx.globalAlpha = 0.6; ctx.fillRect(x, top, 1, height - top); ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.moveTo(x - FLAG, top - 2 * FLAG); ctx.lineTo(x + FLAG + 1, top - 2 * FLAG); ctx.lineTo(x + 0.5, top); ctx.fill();
  }
}

function draw(ctx, { width, height }) {
  measured = geometry();
  const h = shownHistory(), { top, row, tracksTop } = measured, step = tickStep(timeView.zoom, TICK_GAP), head = h?.head() ?? 0;
  follow(width);
  ctx.fillStyle = token('--view-back'); ctx.fillRect(0, top, width, height - top);
  if (h?.count) { const from = pxAt(h.time(h.first) - h.step(h.first)); ctx.fillStyle = token('--region'); ctx.fillRect(from, tracksTop, pxAt(head) - from, height - tracksTop); }
  ctx.fillStyle = token('--view-grid');
  for (const t of ticks(...Object.values(shownSpan(width)), step)) ctx.fillRect(Math.round(pxAt(t)), top, 1, height - top);
  drawBranches(ctx, width, top, row);
  drawStrips(ctx, width, tracksTop, row, head);
  // (the markers the Clips played passed, where they passed them)
  const passed = h?.count ? historyMarkers(h, state.value) : [];
  if (passed.length) drawMarkers(ctx, { pxAt, width, height, top, placed: passed });
  drawRuler(ctx, width, top, h, step);
  drawMarks(ctx, top, height);
  if (timeline.range) {
    const a = pxAt(timeline.range.from), b = pxAt(timeline.range.to);
    ctx.globalAlpha = 0.55; ctx.fillStyle = token('--window'); ctx.fillRect(0, 0, a, height); ctx.fillRect(b, 0, width - b, height); ctx.globalAlpha = 1;
    ctx.fillStyle = token('--select'); ctx.fillRect(a - 1, 0, 2, height); ctx.fillRect(b - 1, 0, 2, height);
  }
  if (h?.count) { ctx.fillStyle = token('--playhead'); ctx.fillRect(Math.round(pxAt(timeline.time)) - 1, top, 2, height - top); }
}
useCanvas(canvas, draw, () => [timeline.version, timeline.time, timeView.x, timeView.zoom, timeline.range, timeline.taking, strips.value.length, tracks.value.length, laneKey.value]);

// the branch at a client y on the lanes (the nearest lane above or below them)
function branchAt(cy) {
  const { top, row } = geometry(), r = canvas.value.getBoundingClientRect();
  return lanes.value[Math.min(lanes.value.length - 1, Math.max(0, Math.floor((cy - r.top - top) / row)))];
}

// the strip at a client point, for its tooltip and the double click that opens its clip
function stripAt(cx, cy) {
  const r = canvas.value.getBoundingClientRect(), { row, tracksTop } = geometry(), track = tracks.value[Math.floor((cy - r.top - tracksTop) / row)];
  if (!track || cy - r.top < tracksTop) return null;
  const t = (cx - r.left - timeView.x) / timeView.zoom, head = shownHistory()?.head() ?? 0;
  const i = track.items.findLastIndex((s) => s.start <= t);
  return i >= 0 && t <= endOf(track.items, i, head) ? track.items[i] : null;
}
onMounted(() => { stripHits(canvas.value, stripAt); branchHits(lanesEl.value, branchAt); });

const cm = (m) => Math.round(m * 100);
const describe = (s, end) => [s.kind ? `${s.kind} move` : 'gait', s.style, s.t != null && `entered at ${s.t.toFixed(1)} s of the clip`, s.cost != null && `match cost ${s.cost}`,
  s.ahead && `${s.ahead.kind ?? 'a box'} ahead, ${cm(s.ahead.height)} cm high, ${s.ahead.distance} m away`, `played ${clock(s.start)} to ${clock(end)}`,
  clipOf(s) ? 'double-click opens it' : 'not in the motion library'].filter(Boolean).join(' · ');
// the marked moment under a client point, within a flag's width
const markAt = (cx) => { const left = canvas.value.getBoundingClientRect().left; return timeline.marks.find((m) => Math.abs(pxAt(m.t) + left - cx) <= FLAG); };
let hovered = null, timer = 0;
function hover(e) {
  const s = stripAt(e.clientX, e.clientY) ?? markAt(e.clientX);
  if (s === hovered) return;
  hovered = s; clearTimeout(timer); tip.value = null;
  if (!s || e.buttons) return;
  timer = setTimeout(() => {
    const list = tracks.value.find((t) => t.items.includes(s))?.items ?? [], end = endOf(list, list.indexOf(s), shownHistory()?.head() ?? 0);
    tip.value = { label: s.label ?? s.name, description: s.label ? `at ${clock(s.t)}` : describe(s, end), rect: { left: e.clientX, right: e.clientX, top: e.clientY - 8, bottom: e.clientY + 8, width: 0, height: 16 } };
  }, TIP_DELAY);
}
const leave = () => { hovered = null; clearTimeout(timer); tip.value = null; };

const playheadAt = computed(() => `${pxAt(timeline.time)}px`);
// the range's edges, each a handle that drags its end along the chain
const rangeEdges = computed(() => (timeline.range ? ['from', 'to'] : []));
const EDGE_TIP = { command: 'timeline.range_set', description: 'Drag to move this end of the range, along the chain of branches it runs on' };
const shown = computed(() => (timeline.version, !!shownHistory()?.count));
// the playhead's circle: on the lane of the branch the frame shown is on
const marker = computed(() => {
  timeline.version;
  const h = shownHistory(); if (!h?.count) return null;
  const { row } = measured ?? geometry();
  return { left: playheadAt.value, top: `${laneY(h.owner(h.frameAt(timeline.time)).id, { top: 0, row })}px` };
});
</script>

<template>
  <LabTimeline v-if="labViews.size" />
  <div v-else class="bl-ui grid size-full grid-cols-[var(--channels)_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] bg-region text-ui-sm select-none [--channels:9rem]">
    <div class="h-header border-b border-outline bg-region-side"></div>
    <div class="relative col-start-2 row-span-2 row-start-1 overflow-hidden">
      <canvas ref="canvas" data-view2d="time" data-keymap="Time Body" data-strips class="absolute inset-0 size-full" @pointermove="hover" @pointerleave="leave"></canvas>
      <div ref="ruler" data-view2d="time" data-keymap="Time Scrub" class="absolute inset-x-0 top-0 h-header cursor-ew-resize touch-none"></div>
      <div ref="lanesEl" data-view2d="time" data-keymap="Time Branches" data-lanes class="absolute inset-x-0 top-header touch-none" :style="{ height: `calc(var(--row) * ${lanes.length})` }">
        <div v-for="edge in rangeEdges" :key="edge" v-tip="EDGE_TIP" data-view2d="time" data-keymap="Range Edge" :data-range-edge="edge"
          class="group absolute -top-header bottom-0 w-2 -translate-x-1/2 cursor-ew-resize touch-none" :style="{ left: `${pxAt(timeline.range[edge])}px` }">
          <span class="mx-auto block h-full w-1 bg-select opacity-0 group-hover:opacity-100" />
        </div>
        <div v-if="marker" data-view2d="time" data-keymap="Playhead" data-branch-marker class="absolute size-3 -translate-1/2 cursor-ew-resize rounded-full border-2 border-text-hi bg-playhead" :style="marker"></div>
      </div>
      <div v-if="shown" data-view2d="time" data-keymap="Playhead" class="absolute top-0 flex h-header -translate-x-1/2 cursor-ew-resize touch-none items-center rounded-widget bg-playhead px-1 text-text-hi tabular-nums" :style="{ left: playheadAt }">{{ clock(timeline.time) }}</div>
    </div>
    <div ref="channels" class="overflow-hidden bg-region-side">
      <div v-for="id in lanes" :key="`b${id}`" data-lane class="flex h-row items-center gap-1 border-b border-outline px-2" :class="id === timeline.branch && 'bg-selected'">
        <span class="size-2 shrink-0 rounded-full" :style="{ background: `var(${toneOf(id)})` }" data-tone></span>
        <span class="min-w-0 flex-1 truncate" :class="id === timeline.branch ? 'text-text-hi' : 'text-muted-foreground'">{{ branchLabel(id) }}</span>
        <button v-if="compared.has(id)" v-tip="{ command: 'timeline.compare_drop', input: { branch: id } }" type="button" class="grid size-4 place-items-center rounded-widget hover:bg-widget" data-compare-drop @click="attempt('timeline.compare_drop', { branch: id })"><X class="size-3" /></button>
        <button v-else v-tip="{ command: 'timeline.compare', input: { branches: [id, timeline.branch] }, label: 'Compare', description: 'Show this branch Character at the playhead beside the one shown' }" type="button" class="grid size-4 place-items-center rounded-widget text-muted-foreground hover:bg-widget" data-compare-add @click="attempt('timeline.compare', { branches: [id, timeline.branch] })"><Plus class="size-3" /></button>
      </div>
      <div v-for="track in tracks" :key="track.set" data-track class="flex h-row items-center gap-1 border-b border-outline px-2">
        <span class="min-w-0 flex-1 truncate text-foreground">{{ track.label }}</span><span class="text-muted-foreground tabular-nums">{{ track.items.length }}</span>
      </div>
      <p v-if="!tracks.length" class="m-0 p-2 text-muted-foreground">Move the character: what it plays is kept here, to scrub back to. Play on from an earlier frame and it branches.</p>
    </div>
  </div>
</template>
