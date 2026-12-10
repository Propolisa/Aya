<script setup>
// Proportional and Temporal Editing in a header, as Blender's: each a toggle beside its falloff, whose popover holds its
// options and the falloffs (tool-settings.js)
import { Check, ChevronDown, CircleDot, Clock } from '@lucide/vue';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import NumberField from '@/ui/props/NumberField.vue';
import { liveSetting } from '@/ui/props/live.js';
import FalloffIcon from './FalloffIcon.vue';
import { FALLOFFS, ToolSettings, toolSettings } from './tool-settings.js';

const attempt = (name, input) => run(name, input).catch(() => {});
const S = ToolSettings.shape;
const GROUPS = [
  { on: 'proportional', icon: CircleDot, key: 'O', falloff: 'proportionalFalloff', size: 'proportionalSize', options: ['proportionalConnected', 'proportionalProjected'] },
  { on: 'temporal', icon: Clock, key: 'Shift Alt O', falloff: 'temporalFalloff', size: 'temporalSize', options: ['temporalAlongPath'], numbers: ['toleranceCm', 'toleranceDeg'] },
];
const describe = (k) => S[k].meta().description;
const title = (k) => S[k].meta().title;
const toggle = (on) => ['grid h-row w-6 place-items-center', on ? 'bg-selection text-selection-foreground' : 'bg-widget text-foreground hover:bg-widget-hover'];
const live = liveSetting(toolSettings, (key, value) => attempt('tool.settings_set', { [key]: value }));
const sizeSchema = (g) => (g.on === 'temporal' && toolSettings.temporalAlongPath ? S[g.size].meta({ ...S[g.size].meta(), unit: 'm' }) : S[g.size]);
</script>

<template>
  <div class="flex gap-1.5" data-proportional-header>
    <div v-for="g in GROUPS" :key="g.on" class="flex gap-px" :data-tool-setting="g.on">
      <button v-tip="{ command: 'tool.settings_toggle', input: { setting: g.on }, label: title(g.on), description: describe(g.on) }" type="button" :aria-pressed="toolSettings[g.on]"
        :class="[toggle(toolSettings[g.on]), 'rounded-l-widget']" @click="attempt('tool.settings_toggle', { setting: g.on })"><component :is="g.icon" class="size-3.5" /></button>
      <Popover>
        <PopoverTrigger as-child>
          <button v-tip="{ label: title(g.falloff), description: describe(g.falloff) }" type="button" :data-falloff="toolSettings[g.falloff]"
            :class="['flex h-row items-center gap-0.5 rounded-r-widget bg-widget px-1 hover:bg-widget-hover', !toolSettings[g.on] && 'opacity-60']">
            <FalloffIcon :falloff="toolSettings[g.falloff]" /><ChevronDown class="size-3" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="center" :side-offset="4" class="bl-ui flex w-56 flex-col gap-0.5 bg-menu p-2 text-ui text-menu-foreground">
          <div class="pb-1 font-medium">{{ title(g.on) }}</div>
          <button v-for="k in g.options" :key="k" v-tip="{ command: 'tool.settings_toggle', input: { setting: k }, label: title(k), description: describe(k) }" type="button" role="checkbox" :aria-checked="toolSettings[k]"
            class="group flex h-row items-center gap-1.5 rounded-widget px-1 text-left hover:bg-widget" @click="attempt('tool.settings_toggle', { setting: k })">
            <span :class="['grid size-3.5 place-items-center rounded-sm', toolSettings[k] ? 'bg-selection text-selection-foreground' : 'bg-field group-hover:bg-field-hover']"><Check v-if="toolSettings[k]" class="size-3" :stroke-width="3" /></span>{{ title(k) }}
          </button>
          <NumberField class="my-1" :schema="sizeSchema(g)" :model-value="toolSettings[g.size]" :label="title(g.size)" v-bind="live(g.size)" />
          <NumberField v-for="k in g.numbers ?? []" :key="k" v-tip="{ label: title(k), description: describe(k) }" class="mb-1" :schema="S[k]" :model-value="toolSettings[k]" :label="title(k)" v-bind="live(k)" />
          <div class="border-t border-border/60 pt-1"></div>
          <button v-for="(f, id) in FALLOFFS" :key="id" v-tip="{ command: 'tool.settings_set', input: { [g.falloff]: id }, label: f.label }" type="button" role="menuitemradio" :aria-checked="toolSettings[g.falloff] === id"
            :class="['flex h-row items-center gap-1.5 rounded-widget px-1 text-left', toolSettings[g.falloff] === id ? 'bg-selection text-selection-foreground' : 'hover:bg-widget']"
            @click="attempt('tool.settings_set', { [g.falloff]: id })"><FalloffIcon :falloff="id" />{{ f.label }}</button>
        </PopoverContent>
      </Popover>
    </div>
  </div>
</template>
