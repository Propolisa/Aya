<script setup>
// Text typed straight in, as a dialog asks for it, checked as you type: by its schema and, for a new datablock's id,
// whether the project has one by that id.
import { computed } from 'vue';
import { state } from '@/aya.js';
import { refIssue } from '@/core/refs.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: null, label: String, path: String });
const emit = defineEmits(['commit']);
const issue = computed(() => { if (props.modelValue === undefined) return ''; const parsed = props.schema.safeParse(props.modelValue); return parsed.success ? refIssue(props.schema, props.modelValue, state.value) : parsed.error.issues[0].message; });
</script>

<template>
  <input :value="modelValue ?? ''" :aria-label="label" :aria-invalid="!!issue" :title="issue" spellcheck="false" autocomplete="off"
    class="h-(--row) min-w-0 flex-1 rounded-field bg-field-inset px-2 text-xs text-field-foreground outline-none focus:bg-field-edit aria-invalid:text-fail aria-invalid:ring-1 aria-invalid:ring-fail"
    @input="emit('commit', $event.target.value)">
</template>
