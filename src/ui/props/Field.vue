<script setup>
// The widget for a value, chosen by its schema. Edits come out as preview, commit and cancel events (listeners pass
// through to the widget), each with the keys of the list or record item it changes.
import { computed } from 'vue';
import { kindOf, widgetOf } from './schema.js';
import NumberField from './NumberField.vue';
import CheckField from './CheckField.vue';
import EnumField from './EnumField.vue';
import TextField from './TextField.vue';
import VectorField from './VectorField.vue';
import ListField from './ListField.vue';
import RecordField from './RecordField.vue';
import ObjectField from './ObjectField.vue';
import RefField from './RefField.vue';
import TextInput from './TextInput.vue';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: null, path: String, label: String });
const json = { format: (v) => (v === undefined ? '' : JSON.stringify(v)), parse: (text) => JSON.parse(text) };
const WIDGETS = { number: NumberField, boolean: CheckField, enum: EnumField, text: TextField, ref: RefField, id: TextInput, vector: VectorField, list: ListField,
  record: RecordField, settings: RecordField, object: ObjectField, json: TextField };
const kind = computed(() => kindOf(props.schema));
</script>

<template>
  <component :is="widgetOf(schema) ?? WIDGETS[kind]" v-bind="{ ...props, ...(kind === 'json' ? json : {}) }" />
</template>
