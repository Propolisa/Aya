<script setup>
// The Atlas's header: which map it shows (the PCA map or a pipeline's model) and the latent component on each axis.
import { computed } from 'vue';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { run, state } from '@/aya.js';
import { atlas, display } from './atlas.js';

const pipelines = computed(() => Object.keys(state.value.pipelines ?? {}));
const show = (source) => run('atlas.map', { source }).catch(() => {});
const AXES = ['X', 'Y', 'Z'];
const setAxis = (k, c) => run('atlas.display', { axes: display.axes.map((v, i) => (i === k ? +c : v)) }).catch(() => {});
const FIELD = 'h-row gap-1 rounded-widget border-0 bg-widget px-2 text-ui';
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5">
    <Select :model-value="atlas?.source" @update:model-value="show">
      <SelectTrigger size="sm" :class="[FIELD, 'w-36']" title="The map the Atlas shows"><SelectValue placeholder="Map" /></SelectTrigger>
      <SelectContent>
        <SelectItem value="pca">PCA map</SelectItem>
        <SelectItem v-for="id in pipelines" :key="id" :value="id">{{ id }} model</SelectItem>
      </SelectContent>
    </Select>
    <template v-if="atlas">
      <label v-for="(name, k) in AXES" :key="name" class="flex items-center gap-1">
        <span class="ml-1 text-label">{{ name }}</span>
        <Select :model-value="String(display.axes[k])" @update:model-value="(c) => setAxis(k, c)">
          <SelectTrigger size="sm" :class="[FIELD, 'w-32']" :title="`The latent component on the ${name} axis`"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem v-if="k === 2" value="-1">None (flat)</SelectItem>
            <SelectItem v-for="(label, c) in atlas.labels" :key="c" :value="String(c)">{{ label }}</SelectItem>
          </SelectContent>
        </Select>
      </label>
    </template>
  </div>
</template>
