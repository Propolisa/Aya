<script setup>
// A fold-out section inside a panel, as Blender's layout.panel(): a header with a disclosure chevron over its rows,
// indented. Open or closed is view state, kept by `id` (a data path) for as long as the page runs. `check` puts a
// checkbox in the header, as Blender's sub-panels that turn on what they set; its rows dim while it is off.
import { computed } from 'vue';
import { Check, ChevronDown, ChevronRight } from '@lucide/vue';
import { folds } from './folds.js';

const props = defineProps({ id: { type: String, required: true }, label: { type: String, required: true }, closed: Boolean, check: { type: Boolean, default: undefined } });
const emit = defineEmits(['check']);
const open = computed({ get: () => folds[props.id] ?? !props.closed, set: (v) => { folds[props.id] = v; } });
</script>

<template>
  <div class="flex min-w-0 flex-col">
    <div class="flex h-(--row) min-w-0 items-center gap-1 border-t border-border/60 text-xs text-panel-title">
      <button type="button" class="flex min-w-0 flex-1 items-center gap-1 text-left" :aria-expanded="open" @click="open = !open">
        <component :is="open ? ChevronDown : ChevronRight" class="size-3.5 shrink-0 opacity-80" />
        <span v-if="check !== undefined" role="checkbox" :aria-checked="check" :aria-label="label" :class="['grid size-3.5 shrink-0 place-items-center rounded-sm', check ? 'bg-selection text-selection-foreground' : 'bg-field hover:bg-field-hover']"
          @click.stop="emit('check', !check)"><Check v-if="check" class="size-3" :stroke-width="3" /></span>
        <span class="truncate">{{ label }}</span>
      </button>
      <slot name="actions" />
    </div>
    <div v-if="open" :class="['flex min-w-0 flex-col gap-1 pb-1 pl-(--subpanel-indent)', check === false && 'opacity-50']"><slot /></div>
  </div>
</template>
