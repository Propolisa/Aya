<script setup>
// The Graph Editor's Clip mode, as Blender's Graph Editor (graph-keys.js holds what it shows and does; its keys are in
// graph-keys.commands.js): the channels listed by bone on the left, their curves overlaid on one value axis, keys as
// points with the selected ones' handles, the playhead, and while an edit reaches beyond the selection its span on the
// ruler in the weight colours. Its time axis is the Clip editor's; Ctrl wheel zooms the values, Shift wheel and the
// middle button pan them. N shows the F-Curve sidebar: the active key's frame, value, handles and interpolation.
import { computed, onBeforeUnmount, useTemplateRef } from 'vue';
import { ChevronDown, Clock, Eye, EyeOff, MoveDiagonal, Ruler } from '@lucide/vue';
import { openMenu } from '@/ui/menu.js';
import { run } from '@/aya.js';
import { token, useCanvas } from '@/timeline/canvas.js';
import { tickLabel, tickStep, ticks } from '@/timeline/ruler.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { clipEditor, clipView, pxAt, rulerPx, shownAt, timeAtPx } from './editor.js';
import WarpLane from './WarpLane.vue';
import { LANE, drawWarpBadge, laneKeys, warpEdit, warpKeys, warpLanes } from './time-warp.ui.js';
import { drawReach, reaching } from './proportional.js';
import { draft } from './library.js';
import { canvasOf } from './graph-keys.commands.js';
import './key-box.js';
import { channels, fpsShown, graphEdit, groups, keyBox, isSelected, keyId, parseKey, pickChannel, setActiveKey, shownChannels, shownValue, valueOf } from './graph-keys.js';
import { INTERPOLATIONS } from './fcurve.js';
import { componentChosen, shownComponents } from './motion-components.js';
import { drawSpan, drawSpanRuler } from './span.js';
import SpanEdges from './SpanEdges.vue';
import { BAND, drawMarkers, hoverBand, leaveBand, markerEdit, placedMarkers } from './marker-band.js';

const KEY = 3.5, HIT = 7, TICK_GAP = 64, VALUE_GAP = 40, PAD = 16;
const canvas = useTemplateRef('canvas'), ruler = useTemplateRef('ruler');
const attempt = (name, input) => run(name, input).catch(() => {});
// (the ruler's height, and where the curves start: below it and the Time Warp lane)
const rulerH = () => ruler.value?.offsetHeight ?? 0;
const top = () => rulerH() + LANE * warpLanes.value.length;
const rect = () => canvas.value?.getBoundingClientRect() ?? { left: 0, top: 0, width: 1, height: 1 };
// (a shown value's y in the canvas, and back)
const yAt = (n, height = rect().height) => top() + (height - top()) / 2 - (n - graphEdit.view.y) * graphEdit.view.zoom;
const nAt = (y, height = rect().height) => graphEdit.view.y + (top() + (height - top()) / 2 - y) / graphEdit.view.zoom;
// (the curve's value at a time, between its frames)
const sample = (c, t) => { const x = Math.max(0, Math.min(c.curve.length - 1, t * fpsShown())), f = Math.min(c.curve.length - 2, Math.floor(x)), u = x - f; return c.curve.length < 2 ? c.curve[0] : c.curve[f] * (1 - u) + c.curve[f + 1] * u; };
// (a value tick's label, to the step's decimals)
const valueLabel = (n, step) => String(+n.toFixed(Math.max(0, -Math.floor(Math.log10(step)))));
const handleEnd = (c, k, h) => [pxAt(k.t + k[h][0]), yAt(shownValue(c, k.v + k[h][1]))];
const handlesShown = (c, k) => isSelected(keyId(c.id, k.f)) || isSelected(keyId(c.id, k.f, '<')) || isSelected(keyId(c.id, k.f, '>'));

