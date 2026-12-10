<script setup>
// A list as Blender's UI list: a box of rows with the active one highlighted, and + and - beside it to add an item
// (typing into it at once) or remove the active one; double-click a text row to edit it.
import { computed, nextTick, ref } from 'vue';
import { Minus, Plus } from '@lucide/vue';
import Field from './Field.vue';
import { childPath, defaultOf, elementOf } from './schema.js';
import { vTip } from '@/ui/panels/tooltip.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: Array, path: String, label: String });
const emit = defineEmits(['preview', 'commit', 'cancel']);
const active = ref(0), box = ref(null);
const items = computed(() => props.modelValue ?? []);

async function add() {
  emit('commit', [...items.value, defaultOf(elementOf(props.schema, items.value.length))]);
  active.value = items.value.length;
  await nextTick();
  [...box.value.querySelectorAll('[data-editable]')].at(-1)?.dispatchEvent(new Event('field-edit'));
}
function remove() {
  emit('commit', items.value.filter((_, i) => i !== active.value));
  active.value = Math.max(0, Math.min(active.value, items.value.length - 2));
}
</script>

<template>
  <div class="flex min-w-0 flex-1 gap-1">
    <div ref="box" role="listbox" :aria-label="label" class="flex max-h-60 min-h-(--row) min-w-0 flex-1 flex-col overflow-y-auto rounded-field bg-field-inset p-0.5">
      <div v-for="(item, i) in items" :key="i" role="option" :aria-selected="i === active" class="shrink-0 rounded-field"
        :class="i === active ? 'bg-selection-muted' : 'hover:bg-field-inset-hover'" @pointerdown="active = i">
        <Field :schema="elementOf(schema, i)" :model-value="item" :path="childPath(path, i)" :label="`${label ?? ''} ${i + 1}`.trim()" flat
          @preview="(v, k = []) => emit('preview', v, [i, ...k])" @commit="(v, k = []) => emit('commit', v, [i, ...k])" @cancel="emit('cancel')" />
      </div>
    </div>
    <div class="flex flex-col gap-px">
      <button v-tip="{ label: 'Add Item', description: `Add an item to ${label ?? 'the list'}` }" type="button" class="flex size-(--row) items-center justify-center rounded-field rounded-b-none bg-field hover:bg-field-hover" @click="add">
        <Plus class="size-3.5" />
      </button>
      <button v-tip="{ label: 'Remove Item', description: 'Remove the active item' }" type="button" class="flex size-(--row) items-center justify-center rounded-field rounded-t-none bg-field hover:bg-field-hover disabled:opacity-40" :disabled="!items.length" @click="remove">
        <Minus class="size-3.5" />
      </button>
    </div>
  </div>
</template>
