<script setup>
// The Sidebar's Node tab, as Blender's: the active node (what it is, its data path) and its controls (NodeControls).
import { computed } from 'vue';
import { run, state } from '@/aya.js';
import { getAt, parsePath } from '@/core/paths.js';
import { activeId } from '@/ui/props/active.js';
import Prop from '@/ui/props/Prop.vue';
import { vTip } from '@/ui/panels/tooltip.js';
import NodeControls from './NodeControls.vue';
import { mainGraph, insideGraph } from './graph.js';
import { selection } from './state.js';
import { readoutFor } from '@/timeline/live.js';
import { isolatesOf } from './view.js';
import { flashing } from './resets.js';
import { scorers } from '@/motion/selection/scorers.js';

const props = defineProps({ part: { type: String, required: true } });
const graph = computed(() => { const id = activeId('characters'); return id && ((selection.inside && insideGraph(selection.inside, id, state.value, selection.insideKey)) || mainGraph(id, state.value)); });
const key = computed(() => (selection.character === graph.value?.id ? selection.active : null));
const node = computed(() => graph.value?.nodes.get(key.value));
const userFrame = computed(() => graph.value?.frames.find((f) => f.key === key.value && f.path));
// (the active frame's tint, or a folded frame's: its own colour, else the palette's, as the colour field shows it)
const own = computed(() => userFrame.value && getAt(state.value, parsePath(userFrame.value.path)));
const hexOf = (colour) => (colour.startsWith('var(') ? getComputedStyle(document.documentElement).getPropertyValue(colour.slice(4, -1)).trim() : colour);
const tint = (colour) => run('data.set', { path: userFrame.value.path, value: { ...own.value, colour } }).catch(() => {});
const clearTint = () => { const { colour, ...rest } = own.value; run('data.set', { path: userFrame.value.path, value: rest }).catch(() => {}); };
// the active node's watched pose: each joint's place from the hips, and how far the output's joint is from it
const live = computed(() => readoutFor(activeId('characters')));
const watchedPose = computed(() => {
  const now = live.value, at = now?.watched?.[selection.watches[key.value]], out = now?.watched?.output ?? now?.joints;
  if (!at) return null;
  return now.names.map((name, j) => ({ name, at: at[j].map((v, k) => v - at[0][k]), off: out ? Math.hypot(...at[j].map((v, k) => v - out[j][k])) * 100 : 0 }));
});
const reset = computed(() => node.value && (isolatesOf(node.value) ?? []).some((k) => flashing(graph.value.id, k)));
// the last move picked (motion/selection): its five least costly candidates, the winner first, one column a scorer
const PICKED = 5;
const pick = computed(() => {
  const sel = live.value?.selection; if (!sel) return null;
  const rows = sel.candidates.filter((c) => !c.rejected).slice(0, PICKED), sources = new Set(rows.map((c) => sourceOf(c.id)));
  // (a dataset every row shares is said once, in the tooltips)
  const name = (id) => (sources.size === 1 ? id.slice(sourceOf(id).length).trim() : id);
  return { rule: sel.rule, rows: rows.map((c) => ({ ...c, name: name(c.id) })), kinds: [...new Set(rows.flatMap((c) => c.parts.map((p) => p.kind)))] };
});
const sourceOf = (id) => (id.includes(' ') ? id.split(' ')[0] : '');
const SHORT = { rule: 'Rule', strain: 'Strain', momentum: 'Mom.', source: 'Src', quality: 'Qual.', contact: 'Cont.' };
const header = (kind) => ({ short: SHORT[kind] ?? kind.slice(0, 5), label: kind[0].toUpperCase() + kind.slice(1), description: scorers.get(kind)?.describe ?? '' });
const cost = (v) => (v == null ? '' : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2));
const costOf = (c, kind) => c.parts.find((p) => p.kind === kind)?.cost;
const tipOf = (c) => ({ label: c.id, description: [sourceOf(c.id) && `Source: ${sourceOf(c.id)}`, ...c.parts.map((p) => `${header(p.kind).label} ${cost(p.cost)}${p.why ? ` (${p.why})` : ''}`), `Total ${cost(c.total)}`].filter(Boolean).join('. ') });
const RULE_ABOUT = { label: 'Picked for', description: "The rule that asked for a move: a parkour or action rule, or the gait's start, stop or turn. Its candidates below, the least total cost first: the move that played" };
</script>

