<script setup>
// What a Skeleton leaves out, as skeleton.js reportOf counts it: chains missing, body bones no canonical bone drives,
// and the bones in no chain; with its preset to refill it from and the model to detect it again from.
import { computed } from 'vue';
import { run } from '@/aya.js';
import { openMenu } from '@/ui/menu.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { presets, reportOf, reportLine, chainLabel } from './skeleton.js';

const props = defineProps({ skeleton: { type: Object, required: true } });
const report = computed(() => reportOf(props.skeleton));
const lines = computed(() => [
  ['Missing chains', report.value.missing.map(chainLabel)], ['Undriven', report.value.undriven],
  ['Unmapped tips, kept at rest', report.value.tips], ['Unmapped, following their parent', report.value.extra], ['Neutral hand', report.value.fingers.map(chainLabel)],
].filter(([, list]) => list.length));
const preset = (event) => openMenu([...presets.values()].map((p) => ({ label: p.label, checked: p.id === props.skeleton.preset,
  run: () => run('skeleton.preset', { skeleton: props.skeleton.id, preset: p.id }).catch(() => {}) })), event.currentTarget, { title: 'Preset' });
const detect = () => run('skeleton.detect', { model: props.skeleton.model, id: props.skeleton.id }).catch(() => {});
</script>

<template>
  <div class="bl-ui flex flex-col gap-1 text-xs">
    <p :class="report.missing.length || report.undriven.length ? 'text-fail' : 'text-foreground'">{{ reportLine(report) }}</p>
    <div v-for="[label, list] in lines" :key="label" class="flex flex-col">
      <span class="text-label">{{ label }} ({{ list.length }})</span>
      <span class="break-words">{{ list.join(', ') }}</span>
    </div>
    <div class="flex gap-1">
      <button v-tip="{ label: 'Preset', description: 'Refill the chains and map from a preset' }" type="button" class="h-(--row) flex-1 rounded-field bg-field px-1 hover:bg-field-hover" @click="preset">
        {{ presets.get(skeleton.preset)?.label ?? 'Preset' }}</button>
      <button v-if="skeleton.model" v-tip="{ label: 'Detect Again', description: 'Read the model\'s bones and detect its Skeleton again' }" type="button" class="h-(--row) flex-1 rounded-field bg-field px-1 hover:bg-field-hover" @click="detect">
        Detect Again</button>
    </div>
  </div>
</template>
