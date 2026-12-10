<script setup>
// Every field of a datablock or object by its data path, a row each: <Props path='actions["mantle"]' />
import ObjectField from './ObjectField.vue';
import { useProperty } from './edit.js';

const props = defineProps({ path: { type: String, required: true }, skip: { type: Array, default: () => ['id'] } });
const { schema, value, on } = useProperty(() => props.path);
</script>

<template>
  <ObjectField v-if="schema" :schema :model-value="value" :path :skip v-bind="on" />
</template>
