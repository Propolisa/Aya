<script setup>
// A short array of numbers as Blender's vector: an aligned column, each field named X, Y, Z or W, or as its schema's
// meta({ axes }) names them (a range's Least and Most).
import { computed } from 'vue';
import NumberField from './NumberField.vue';
import { axesOf, childPath, defaultOf, elementOf } from './schema.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: Array, path: String, label: String });
const emit = defineEmits(['preview', 'commit', 'cancel']);
const values = computed(() => props.modelValue ?? defaultOf(props.schema));
const axes = computed(() => axesOf(props.schema));
</script>

<template>
  <div class="flex min-w-0 flex-1 flex-col gap-px [&>*:not(:first-child)]:rounded-t-none [&>*:not(:last-child)]:rounded-b-none">
    <NumberField v-for="(v, i) in values" :key="i" :schema="elementOf(schema, i)" :model-value="v" :inline="axes[i]" :label="`${label ?? ''} ${axes[i]}`.trim()"
      :path="childPath(path, i)" @preview="(x) => emit('preview', x, [i])" @commit="(x) => emit('commit', x, [i])" @cancel="emit('cancel')" />
  </div>
</template>
