<script setup>
// An editor's tools as Blender's toolbar draws them: a column of icon buttons, the active one highlighted, groups apart,
// their names beside them once the region is wide enough. A tool still to come shows dimmed.
import { computed } from 'vue';
import { run } from '@/aya.js';
import { activeTool, toolsOf } from '@/ui/tools.commands.js';
import { vTip } from './tooltip.js';

const props = defineProps({ panel: { type: Object, required: true } });
const groups = computed(() => Object.values(Object.groupBy(toolsOf(props.panel.editor), (t) => t.group ?? '')));
const active = computed(() => activeTool(props.panel.editor)?.id);
const tipOf = (t) => (t.placeholder ? { label: t.label, description: `${t.describe} Coming later.` } : { command: 'wm.tool_set_by_id', input: { name: t.id }, label: t.label, description: t.describe });
const choose = (t) => { if (!t.placeholder) run('wm.tool_set_by_id', { name: t.id }).catch(() => {}); };
</script>

<template>
  <div class="@container flex flex-col gap-1.5">
    <div v-for="(group, i) in groups" :key="i" class="flex flex-col gap-px">
      <button v-for="t in group" :key="t.id" v-tip="tipOf(t)" type="button" :aria-pressed="t.id === active" :aria-disabled="t.placeholder"
        :class="['flex h-8 items-center gap-2 rounded-widget px-1.5 text-left', t.id === active ? 'bg-selection text-selection-foreground' : 'text-foreground hover:bg-widget',
                 t.placeholder && 'cursor-default opacity-40 hover:bg-transparent']" @click="choose(t)">
        <component :is="t.icon" class="size-4.5 shrink-0" />
        <span class="hidden truncate @min-[6rem]:inline">{{ t.label }}</span>
      </button>
    </div>
  </div>
</template>
