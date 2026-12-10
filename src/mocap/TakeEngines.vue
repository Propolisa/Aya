<script setup>
// A re-read's engines (Custom), as the Engines panel picks them, for the take its dialog names: a choice its cameras
// can't run greyed, with why.
import { computed } from 'vue';
import { state } from '@/aya.js';
import { dialog } from '@/ui/dialog.js';
import EnginesSetup from './EnginesSetup.vue';
import { camerasOf, takesOf } from './takes.js';

const props = defineProps({ modelValue: { type: Object, default: () => ({}) } });
const emit = defineEmits(['commit']);
const setup = computed(() => { const input = dialog.value?.input; return { engines: props.modelValue, model: input?.settings?.model, calibrated: camerasOf(takesOf(state.value)[input?.take]) }; });
const pick = (part, id) => emit('commit', { ...props.modelValue, [part]: id });
</script>

<template>
  <EnginesSetup :setup="setup" @pick="pick" />
</template>
