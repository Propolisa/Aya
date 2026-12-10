<script setup>
// A property as Blender's split layout draws it: its label on the left, its widget on the right. A checkbox carries its
// own label; a group of fields folds out under its label (layout.panel); a list, record or vector has its label above
// it, a vector's with a colon as Blender's. text or the label slot overrides the label;
// '' leaves it out. A value a linked datablock overrides is marked, as Blender colors an overridden property.
import { computed } from 'vue';
import Field from './Field.vue';
import Split from './Split.vue';
import LayoutPanel from './LayoutPanel.vue';
import { metaOf } from '@/core/doc.js';
import { describe, kindOf, labelOf } from './schema.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { overriddenAt } from '@/core/library.js';
import { parsePath } from '@/core/paths.js';
import { state } from '@/aya.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: null, path: String, name: { type: [String, Number], required: true }, text: String });
const emit = defineEmits(['preview', 'commit', 'cancel']);
const named = computed(() => labelOf(props.name, props.schema)), label = computed(() => props.text ?? named.value);
const kind = computed(() => kindOf(props.schema));
const stacked = computed(() => ['list', 'record', 'vector'].includes(kind.value));
const heading = computed(() => (kind.value === 'vector' && label.value ? `${label.value}:` : label.value));
const overridden = computed(() => (!!props.path && overriddenAt(state.value, parsePath(props.path))) || undefined);
// (a text drawn without its label names its value, which a narrow field may cut short)
const tip = () => ({ label: label.value || (kind.value === 'text' && props.modelValue) || named.value, description: describe(props.schema), path: props.path });
const on = { onPreview: (...a) => emit('preview', ...a), onCommit: (...a) => emit('commit', ...a), onCancel: () => emit('cancel') };
</script>

<template>
  <Field v-if="text === ''" v-tip="tip" :schema :model-value :path :label="named" :data-overridden="overridden" v-bind="on" />
  <LayoutPanel v-else-if="kind === 'object'" :id="path ?? String(name)" :label="label || named" :closed="!!metaOf(schema).closed" :data-overridden="overridden">
    <Field :schema :model-value :path :label v-bind="on" />
  </LayoutPanel>
  <div v-else-if="stacked" class="flex min-w-0 flex-col gap-1" :data-overridden="overridden">
    <span v-tip="tip" class="truncate text-xs text-label">{{ heading }}</span>
    <Field :schema :model-value :path :label v-bind="on" />
  </div>
  <Split v-else :label="kind === 'boolean' ? '' : label">
    <template v-if="$slots.label" #label><slot name="label" /></template>
    <Field v-tip="tip" :schema :model-value :path :label :data-overridden="overridden" v-bind="on" />
  </Split>
</template>
