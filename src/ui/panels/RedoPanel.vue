<script setup>
// The redo panel in an area's bottom-left, as Blender's: after an operation run in this area, its name; open it (or
// press F9) for its settings, and each change runs it again in place of the first run. A command may define
// `readout()`, a line on what its last run did (Convert's keys and error), shown under them.
import { computed } from 'vue';
import { ChevronDown, ChevronRight } from '@lucide/vue';
import { commands } from '@/core/commands.js';
import { setAt } from '@/core/paths.js';
import { failure } from '@/aya.js';
import ObjectField from '@/ui/props/ObjectField.vue';
import { labelOf } from '@/ui/input/invoke.js';
import { adjust, inputOf, lastOperation, redo, shownIn } from './redo.js';

const props = defineProps({ area: { type: null, required: true } });
const op = lastOperation;
const shown = computed(() => shownIn(op.value, props.area));
const command = computed(() => commands.get(op.value.name));
const input = computed(() => inputOf(op.value));
const change = (value, keys) => adjust(setAt(input.value, keys, value));
</script>

<template>
  <div v-if="shown" class="bl-ui absolute bottom-(--panel-gap) left-(--panel-gap) z-20 flex w-72 max-w-[calc(100%-2*var(--panel-gap))] flex-col rounded-panel bg-panel text-xs shadow-lg" aria-label="Adjust Last Operation">
    <header class="flex h-(--panel-header-height) cursor-default select-none items-center gap-1 rounded-panel bg-panel-header px-1 text-panel-title" :class="redo.open && 'rounded-b-none'" @click="redo.open = !redo.open">
      <component :is="redo.open ? ChevronDown : ChevronRight" class="size-3.5 shrink-0 opacity-80" />
      <span class="truncate">{{ labelOf(op.name) }}</span>
    </header>
    <div v-if="redo.open" class="flex flex-col gap-(--panel-gap) p-(--panel-pad)">
      <ObjectField :schema="command.input" :model-value="input" :skip="[]" @commit="change" />
      <p v-if="!failure && command.readout?.()" class="m-0 text-muted-foreground">{{ command.readout() }}</p>
      <p v-if="failure" class="m-0 text-fail">{{ failure }}</p>
    </div>
  </div>
</template>
