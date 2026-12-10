<script setup>
// A choice as Blender's dropdown: click to list the options under it, Ctrl wheel to step through them.
import { computed, ref } from 'vue';
import { ChevronDown } from '@lucide/vue';
import { describeOption, nameOption, optionsOf, unavailableOf } from './schema.js';
import { useButton } from './button.js';
import { openMenu } from '@/ui/menu.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: null, label: String, path: String });
const emit = defineEmits(['commit']);
const root = ref(null);
const options = computed(() => optionsOf(props.schema));
const commit = (v) => emit('commit', v);
const handlers = useButton({ get path() { return props.path; }, get schema() { return props.schema; }, get label() { return props.label; },
  get value() { return props.modelValue; }, commit });

const open = () => openMenu(options.value.map((option) => ({ label: nameOption(props.schema, option), describe: describeOption(props.schema, option), checked: option === props.modelValue, disabled: unavailableOf(props.schema).includes(option), run: () => commit(option) })),
  root.value, { title: props.label });
function onWheel(e) {
  if (!e.ctrlKey) return;
  e.preventDefault();
  const list = options.value, at = list.indexOf(props.modelValue) + (e.deltaY < 0 ? -1 : 1);
  if (list[at] !== undefined) commit(list[at]);
}
</script>

<template>
  <div ref="root" role="combobox" :aria-label="label" class="flex h-(--row) min-w-0 flex-1 cursor-default select-none items-center gap-1 overflow-hidden rounded-field bg-field pl-2 pr-1 text-xs text-field-foreground shadow-field hover:bg-field-hover"
    @click="open" @wheel="onWheel" v-bind="handlers">
    <span class="min-w-0 flex-1 truncate">{{ modelValue === undefined ? '' : nameOption(schema, modelValue) }}</span>
    <ChevronDown class="size-3.5 shrink-0 opacity-70" />
  </div>
</template>