function draw(ctx, { width, height }) {
  const t0 = timeAtPx(0), t1 = timeAtPx(width), step = tickStep(clipView.zoom, TICK_GAP), h0 = top(), rh = rulerH();
  // (the ruler's seconds: played ones with Warped Time on)
  const T0 = -clipView.x / clipView.zoom, T1 = (width - clipView.x) / clipView.zoom;
  ctx.fillStyle = token('--view-back'); ctx.fillRect(0, h0, width, height - h0);
  ctx.fillStyle = token('--view-grid');
  for (const T of ticks(T0, T1, step)) ctx.fillRect(Math.round(rulerPx(T)), h0, 1, height - h0);
  const vstep = tickStep(graphEdit.view.zoom, VALUE_GAP), [n0, n1] = [nAt(height, height), nAt(h0, height)];
  ctx.textAlign = 'left';
  for (const n of ticks(n0, n1, vstep)) { const y = Math.round(yAt(n, height)); ctx.fillStyle = token(Math.abs(n) < 1e-9 ? '--outline' : '--view-grid'); ctx.fillRect(0, y, width, 1); ctx.fillStyle = token('--muted-foreground'); ctx.fillText(valueLabel(n, vstep), 3, y - 6); }
  for (const c of shownChannels.value) {
    const chosen = graphEdit.channels.includes(c.id), end = (c.curve.length - 1) / fpsShown();
    ctx.strokeStyle = token(c.colour); ctx.lineWidth = chosen ? 2 : 1.25; ctx.globalAlpha = chosen || !graphEdit.channels.length ? 1 : 0.6;
    ctx.beginPath();
    for (let x = Math.max(0, Math.floor(pxAt(0))), first = true; x <= Math.min(width, Math.ceil(pxAt(end))); x += 2, first = false) ctx[first ? 'moveTo' : 'lineTo'](x, yAt(shownValue(c, sample(c, timeAtPx(x))), height));
    ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = 1;
    for (const k of c.keys) {
      const x = pxAt(k.t), y = yAt(shownValue(c, k.v), height); if (x < -KEY || x > width + KEY) continue;
      if (handlesShown(c, k)) for (const [h, side] of [['l', '<'], ['r', '>']]) {
        const [hx, hy] = handleEnd(c, k, h); ctx.strokeStyle = token('--text-hi'); ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(hx, hy); ctx.stroke(); ctx.globalAlpha = 1;
        ctx.fillStyle = token(isSelected(keyId(c.id, k.f, side)) ? '--vertex-select' : '--text-hi'); ctx.beginPath(); ctx.arc(hx, hy, KEY - 1, 0, 2 * Math.PI); ctx.fill();
      }
      const id = keyId(c.id, k.f), on = isSelected(id);
      ctx.fillStyle = token(id === graphEdit.active ? '--text-hi' : on ? '--vertex-select' : '--view-back'); ctx.strokeStyle = token(on ? '--vertex-select' : '--muted-foreground');
      ctx.beginPath(); ctx.arc(x, y, KEY, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    }
  }
  drawKeyBox(ctx);
  drawSpan(ctx, { pxAt, width, height, top: h0 });
  drawMarkers(ctx, { pxAt, width, height, top: h0 });
  ctx.fillStyle = token('--header'); ctx.fillRect(0, 0, width, rh);
  ctx.fillStyle = token('--muted-foreground');
  for (const T of ticks(T0, T1, step)) { const x = Math.round(rulerPx(T)) + 0.5; ctx.fillRect(x, 0, 1, rh); ctx.fillText(tickLabel(T, step), x + 3, rh / 2 - 1); }
  drawSpanRuler(ctx, { pxAt, top: rh });
  drawWarpBadge(ctx, width, rh);
  drawReach(ctx, { pxAt, timeAtPx }, clipEditor.path, h0, height - h0);
  ctx.fillStyle = token('--playhead'); ctx.fillRect(Math.round(pxAt(clipEditor.time)) - 1, 0, 2, height);
}
// the box about the selected keys, in px: its ends are handles that scale them in time
const BOX_PAD = 8;
// (while a stretch drafts the keys elsewhere, the box keeps the height it had)
let held = null;
const boxPx = computed(() => {
  const box = keyBox.value; if (!box) return null;
  const ys = box.keys.flatMap((p) => { const c = shownChannels.value.find((x) => String(x.id) === String(p.id)), k = c?.keys.find((q) => q.f === p.f); return k ? [yAt(shownValue(c, k.v))] : []; });
  if (ys.length === box.keys.length) held = [Math.min(...ys), Math.max(...ys)];
  if (!held) return null;
  return { left: pxAt(box.from) - BOX_PAD, right: pxAt(box.to) + BOX_PAD, top: held[0] - BOX_PAD, bottom: held[1] + BOX_PAD };
});
function drawKeyBox(ctx) {
  const b = boxPx.value; if (!b) return;
  ctx.strokeStyle = token('--select'); ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.strokeRect(b.left + 0.5, b.top + 0.5, b.right - b.left, b.bottom - b.top); ctx.setLineDash([]);
  ctx.fillStyle = token('--select'); for (const x of [b.left, b.right]) ctx.fillRect(x - 1, b.top, 3, b.bottom - b.top);
}
useCanvas(canvas, draw, () => [clipEditor.warped, warpKeys(), warpLanes.value.length, boxPx.value, clipEditor.span, placedMarkers.value, markerEdit.selected, markerEdit.hover, markerEdit.lines, shownChannels.value, graphEdit.selected, graphEdit.active, graphEdit.channels, graphEdit.view.y, graphEdit.view.zoom, graphEdit.normalize, clipView.x, clipView.zoom, clipEditor.time, reaching.span, reaching.weight, draft.value]);

// ---- where things are, for the selection gestures and commands (graph-keys.commands.js)
const local = ([cx, cy]) => { const r = rect(); return [cx - r.left, cy - r.top]; };
function everything() {
  const out = [];
  for (const c of shownChannels.value) for (const k of c.keys) {
    out.push({ id: keyId(c.id, k.f), c, key: k, at: [pxAt(k.t), yAt(shownValue(c, k.v))] });
    if (handlesShown(c, k)) for (const [h, side] of [['l', '<'], ['r', '>']]) out.push({ id: keyId(c.id, k.f, side), c, key: k, at: handleEnd(c, k, h) });
  }
  return out;
}
canvasOf.place = {
  toLocal: (client) => { const [x, y] = local(client); return { t: timeAtPx(x), v: nAt(y) }; },
  toScreen: ([t, n]) => { const r = rect(); return [r.left + pxAt(t), r.top + yAt(n)]; },
  valueOf,
};
canvasOf.hits = (test) => { const r = rect(); return everything().filter(({ at: [x, y] }) => test({ left: r.left + x - KEY, right: r.left + x + KEY, top: r.top + y - KEY, bottom: r.top + y + KEY })).map((p) => p.id); };
canvasOf.keyAt = (cx, cy) => {
  const [x, y] = local([cx, cy]); if (y < top()) return null;
  const near = everything().map((p) => ({ ...p, d: Math.hypot(p.at[0] - x, p.at[1] - y) })).filter((p) => p.d <= HIT).sort((a, b) => a.d - b.d || (parseKey(b.id).side ? 1 : -1))[0];
  if (near) return near;
  const t = timeAtPx(x), curve = shownChannels.value.find((c) => Math.abs(yAt(shownValue(c, sample(c, t))) - y) <= HIT);
  return curve ? { c: curve } : null;
};
// the view fitted to every curve shown, or to the selected keys
canvasOf.frame = (selected) => {
  const r = rect(), keys = selected ? graphEdit.selected.map(parseKey).flatMap((p) => { const c = channels.value.find((x) => String(x.id) === String(p.id)); const k = c?.keys.find((q) => q.f === p.f); return k ? [[k.t, shownValue(c, k.v)]] : []; }) : [];
  const points = keys.length ? keys : shownChannels.value.flatMap((c) => [[0, shownValue(c, c.lo)], [(c.curve.length - 1) / fpsShown(), shownValue(c, c.hi)]]);
  if (!points.length) return false;
  const [ta, tb] = [Math.min(...points.map((p) => p[0])), Math.max(...points.map((p) => p[0]))], [na, nb] = [Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[1]))];
  clipView.zoom = Math.max(2, (r.width - 2 * PAD) / Math.max(0.1, shownAt(tb) - shownAt(ta))); clipView.x = PAD - shownAt(ta) * clipView.zoom;
  graphEdit.view.zoom = Math.max(1e-3, (r.height - top() - 2 * PAD) / Math.max(1e-6, nb - na)); graphEdit.view.y = (na + nb) / 2;
  return true;
};
onBeforeUnmount(() => { Object.assign(canvasOf, { place: null, hits: null, keyAt: null, frame: null }); });

