<script setup>
// The Weight Paint brush (weight-paint.js), its settings as rows.
import Row from '@/ui/props/Row.vue';
import LayoutPanel from '@/ui/props/LayoutPanel.vue';
import { liveSetting } from '@/ui/props/live.js';
import { run } from '@/aya.js';
import { Brush, brush } from './weight-paint.js';

const live = liveSetting(brush, (key, value) => run('paint.brush_set', { [key]: value }).catch(() => {}));
</script>

<template>
  <LayoutPanel id="weight-paint.brush" label="Brush" data-weight-brush>
    <Row v-for="key in Object.keys(Brush.shape)" :key :name="key" :schema="Brush.shape[key]" :model-value="brush[key]" v-bind="live(key)" />
  </LayoutPanel>
</template>
