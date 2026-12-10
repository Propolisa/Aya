<script setup>
// The active action's coverage: its clips over two of its measured axes, the bins no clip fills marked as gaps, and the
// gaps inside what was recorded listed as recordings to look for. Choosing an axis sets the action's axes.
import { computed } from 'vue';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { run, state } from '@/aya.js';
import { picked } from '@/motions/selection.js';
import { activeId } from '@/ui/props/active.js';
import { atlas } from './atlas.js';
import { MEASURES, measure } from './measures.js';
import { axesFor, coverage, missing } from './coverage.js';

const W = 300, H = 210, M = { left: 44, right: 8, top: 8, bottom: 30 };
const action = computed(() => state.value.actions?.[activeId('actions')]);
const clips = computed(() => (atlas.value && action.value ? action.value.clips.map((k) => atlas.value.index.get(k)).filter((c) => c !== undefined) : []));
const measures = computed(() => atlas.value?.measures ?? {});
const axes = computed(() => (action.value ? axesFor(action.value, measures.value, clips.value) : []));
const labelOf = (id) => measure(id)?.label ?? id;
const choices = computed(() => MEASURES.filter((m) => measures.value[m.id]));

const points = computed(() => {
  const [xs, ys] = axes.value.map((id) => measures.value[id]); if (!xs || !ys) return [];
  return clips.value.filter((c) => xs[c] !== null && ys[c] !== null).map((c) => ({ x: xs[c], y: ys[c], clip: atlas.value.clips[c] }));
});
const cov = computed(() => coverage(points.value));
const sx = (v) => M.left + ((v - cov.value.x.from) / (cov.value.x.step * cov.value.x.n)) * (W - M.left - M.right);
const sy = (v) => H - M.bottom - ((v - cov.value.y.from) / (cov.value.y.step * cov.value.y.n)) * (H - M.top - M.bottom);
const cell = (axis, k) => [axis.edges[k], axis.edges[k + 1]];
const gapRect = (g) => { const [x0, x1] = cell(cov.value.x, g.i), [y0, y1] = cell(cov.value.y, g.j); return { x: sx(x0), y: sy(y1), width: sx(x1) - sx(x0), height: sy(y0) - sy(y1) }; };
const list = computed(() => (cov.value ? missing(cov.value, axes.value, labelOf) : []));

const setAxis = (k, id) => {
  const next = [...axes.value]; next[k] = id;
  run('data.set', { path: `actions["${action.value.id}"].axes`, value: Object.fromEntries(next.map((m) => [labelOf(m), m])) }).catch(() => {});
};
const pick = (p) => run('motions.select', { clips: [p.clip.key] }).catch(() => {});
const FIELD = 'h-row w-full gap-1 rounded-widget border-0 bg-widget px-2 text-ui';
</script>

<template>
  <p v-if="!action" class="m-0 text-muted-foreground">No action yet. Select clips and choose Action &gt; Label as Action.</p>
  <p v-else-if="!atlas" class="m-0 text-muted-foreground">The map is loading.</p>
  <div v-else class="flex flex-col gap-1.5">
    <div v-for="(id, k) in axes" :key="k" class="grid grid-cols-[2.5rem_1fr] items-center gap-1.5">
      <span class="text-right text-label">{{ k ? 'Y' : 'X' }}</span>
      <Select :model-value="id" @update:model-value="(m) => setAxis(k, m)">
        <SelectTrigger size="sm" :class="FIELD"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem v-for="m in choices" :key="m.id" :value="m.id">{{ m.label }} ({{ m.unit }})</SelectItem></SelectContent>
      </Select>
    </div>
    <p class="m-0 text-ui-sm text-muted-foreground">{{ points.length }} of {{ action.clips.length }} clips measured on both</p>
    <svg v-if="cov" :viewBox="`0 0 ${W} ${H}`" class="w-full text-ui-sm" role="img" :aria-label="`${action.name}: ${labelOf(axes[1])} against ${labelOf(axes[0])}`">
      <rect v-for="g in cov.gaps" :key="`${g.i}-${g.j}`" v-bind="gapRect(g)" class="fill-view-gap/15 stroke-view-gap/60" stroke-dasharray="3 2"><title>No clip here</title></rect>
      <g class="stroke-view-grid">
        <line v-for="v in cov.x.edges" :key="`x${v}`" :x1="sx(v)" :x2="sx(v)" :y1="M.top" :y2="H - M.bottom" />
        <line v-for="v in cov.y.edges" :key="`y${v}`" :x1="M.left" :x2="W - M.right" :y1="sy(v)" :y2="sy(v)" />
      </g>
      <g class="fill-muted-foreground">
        <text v-for="v in cov.x.edges" :key="`tx${v}`" :x="sx(v)" :y="H - M.bottom + 11" text-anchor="middle">{{ v }}</text>
        <text v-for="v in cov.y.edges" :key="`ty${v}`" :x="M.left - 4" :y="sy(v) + 3" text-anchor="end">{{ v }}</text>
        <text :x="(M.left + W - M.right) / 2" :y="H - 4" text-anchor="middle">{{ labelOf(axes[0]) }} ({{ measure(axes[0])?.unit }})</text>
        <text :transform="`translate(10 ${(M.top + H - M.bottom) / 2}) rotate(-90)`" text-anchor="middle">{{ labelOf(axes[1]) }} ({{ measure(axes[1])?.unit }})</text>
      </g>
      <circle v-for="(p, i) in points" :key="i" :cx="sx(p.x)" :cy="sy(p.y)" r="3" class="cursor-pointer stroke-view-back"
        :class="picked.has(p.clip.key) ? 'fill-select' : 'fill-foreground'" @click="pick(p)"><title>{{ p.clip.name }}</title></circle>
    </svg>
    <p v-if="cov" class="m-0 flex items-center gap-1.5 text-ui-sm text-muted-foreground"><span class="size-2.5 border border-dashed border-view-gap bg-view-gap/15"></span>No clip in this range</p>
    <template v-if="list.length">
      <h4 class="m-0 mt-1 font-semibold text-foreground">Missing recordings</h4>
      <ul class="m-0 flex flex-col gap-0.5 pl-4 text-foreground"><li v-for="m in list" :key="m">{{ m }}</li></ul>
    </template>
    <p v-else-if="cov" class="m-0 text-muted-foreground">No gaps between the recorded clips.</p>
  </div>
</template>
