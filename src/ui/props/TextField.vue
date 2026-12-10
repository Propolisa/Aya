<script setup>
// Text as Blender's text field: click (in a list row, double-click) or Enter to type; Enter accepts, Esc cancels, and an
// entry its schema refuses stays open with the reason. `format` and `parse` let it hold any value as text (JSON).
import { ref } from 'vue';
import { useButton } from './button.js';
import { useTextEdit } from './text-edit.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: null, label: String, path: String, flat: Boolean,
  format: { type: Function, default: (v) => v ?? '' }, parse: { type: Function, default: (text) => text } });
const emit = defineEmits(['commit']);

const root = ref(null), hovered = ref(false);
const accept = (text) => {
  const parsed = props.schema.safeParse(props.parse(text));
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  emit('commit', parsed.data);
};
const edit = useTextEdit(root, () => props.format(props.modelValue), accept);
const { editing, draft, error, input } = edit;
const handlers = useButton({ get path() { return props.path; }, get schema() { return props.schema; }, get label() { return props.label; },
  get value() { return props.modelValue; }, commit: (v) => emit('commit', v), edit: edit.start });
</script>

<template>
  <div ref="root" data-editable role="textbox" :aria-label="label" :aria-invalid="!!error"
    class="flex h-(--row) min-w-0 flex-1 cursor-text items-center overflow-hidden rounded-field text-xs text-field-foreground shadow-field"
    :class="editing ? 'bg-field-edit' : flat ? 'bg-transparent' : hovered ? 'bg-field-inset-hover' : 'bg-field-inset'"
    @click="!flat && !editing && edit.start()" @dblclick="flat && !editing && edit.start()" @field-edit="edit.start"
    v-bind="handlers" @pointerenter="hovered = true" @pointerleave="hovered = false">
    <input v-if="editing" ref="input" v-model="draft" class="h-full w-full min-w-0 bg-transparent px-2 text-xs text-field-foreground outline-none"
      :class="error && 'text-fail'" :title="error" @keydown="edit.onKey" @blur="edit.onBlur">
    <span v-else class="truncate px-2" :class="flat && 'cursor-default'">{{ format(modelValue) }}</span>
  </div>
</template>
