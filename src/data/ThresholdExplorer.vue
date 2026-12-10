<script setup>
import { context2d } from '@/ui/canvas.js';
// One check across the library: a histogram of each clip's worst reading (log scale, the clips the owner rated bad in
// red) with the threshold dragged along it, how many clips fire, and how well that agrees with the owner's ratings
// (precision and recall against the clips rated bad, as lines over every threshold). The Map shows the clips placed by
// meaning (the semantic embedding), coloured by the check, to spot clusters of bad data; a click reviews the nearest.
import { computed, ref, useTemplateRef, watch } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Button } from '@/components/ui/button';
import { reviews } from '@/motions/review.js';
import { data, rows, checkList, checkOf, openClip } from './data.js';
import { histogram, agreement, binEdge, BINS, BAD } from './table.js';
import { formatReading } from './format.js';

const tab = ref('histogram'), W = 480, H = 140, PAD = 18;
const check = computed(() => checkOf(data.check));
const hist = computed(() => histogram(rows.value, data.check, reviews.value));
const most = computed(() => Math.max(1, ...hist.value.all));
const at = computed(() => agreement(rows.value, data.check, data.threshold, reviews.value));
const curves = computed(() => Array.from({ length: BINS.count + 1 }, (_, k) => agreement(rows.value, data.check, binEdge(k), reviews.value)));
const xOf = (v) => PAD + Math.log(Math.max(v, BINS.from) / BINS.from) / Math.log(BINS.to / BINS.from) * (W - 2 * PAD);
const valueAt = (x) => BINS.from * (BINS.to / BINS.from) ** ((x - PAD) / (W - 2 * PAD));
const barH = (n) => (n ? 4 + Math.log1p(n) / Math.log1p(most.value) * (H - PAD - 8) : 0);
const line = (of) => curves.value.map((a, k) => (of(a) == null ? null : `${xOf(binEdge(k)).toFixed(1)},${(H - PAD - of(a) * (H - PAD - 8)).toFixed(1)}`)).filter(Boolean).join(' ');
const drag = (e) => { if (e.buttons !== 1 && e.type !== 'pointerdown') return; const r = e.currentTarget.getBoundingClientRect(); data.threshold = +valueAt((e.clientX - r.left) / r.width * W).toPrecision(3); };
const TICKS = [0.1, 0.25, 0.5, 1, 2, 5, 10];
const pct = (v) => (v == null ? 'n/a' : `${Math.round(100 * v)}%`);
const filterTable = () => { data.view.filters.thresholds = [...data.view.filters.thresholds.filter((t) => t.check !== data.check || t.joint), { check: data.check, min: +(data.threshold * check.value.limit).toPrecision(3) }]; };

