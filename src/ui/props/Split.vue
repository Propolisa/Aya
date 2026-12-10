<script setup>
// Blender's property split: the label right-aligned in a fixed left column, the value beside it, so values line up down
// a panel. The label slot overrides label; a checkbox leaves it empty and carries its own text. Too narrow for both
// (a phone's side area), the label goes above its value.
import { computed, useSlots } from 'vue';

const props = defineProps({ label: String });
const slots = useSlots();
const named = computed(() => !!props.label || !!slots.label);
</script>

<template>
  <div class="@container min-w-0">
    <div class="flex min-w-0 items-start @max-[10rem]:flex-col">
      <span class="w-(--split-label) shrink-0 truncate pr-(--split-gap) text-right text-xs leading-(--row) text-label @max-[10rem]:w-full @max-[10rem]:pr-0 @max-[10rem]:text-left"
        :class="!named && '@max-[10rem]:hidden'"><slot name="label">{{ label }}</slot></span>
      <div class="flex w-full min-w-0 flex-1 gap-1"><slot /></div>
    </div>
  </div>
</template>