<template>
  <div v-if="part === 'node'" class="flex flex-col gap-1 text-xs">
    <template v-if="node">
      <div class="font-medium text-panel-title">{{ node.label }}</div>
      <p class="m-0 text-label">{{ node.describe }}</p>
      <p v-if="node.path" class="m-0 truncate font-mono text-[10px] text-label" :title="node.path">{{ node.path }}</p>
    </template>
    <Prop v-else-if="userFrame" :path="`${userFrame.path}.label`" />
    <p v-else class="m-0 text-label">Click a node to see it here.</p>
    <label v-if="userFrame" class="flex h-row items-center justify-between gap-2 px-1"><span class="text-label">Colour</span>
      <span class="flex items-center gap-1"><input type="color" class="h-row w-16 rounded-widget bg-field" :value="hexOf(userFrame.colour)" data-frame-colour @change="(e) => tint(e.target.value)">
        <button v-if="own?.colour" v-tip="{ label: 'Clear Colour', description: 'Tint it from the palette again' }" type="button" class="grid size-5 place-items-center rounded-field text-label hover:bg-widget" data-frame-colour-clear @click="clearTint">×</button></span></label>
  </div>
  <div v-else-if="part === 'watch'" class="flex flex-col gap-1 text-xs">
    <p v-if="!watchedPose" class="m-0 text-label">Watch a node (its pose watch button, or Node > Toggle Pose Watch) and play its Character to see the pose it gives.</p>
    <div v-else class="-mx-1 rounded-field border-2 px-1 font-medium" :class="reset ? 'border-node-reset bg-node-reset/20' : 'border-transparent'" :data-reset-flash="reset || undefined">{{ node.label }}</div>
    <table v-if="watchedPose" class="w-full tabular-nums">
      <thead><tr class="text-label"><th class="text-left font-normal">Joint</th><th class="font-normal">x</th><th class="font-normal">y</th><th class="font-normal">z</th><th class="font-normal" title="How far the output's joint is from this one">off, cm</th></tr></thead>
      <tbody><tr v-for="j in watchedPose" :key="j.name"><td class="truncate">{{ j.name }}</td><td v-for="(v, k) in j.at" :key="k" class="text-right">{{ v.toFixed(2) }}</td><td class="text-right" :class="j.off > 2 && 'text-weak'">{{ j.off.toFixed(1) }}</td></tr></tbody>
    </table>
  </div>
  <div v-else-if="part === 'pick'" class="flex flex-col gap-1 text-xs">
    <p v-if="!pick" class="m-0 text-label">Play its Character: the last move it picks shows here, with what each candidate cost.</p>
    <template v-else>
      <div v-tip="RULE_ABOUT" class="flex items-center gap-1.5 text-label"><span>Picked for</span><span class="h-px flex-1 bg-border"></span><span class="text-foreground">{{ pick.rule }}</span></div>
      <table class="w-full table-fixed tabular-nums text-[10px]" data-candidates>
        <thead><tr class="text-label"><th class="w-[46%] text-left font-normal">Move</th><th v-for="k in pick.kinds" :key="k" v-tip="header(k)" class="pl-0.5 text-right font-normal">{{ header(k).short }}</th><th v-tip="{ label: 'Total', description: 'The costs summed by their weights: the least plays' }" class="pl-0.5 text-right font-normal">Total</th></tr></thead>
        <tbody><tr v-for="(c, i) in pick.rows" :key="c.id" v-tip="tipOf(c)" :class="i === 0 && 'bg-selection/40 font-medium'" :data-candidate="c.id">
          <td class="truncate">{{ c.name }}</td><td v-for="k in pick.kinds" :key="k" class="pl-0.5 text-right">{{ cost(costOf(c, k)) }}</td><td class="pl-0.5 text-right">{{ cost(c.total) }}</td>
        </tr></tbody>
      </table>
    </template>
  </div>
  <NodeControls v-else-if="node" :graph :node />
</template>