// ---- the map: each clip with a place by meaning, coloured by the check's worst reading
const map = useTemplateRef('map');
const placed = computed(() => rows.value.filter((r) => r.xy));
function drawMap() {
  const c = map.value; if (!c || tab.value !== 'map') return;
  const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, ctx = context2d(c), cs = getComputedStyle(document.documentElement);
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const colour = { ok: cs.getPropertyValue('--muted-foreground').trim(), weak: cs.getPropertyValue('--weak').trim(), fail: cs.getPropertyValue('--fail').trim() };
  const ordered = placed.value.map((r) => [r, r.checks?.[data.check]?.worst ?? 0]).sort((a, b) => a[1] - b[1]);
  for (const [r, v] of ordered) {
    const tone = v >= data.threshold ? 'fail' : v >= data.threshold / 2 ? 'weak' : 'ok';
    ctx.globalAlpha = tone === 'ok' ? 0.35 : 0.9; ctx.fillStyle = colour[tone];
    ctx.beginPath(); ctx.arc(8 + r.xy[0] * (w - 16), 8 + (1 - r.xy[1]) * (h - 16), tone === 'ok' ? 1.6 : 2.4, 0, Math.PI * 2); ctx.fill();
    if ((reviews.value[r.key]?.rating ?? 0) < BAD) { ctx.globalAlpha = 1; ctx.strokeStyle = colour.fail; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
}
watch([tab, placed, () => data.check, () => data.threshold, reviews], () => requestAnimationFrame(drawMap));
useResizeObserver(map, drawMap);
const pickOnMap = (e) => {
  const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left - 8) / (r.width - 16), y = 1 - (e.clientY - r.top - 8) / (r.height - 16);
  const near = placed.value.reduce((best, c) => { const d = (c.xy[0] - x) ** 2 + (c.xy[1] - y) ** 2; return d < best[1] ? [c, d] : best; }, [null, Infinity])[0];
  if (near) openClip(near.key);
};
const SEGMENT = 'h-row rounded-none px-2 text-ui first:rounded-l-widget last:rounded-r-widget data-[state=off]:bg-widget data-[state=on]:bg-select data-[state=on]:text-text-hi';
</script>

<template>
  <div class="bl-ui flex h-full flex-col gap-1.5 overflow-auto p-2">
    <div class="flex flex-wrap items-center gap-1.5">
      <Select v-model="data.check">
        <SelectTrigger size="sm" class="h-row w-40 gap-1 rounded-widget border-0 bg-widget px-2 text-ui"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem v-for="c in checkList" :key="c.id" :value="c.id">{{ c.label }}</SelectItem></SelectContent>
      </Select>
      <ToggleGroup :model-value="tab" type="single" class="gap-px" @update:model-value="(v) => v && (tab = v)">
        <ToggleGroupItem value="histogram" :class="SEGMENT">Histogram</ToggleGroupItem>
        <ToggleGroupItem value="map" :class="SEGMENT">Map</ToggleGroupItem>
      </ToggleGroup>
      <span class="text-muted-foreground">threshold <b class="text-foreground tabular-nums">{{ data.threshold }}x</b><template v-if="check"> ({{ formatReading(data.threshold * check.limit) }} {{ check.unit }})</template></span>
      <Button size="xs" variant="secondary" class="ml-auto h-row" title="Show only the clips this threshold fires on" @click="filterTable">Filter Table</Button>
    </div>
    <p class="text-ui text-muted-foreground">
      Fires on <b class="text-foreground tabular-nums">{{ at.fires }}</b> of {{ rows.length }} clips.
      <template v-if="at.bad">Against the <b class="text-foreground tabular-nums">{{ at.bad }}</b> rated bad: precision <b class="text-foreground">{{ pct(at.precision) }}</b>, recall <b class="text-foreground">{{ pct(at.recall) }}</b>.</template>
      <template v-else>No clip shown is rated bad yet: rate clips to see how well the check agrees.</template>
    </p>
    <svg v-show="tab === 'histogram'" :viewBox="`0 0 ${W} ${H}`" class="w-full cursor-col-resize touch-none select-none" @pointerdown="drag" @pointermove="drag">
      <g v-for="(n, k) in hist.all" :key="k">
        <rect :x="xOf(binEdge(k)) + 0.5" :y="H - PAD - barH(n)" :width="Math.max(1, xOf(binEdge(k + 1)) - xOf(binEdge(k)) - 1)" :height="barH(n)" :class="binEdge(k + 1) > data.threshold ? 'fill-weak/70' : 'fill-muted-foreground/45'"><title>{{ n }} clips from {{ formatReading(binEdge(k)) }}x</title></rect>
        <rect v-if="hist.bad[k]" :x="xOf(binEdge(k)) + 0.5" :y="H - PAD - barH(hist.bad[k])" :width="Math.max(1, xOf(binEdge(k + 1)) - xOf(binEdge(k)) - 1)" :height="barH(hist.bad[k])" class="fill-fail" />
      </g>
      <polyline v-if="at.bad" :points="line((a) => a.precision)" fill="none" class="stroke-good" stroke-width="1.5"><title>Precision at each threshold</title></polyline>
      <polyline v-if="at.bad" :points="line((a) => a.recall)" fill="none" class="stroke-[var(--series-1)]" stroke-width="1.5" stroke-dasharray="4 2"><title>Recall at each threshold</title></polyline>
      <line :x1="xOf(data.threshold)" :x2="xOf(data.threshold)" y1="0" :y2="H - PAD" class="stroke-foreground" stroke-width="1.5" />
      <g v-for="t in TICKS" :key="t" class="fill-muted-foreground text-[9px]"><text :x="xOf(t)" :y="H - 4" text-anchor="middle">{{ t }}x</text></g>
    </svg>
    <div v-show="tab === 'histogram'" class="flex gap-3 text-ui-sm text-muted-foreground">
      <span class="flex items-center gap-1"><i class="inline-block size-2 bg-fail" />rated bad</span>
      <span class="flex items-center gap-1"><i class="inline-block h-0.5 w-3 bg-good" />precision</span>
      <span class="flex items-center gap-1"><i class="inline-block h-0.5 w-3 bg-[var(--series-1)]" />recall</span>
      <span>worst reading over the check's limit, log scale; drag to set the threshold</span>
    </div>
    <canvas v-show="tab === 'map'" ref="map" class="block min-h-48 w-full flex-1 cursor-crosshair rounded-sm bg-background" @click="pickOnMap" />
    <p v-show="tab === 'map'" class="text-ui-sm text-muted-foreground">Clips placed by meaning (their semantic embedding's two main directions), red past the threshold, amber past half of it; ringed clips are rated bad. A click reviews the nearest.</p>
  </div>
</template>
