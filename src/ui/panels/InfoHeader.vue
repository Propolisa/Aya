<script setup>
// The Info editor's header: which kinds of command the log shows (errors always show).
import { filters } from './info.js';
import { vTip } from './tooltip.js';

const KINDS = [['edit', 'Edits', 'Commands that change the project'], ['view', 'Views', 'Commands that change what is shown'], ['read', 'Reads', 'Commands that only look things up']];
</script>

<template>
  <div class="bl-ui flex h-full items-center gap-2 text-xs">
    <div class="flex gap-px" role="group" aria-label="Show">
      <button v-for="[kind, label, description] in KINDS" :key="kind" v-tip="{ label: `Show ${label}`, description }" type="button" :aria-pressed="filters[kind]"
        class="h-(--row) px-2 first:rounded-l-field last:rounded-r-field" :class="filters[kind] ? 'bg-selection text-selection-foreground' : 'bg-field text-field-foreground hover:bg-field-hover'"
        @click="filters[kind] = !filters[kind]">{{ label }}</button>
    </div>
  </div>
</template>
