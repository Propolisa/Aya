<script setup>
// Auto Keying in the Clip editor's header, as Blender's record button beside the transport: lit when on, its set beside
// it (tool-settings.js). A Clip kept otherwise is kept as keys as it keys; one with no body of its own has nothing to key.
import { ChevronDown, Circle } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { openMenu } from '@/ui/menu.js';
import { AUTO_KEY_SETS, ToolSettings, toolSettings } from './tool-settings.js';
import { bodyShown } from './pose-mode.js';

const SCOPE = ToolSettings.shape.autoKeyScope;
const attempt = (name, input) => run(name, input).catch(() => {});
const pickScope = (e) => openMenu(Object.entries(AUTO_KEY_SETS).map(([id, label]) => ({ label, describe: SCOPE.meta().descriptions[id], checked: toolSettings.autoKeyScope === id, run: () => attempt('tool.settings_set', { autoKeyScope: id }) })), e.currentTarget, { title: 'Auto Keying Set' });
</script>

<template>
  <div class="ml-1 flex gap-px" data-auto-key>
    <button v-tip="{ command: 'tool.settings_toggle', input: { setting: 'autoKey' }, label: 'Auto Keying', description: bodyShown ? ToolSettings.shape.autoKey.meta().description : 'This Clip keeps no body of its own to key' }"
      type="button" :disabled="!bodyShown" :aria-pressed="toolSettings.autoKey && !!bodyShown"
      :class="['grid h-row w-6 place-items-center rounded-l-widget disabled:opacity-40', toolSettings.autoKey && bodyShown ? 'bg-selection' : 'bg-widget hover:bg-widget-hover']"
      @click="attempt('tool.settings_toggle', { setting: 'autoKey' })"><Circle class="size-3 text-fail" :fill="toolSettings.autoKey ? 'currentColor' : 'none'" /></button>
    <button v-tip="{ label: 'Auto Keying Set', description: SCOPE.meta().description }" type="button" :disabled="!bodyShown"
      class="flex h-row items-center rounded-r-widget bg-widget px-0.5 hover:bg-widget-hover disabled:opacity-40" @click="pickScope"><ChevronDown class="size-3" /></button>
  </div>
</template>
