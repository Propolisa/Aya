<script setup>
// One property by its data path, drawn with its schema's widget and edited through data.set:
// <Prop path='actions["mantle"].axes' />; text overrides its label, and '' leaves the label out.
import { computed } from 'vue';
import { parsePath } from '@/core/paths.js';
import Row from './Row.vue';
import { useProperty } from './edit.js';

const props = defineProps({ path: { type: String, required: true }, text: String });
const { schema, value, on } = useProperty(() => props.path);
const name = computed(() => parsePath(props.path).at(-1));
</script>

<template>
  <Row v-if="schema" :name :schema :model-value="value" :path :text v-bind="on" />
</template>
