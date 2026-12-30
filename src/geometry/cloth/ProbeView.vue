<script setup>
// The cloth debug view's choice (in the Body's Geometry panel) or, with `legend`, its scale over the 3D Viewport.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { clothProbe, PROBES } from './probe.js';

defineProps({ legend: Boolean });
const RAMP = 'linear-gradient(to right, rgb(10,13,64), rgb(0,115,255), rgb(26,217,64), rgb(255,217,0), rgb(255,26,13))';
</script>

<template>
  <span v-if="legend && clothProbe.field" class="flex items-center gap-1.5" data-probe-legend>
    Cloth {{ PROBES[clothProbe.field].label }}
    <span>{{ PROBES[clothProbe.field].low }}</span>
    <span class="inline-block h-2.5 w-28 rounded-sm" :style="{ background: RAMP }" />
    <span>{{ PROBES[clothProbe.field].high }} {{ PROBES[clothProbe.field].unit }}</span>
  </span>
  <label v-else-if="!legend" class="flex items-center justify-between gap-2 text-ui text-label">
    Debug View
    <Select :model-value="clothProbe.field || 'none'" @update:model-value="(v) => (clothProbe.field = v === 'none' ? '' : v)">
      <SelectTrigger size="sm" class="h-row w-40 gap-1 rounded-widget border-0 bg-widget px-2 text-ui" title="Colour the cloth by a value of its solve, as the viewport legend scales it" data-probe-field><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="none">Shaded</SelectItem>
        <SelectItem v-for="(p, id) in PROBES" :key="id" :value="id">{{ p.label }}</SelectItem>
      </SelectContent>
    </Select>
  </label>
</template>
