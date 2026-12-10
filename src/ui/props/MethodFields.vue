<script setup>
// A choice among registered methods (a pipeline stage's, a gym's generator) and the chosen one's settings: a dropdown
// of their names, each described in its tooltip, then the fields its own settings schema draws, edited at their data
// path like any field.
import { computed } from 'vue';
import { z } from 'zod';
import Row from './Row.vue';
import ObjectField from './ObjectField.vue';
import { shapeOf } from './schema.js';
import { useProperty } from './edit.js';

const props = defineProps({
  methods: { type: Map, required: true }, chosen: { type: String, required: true }, settings: { type: Object, default: () => ({}) },
  path: { type: String, required: true }, settingsPath: { type: String, required: true }, label: { type: String, default: 'Method' },
});
const emit = defineEmits(['choose']);
const method = computed(() => props.methods.get(props.chosen));
const descriptions = computed(() => Object.fromEntries([...props.methods].map(([name, m]) => [name, m.describe])));
const names = computed(() => z.enum([...props.methods.keys()]).meta({ title: props.label, description: method.value?.describe, descriptions: descriptions.value }));
const { on } = useProperty(() => props.settingsPath);
</script>

<template>
  <Row :name="label" :schema="names" :model-value="chosen" :path @commit="(name) => emit('choose', name)" />
  <ObjectField v-if="method && shapeOf(method.settings).length" :schema="method.settings" :model-value="settings" :path="settingsPath" v-bind="on" />
</template>
