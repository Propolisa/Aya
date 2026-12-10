<script>
// the drag that started on a checkbox: the value it sets and the fields it has crossed
let toggling = null;
</script>

<script setup>
// A checkbox as Blender's: a click toggles it, and dragging on across other checkboxes sets them all the same, as one
// undo step.
import { Check } from '@lucide/vue';
import { useButton } from './button.js';
import { beginGesture, endGesture } from './edit.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: Boolean, label: String, path: String });
const emit = defineEmits(['preview', 'commit']);
const self = {};
const handlers = useButton({ get path() { return props.path; }, get schema() { return props.schema; }, get label() { return props.label; },
  get value() { return props.modelValue; }, commit: (v) => emit('commit', v) });

function join() {
  const { value } = toggling;
  toggling.crossed.set(self, () => emit('commit', value));
  emit('preview', value);
}
function end() {
  const { crossed } = toggling;
  toggling = null;
  crossed.forEach((commit) => commit());
  endGesture();
}
function onPointerDown(e) {
  if (e.button !== 0) return;
  e.preventDefault();
  beginGesture();
  toggling = { value: !props.modelValue, crossed: new Map() };
  join();
  addEventListener('pointerup', end, { once: true });
}
function onPointerEnter() {
  if (toggling && !toggling.crossed.has(self)) join();
}
</script>

<template>
  <div role="checkbox" :aria-checked="!!modelValue" :aria-label="label" class="group flex h-(--row) min-w-0 cursor-default select-none items-center gap-1.5 text-xs text-field-foreground"
    v-bind="handlers" @pointerdown="onPointerDown" @pointerenter="onPointerEnter">
    <span class="flex size-3.5 shrink-0 items-center justify-center rounded-sm shadow-field" :class="modelValue ? 'bg-selection text-selection-foreground' : 'bg-field group-hover:bg-field-hover'">
      <Check v-if="modelValue" class="size-3" :stroke-width="3" />
    </span>
    <span v-if="label" class="truncate">{{ label }}</span>
  </div>
</template>
