<script setup>
// Every field of an object, a row each, in the order its schema lists them; `skip` leaves some out (a datablock's id).
import { computed } from 'vue';
import Row from './Row.vue';
import { childPath, shapeOf } from './schema.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: Object, path: String, label: String, skip: { type: Array, default: () => ['id'] } });
const emit = defineEmits(['preview', 'commit', 'cancel']);
const fields = computed(() => shapeOf(props.schema).filter(([key]) => !props.skip.includes(key)));
</script>

<template>
  <div class="flex min-w-0 flex-1 flex-col gap-1">
    <Row v-for="[key, s] in fields" :key="key" :name="key" :schema="s" :model-value="modelValue?.[key]" :path="childPath(path, key)"
      @preview="(v, k = []) => emit('preview', v, [key, ...k])" @commit="(v, k = []) => emit('commit', v, [key, ...k])" @cancel="emit('cancel')" />
  </div>
</template>
