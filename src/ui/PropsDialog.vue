<script setup>
// A command's input as a form at the pointer, as Blender's props dialog.
import { computed, onMounted, ref } from 'vue';
import { Button } from '@/components/ui/button';
import InputForm from '@/ui/props/InputForm.vue';
import { inputIssues } from '@/core/refs.js';
import { state } from '@/aya.js';
import { closeDialog, confirm, previewOf } from './dialog.js';

const props = defineProps({ dialog: { type: Object, required: true } });
const MARGIN = 8;
const blocked = computed(() => Object.keys(inputIssues(props.dialog.schema, props.dialog.input, state.value)).length > 0);
const preview = computed(() => previewOf(props.dialog));
const required = computed(() => Object.values(props.dialog.schema.shape).some((s) => !s.safeParse(undefined).success));
const root = ref(null), style = ref({ left: '-100vw', top: '0px' });
onMounted(() => {
  const { x, y } = props.dialog.at, w = root.value.offsetWidth, h = root.value.offsetHeight;
  style.value = { left: `${Math.max(MARGIN, Math.min(x - w / 2, innerWidth - w - MARGIN))}px`, top: `${Math.max(MARGIN, Math.min(y - 16, innerHeight - h - MARGIN))}px` };
  root.value.querySelector('input, select, textarea')?.focus();
});
</script>

<template>
  <div ref="root" data-dialog role="dialog" :aria-label="dialog.label" :style="style"
    class="bl-ui fixed z-50 flex max-h-[80vh] w-96 max-w-[calc(100vw-16px)] flex-col gap-2 rounded-md border bg-popover p-3 text-xs text-popover-foreground shadow-lg">
    <div>
      <div class="font-semibold">{{ dialog.label }}</div>
      <div class="text-muted-foreground">{{ dialog.describe }}</div>
    </div>
    <InputForm v-model="dialog.input" :schema="dialog.schema" class="min-h-0 overflow-y-auto" />
    <p v-if="preview" class="m-0 rounded-sm bg-secondary px-2 py-1" aria-live="polite">{{ preview }}</p>
    <div class="flex items-center gap-2">
      <Button size="xs" :disabled="blocked" @click="confirm">{{ dialog.result === undefined ? 'OK' : 'Again' }}</Button>
      <Button size="xs" variant="ghost" @click="closeDialog">{{ dialog.result === undefined ? 'Cancel' : 'Close' }}</Button>
      <span v-if="required" class="ml-auto text-label"><span class="text-fail">*</span> required</span>
    </div>
    <p v-if="dialog.error" class="m-0 text-fail">{{ dialog.error }}</p>
    <pre v-if="dialog.result !== undefined" class="m-0 min-h-0 overflow-auto rounded-sm bg-secondary p-2 text-ui-sm whitespace-pre-wrap">{{ dialog.result }}</pre>
  </div>
</template>
