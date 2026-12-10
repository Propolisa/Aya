<script setup>
// The Atlas's toolbar: its tools, the active one pressed, as Blender's toolbar lists them.
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { display } from './atlas.js';
import { TOOLS } from './view.js';
import { TOOL_ICONS } from './tools.js';

const use = (tool) => run('atlas.tool', { tool }).catch(() => {});
</script>

<template>
  <div class="flex flex-col gap-px">
    <button v-for="(label, tool) in TOOLS" :key="tool" v-tip="{ command: 'atlas.tool', input: { tool }, label }" type="button" :aria-pressed="display.tool === tool"
      :class="['flex h-row items-center gap-1.5 rounded-widget px-1.5 text-left', display.tool === tool ? 'bg-select text-text-hi' : 'text-foreground hover:bg-widget']" @click="use(tool)">
      <component :is="TOOL_ICONS[tool]" class="size-3.5 shrink-0" />{{ label }}
    </button>
  </div>
</template>
