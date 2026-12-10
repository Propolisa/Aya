<script setup>
// Named entries (a record, like an action's axes): a row per entry with its key as the label and - to remove it, and a
// field to add a key.
import { computed, ref } from 'vue';
import { X } from '@lucide/vue';
import Field from './Field.vue';
import Split from './Split.vue';
import { childPath, defaultOf, valueSchemaOf } from './schema.js';
import { vTip } from '@/ui/panels/tooltip.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: Object, path: String, label: String });
const emit = defineEmits(['preview', 'commit', 'cancel']);
const entries = computed(() => Object.entries(props.modelValue ?? {}));
const valueSchema = computed(() => valueSchemaOf(props.schema));
const newKey = ref('');

function add() {
  const key = newKey.value.trim();
  if (!key || key in (props.modelValue ?? {})) return;
  emit('commit', { ...props.modelValue, [key]: defaultOf(valueSchema.value) });
  newKey.value = '';
}
const remove = (key) => { const { [key]: gone, ...rest } = props.modelValue; emit('commit', rest); };
</script>

<template>
  <div class="flex min-w-0 flex-1 flex-col gap-1">
    <Split v-for="[key, value] in entries" :key="key" :label="key">
      <Field :schema="valueSchema" :model-value="value" :path="childPath(path, key)" :label="key"
        @preview="(v, k = []) => emit('preview', v, [key, ...k])" @commit="(v, k = []) => emit('commit', v, [key, ...k])" @cancel="emit('cancel')" />
      <button v-tip="{ label: 'Remove', description: `Remove ${key}` }" type="button" class="flex size-(--row) shrink-0 items-center justify-center rounded-field text-label hover:bg-field-hover" @click="remove(key)">
        <X class="size-3.5" />
      </button>
    </Split>
    <Split>
      <input v-model="newKey" v-tip="{ label: 'Add', description: 'Type a name and press Enter to add an entry' }" placeholder="New name" aria-label="New name"
        class="h-(--row) min-w-0 flex-1 rounded-field bg-field-inset px-2 text-xs text-field-foreground outline-none placeholder:text-label focus:bg-field-edit"
        @keydown.enter="add" @keydown.stop>
    </Split>
  </div>
</template>