// ---- the value axis: Ctrl wheel zooms it about the pointer, Shift wheel and the middle button pan it
function wheel(e) {
  if (!e.ctrlKey && !e.shiftKey) return;
  e.preventDefault(); e.stopPropagation();
  if (e.shiftKey) { graphEdit.view.y += (e.deltaY / graphEdit.view.zoom) * 0.5; return; }
  const n = nAt(local([e.clientX, e.clientY])[1]), k = Math.exp(-e.deltaY * 0.002);
  graphEdit.view.zoom *= k; graphEdit.view.y = n - (n - graphEdit.view.y) / k;
}
let panning = null;
const down = (e) => { if (e.button === 1) panning = e.clientY; };
const move = (e) => { if (panning == null || !(e.buttons & 4)) { panning = null; return; } graphEdit.view.y += (e.clientY - panning) / graphEdit.view.zoom; panning = e.clientY; };

// ---- the sidebar's active key
const active = () => { if (!graphEdit.active) return null; const p = parseKey(graphEdit.active), c = channels.value.find((x) => String(x.id) === String(p.id)), k = c?.keys.find((q) => q.f === p.f); return k ? { c, k } : null; };
const set = (change) => setActiveKey(change).catch(() => {});
const number = (e) => { const v = parseFloat(e.target.value); return Number.isFinite(v) ? v : null; };
</script>

