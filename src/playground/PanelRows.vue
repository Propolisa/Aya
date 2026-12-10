<script setup>
// The stage's controls in Blender's property split: a checkbox with its text in the value column, a slider as a field
// filled to its value with the value inside, a dropdown as a field. Ids are what the stage binds to.
import { ChevronDown } from '@lucide/vue';
import Split from '@/ui/props/Split.vue';
import { playing } from './character.js';
import { invoke } from '@/ui/input/invoke.js';

defineProps({ rows: { type: Array, required: true } });
// a dropdown with a command: a person's pick runs it (its question first), not the stage's own listener; the command sets
// the value itself
function pick(r, e) {
  if (!r.command || !e.isTrusted) return;
  e.stopPropagation(); const value = e.target.value; e.target.value = e.target.dataset.was ?? e.target.value;
  invoke(r.command, { [r.select]: value });
}
</script>

<template>
  <template v-for="(r, i) in rows" :key="i">
    <Split v-if="r.check" :title="r.title">
      <label class="flex h-(--row) min-w-0 cursor-default select-none items-center gap-1.5 text-xs text-field-foreground">
        <input :id="r.check" type="checkbox" :checked="r.on" class="field-check relative size-3.5 shrink-0 appearance-none rounded-sm bg-field shadow-field hover:bg-field-hover checked:bg-selection">
        <span class="truncate">{{ r.label }}</span>
      </label>
    </Split>
    <Split v-else-if="r.range" :label="r.label" :title="r.title">
      <span class="relative flex h-(--row) min-w-0 flex-1 items-center text-xs text-field-foreground">
        <input :id="r.range" type="range" :min="r.min" :max="r.max" :step="r.step ?? 1" :value="r.value" :aria-label="r.label" class="absolute inset-0 w-full">
        <output :id="`${r.range}Value`" class="pointer-events-none relative w-full truncate px-2.5 text-center tabular-nums">{{ r.out }}</output>
      </span>
    </Split>
    <Split v-else-if="r.select" :label="r.label" :title="r.title">
      <span class="relative flex min-w-0 flex-1" @focusin.capture="$event.target.dataset.was = $event.target.value" @change.capture="pick(r, $event)">
        <select :id="r.select" class="h-(--row) w-full min-w-0 appearance-none rounded-field bg-field pr-5 pl-2 text-xs text-field-foreground shadow-field outline-none hover:bg-field-hover"><option v-for="[v, t] in r.options" :key="v" :value="v">{{ t }}</option></select>
        <ChevronDown class="pointer-events-none absolute top-1/2 right-1 size-3.5 -translate-y-1/2 opacity-70" />
      </span>
    </Split>
    <div v-else-if="r.buttons" class="flex gap-1.5">
      <button v-for="[id, text, off] in r.buttons" :id="id" :key="id" type="button" :disabled="off" class="action">{{ text }}</button>
    </div>
    <p v-else-if="r.note" class="m-0 text-xs leading-relaxed text-label">{{ r.note }}</p>
    <component :is="r.el" v-else :id="r.id" :multiple="r.multiple" :class="r.class" />
  </template>
</template>