<template>
  <div class="bl-ui grid size-full grid-cols-[var(--channels)_minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)] bg-region text-ui-sm select-none [--channels:11rem]" data-clip-graph>
    <div class="col-start-1 row-start-1 flex h-header items-center gap-px border-b border-outline bg-region-side px-1">
      <button v-tip="{ command: 'graph.toggle', input: { option: 'onlySelected' }, label: 'Only Show Selected', description: 'Show only the channels of the bones selected in pose mode' }" type="button" :aria-pressed="graphEdit.onlySelected"
        :class="['grid size-row place-items-center rounded-l-widget', graphEdit.onlySelected ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @click="attempt('graph.toggle', { option: 'onlySelected' })"><MoveDiagonal class="size-3.5" /></button>
      <button v-tip="{ command: 'graph.toggle', input: { option: 'normalize' }, label: 'Normalize', description: 'Scale each curve to -1..1 so curves of any range read together' }" type="button" :aria-pressed="graphEdit.normalize" data-normalize
        :class="['flex h-row items-center gap-1 rounded-r-widget px-1.5', graphEdit.normalize ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @click="attempt('graph.toggle', { option: 'normalize' })"><Ruler class="size-3.5" />Normalize</button>
    </div>
    <div class="relative col-start-2 row-span-2 row-start-1 overflow-hidden" @wheel.capture="wheel" @pointerdown="down" @pointermove="move">
      <canvas ref="canvas" data-view2d="clip-time" data-keymap="Graph Keys" data-select="graph-keys" data-clip-curves class="absolute inset-0 size-full touch-none"></canvas>
      <div ref="ruler" data-view2d="clip-time" data-keymap="Clip Scrub" class="absolute inset-x-0 top-0 h-header cursor-ew-resize touch-none"></div>
      <div v-if="clipEditor.path" data-view2d="clip-time" data-keymap="Markers" data-marker-band @pointermove="hoverBand" @pointerleave="leaveBand" class="absolute inset-x-0 bottom-0 touch-none" :style="{ height: `${BAND}px` }"></div>
      <WarpLane v-for="(lane, i) in warpLanes" :key="lane.id" :lane class="top-header" :style="{ marginTop: `${i * LANE}px` }" />
      <SpanEdges />
      <template v-if="boxPx">
        <div v-for="side in ['from', 'to']" :key="side" v-tip="{ command: 'graph.keys_stretch' }" data-view2d="clip-time" data-keymap="Graph Key Box" :data-key-box-edge="side"
          class="absolute z-10 w-2 -translate-x-1/2 cursor-ew-resize touch-none hover:bg-select/50" :style="{ left: `${side === 'from' ? boxPx.left : boxPx.right}px`, top: `${boxPx.top}px`, height: `${boxPx.bottom - boxPx.top}px` }"></div>
      </template>
    </div>
    <div v-if="graphEdit.sidebar" class="col-start-3 row-span-2 row-start-1 flex w-56 flex-col gap-1 overflow-y-auto border-l border-outline bg-region-side p-2" data-graph-sidebar>
      <div class="font-medium text-foreground">F-Curve</div>
      <template v-if="active()">
        <div class="flex items-center gap-1.5"><span class="size-2 rounded-full" :style="{ background: `var(${active().c.colour})` }"></span>{{ active().c.label }}</div>
        <div class="mt-1 text-muted-foreground">Active Keyframe</div>
        <label class="flex items-center justify-between gap-2">Interpolation
          <select class="h-row rounded-widget bg-field px-1" :value="active().k.interp ?? 'bezier'" @change="(e) => set({ interp: e.target.value })"><option v-for="i in INTERPOLATIONS" :key="i" :value="i">{{ i }}</option></select></label>
        <label class="flex items-center justify-between gap-2">Frame <input class="h-row w-24 rounded-widget bg-field px-1 text-right" type="number" step="1" :value="active().k.f" @change="(e) => number(e) !== null && set({ f: number(e) })" /></label>
        <label class="flex items-center justify-between gap-2">Value <input class="h-row w-24 rounded-widget bg-field px-1 text-right" type="number" step="0.01" :value="+active().k.v.toFixed(4)" @change="(e) => number(e) !== null && set({ v: number(e) })" /></label>
        <template v-for="[h, label] in [['l', 'Left Handle'], ['r', 'Right Handle']]" :key="h">
          <div class="mt-1 text-muted-foreground">{{ label }}</div>
          <label class="flex items-center justify-between gap-2">Frame <input class="h-row w-24 rounded-widget bg-field px-1 text-right" type="number" step="0.1" :value="+((active().k.t + active().k[h][0]) * fpsShown()).toFixed(2)" @change="(e) => number(e) !== null && set({ [h]: [number(e) / fpsShown() - active().k.t, active().k[h][1]] })" /></label>
          <label class="flex items-center justify-between gap-2">Value <input class="h-row w-24 rounded-widget bg-field px-1 text-right" type="number" step="0.01" :value="+(active().k.v + active().k[h][1]).toFixed(4)" @change="(e) => number(e) !== null && set({ [h]: [active().k[h][0], number(e) - active().k.v] })" /></label>
        </template>
      </template>
      <p v-else class="m-0 text-muted-foreground">Click a key to edit it here.</p>
    </div>
    <div class="col-start-1 row-start-2 flex min-h-0 flex-col overflow-y-auto border-r border-outline bg-region-side" data-graph-channels>
      <div v-for="(lane, i) in warpLanes" :key="lane.id" v-tip="lane.clip ? { label: 'Time Warp', description: 'The control over all the curves below: how slowly each moment of the Clip plays, in the time it is kept in. Played time differs where it is not 1×; View > Warped Time shows it' } : { label: lane.label, description: lane.about }"
        class="sticky z-10 flex shrink-0 flex-col justify-center gap-0.5 border-b border-outline bg-region px-2" :class="!laneKeys(lane).length && 'text-muted-foreground'" :style="{ height: `${LANE}px`, top: `${i * LANE}px` }" data-warp-label>
        <div class="flex items-center gap-1 font-medium"><Clock class="size-3.5" /><span class="min-w-0 flex-1 truncate">{{ lane.label }}</span>
          <button v-tip="{ label: lane.label, description: lane.clip ? 'Insert a key, set interpolation, apply or clear the warp' : 'Insert a key, set interpolation or clear the curve' }" type="button" class="grid size-4 place-items-center rounded-widget hover:bg-widget-hover" data-warp-menu @click="(e) => { warpEdit.lane = lane.id; openMenu('CLIP_MT_time_warp', e.currentTarget); }"><ChevronDown class="size-3" /></button>
        </div>
        <div class="truncate text-[10px] text-muted-foreground">1× normal · 2× half speed</div>
      </div>
      <div v-if="shownComponents.length" class="flex flex-wrap gap-px border-b border-outline p-1" data-components>
        <button v-for="c in shownComponents" :key="c.id" v-tip="{ command: 'pose.select_component', input: { component: c.id }, label: c.label, description: `${Math.round(100 * c.share)}% of the motion: ${c.parts.join(', ')}` }" type="button"
          :aria-pressed="componentChosen?.id === c.id" :class="['h-row rounded-widget px-1.5 tabular-nums', componentChosen?.id === c.id ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']"
          @click="attempt('pose.select_component', { component: componentChosen?.id === c.id ? null : c.id })">{{ c.id + 1 }}</button>
      </div>
      <template v-if="groups.length">
        <section v-for="g in groups" :key="g.part">
          <div class="flex h-row items-center gap-1 border-b border-outline bg-region px-2 font-medium text-foreground">{{ g.part }}</div>
          <div v-for="c in g.channels" :key="c.id" :data-channel="c.id"
            :class="['flex h-row items-center gap-1.5 border-b border-outline/50 pl-4 pr-1', graphEdit.channels.includes(c.id) ? 'bg-selection/40 text-foreground' : 'text-muted-foreground hover:bg-widget']"
            @click="(e) => pickChannel(c.id, e.ctrlKey || e.shiftKey)">
            <span class="size-2 shrink-0 rounded-full" :style="{ background: `var(${c.colour})` }"></span>
            <span class="min-w-0 flex-1 truncate">{{ c.label }}</span>
            <button v-tip="{ label: graphEdit.hidden.includes(c.id) ? 'Show Curve' : 'Hide Curve' }" type="button" class="grid size-4 place-items-center rounded-widget hover:bg-widget-hover"
              @click.stop="graphEdit.hidden = graphEdit.hidden.includes(c.id) ? graphEdit.hidden.filter((x) => x !== c.id) : [...graphEdit.hidden, c.id]"><component :is="graphEdit.hidden.includes(c.id) ? EyeOff : Eye" class="size-3" /></button>
          </div>
        </section>
      </template>
      <p v-else class="m-0 p-2 text-muted-foreground">{{ clipEditor.path ? 'Select bones in pose mode to see their curves, or turn off Only Show Selected.' : 'Open a Clip with data in the Clip editor to edit its curves here.' }}</p>
      <div v-if="graphEdit.hidden.length" class="p-1"><button type="button" class="h-row w-full rounded-widget bg-widget px-2 text-left hover:bg-widget-hover" @click="attempt('graph.channels_hide', { action: 'reveal' })">Show {{ graphEdit.hidden.length }} hidden</button></div>
    </div>
  </div>
</template>
