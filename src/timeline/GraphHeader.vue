<script setup>
// The Graph Editor's header: what it shows (the checks, or the Clip editor's Clip as curves); for checks, the Checks
// popover listing every registered check (what it measures, its unit and limit) with a box to draw it and its settings
// from its schema, and the layout, lanes or overlaid; for a Clip, the channel kind whose components it shows.
import ProportionalHeader from '@/clips/ProportionalHeader.vue';
import WarpedToggle from '@/clips/WarpedToggle.vue';
import { computed } from 'vue';
import { Check, ChevronDown, Rows3, Layers } from '@lucide/vue';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import ObjectField from '@/ui/props/ObjectField.vue';
import { shapeOf } from '@/ui/props/schema.js';
import { checks } from '@/checks/registry.js';
import { chosen, limitOf, settingsOf } from './checks.js';
import { graph } from './graph.js';
import { kindShown, kindsShown } from '@/clips/curves.js';

const attempt = (name, input) => run(name, input).catch(() => {});
// (the quality checks by group, then profiling apart, last)
const groups = computed(() => Object.entries(Object.groupBy([...checks.values()], (c) => c.group ?? 'Checks')).sort(([a], [b]) => (a === 'profile') - (b === 'profile')));
const TITLES = { profile: 'Profiling' };
const on = computed(() => [...checks.keys()].filter((id) => chosen[id]?.on).length);
const hasSettings = (c) => shapeOf(c.settings).length > 0;
const set = (id, value, keys) => attempt('graph.check_set', { check: id, settings: { [keys[0]]: keys.length > 1 ? { ...settingsOf(id)[keys[0]], [keys[1]]: value } : value } });
const LAYOUTS = [{ id: 'lanes', label: 'Lanes', icon: Rows3, describe: 'Each check in a lane of its own, on its own scale' }, { id: 'overlay', label: 'Overlay', icon: Layers, describe: 'All checks in one, each scaled so their limits meet' }];
const MODES = [{ id: 'checks', label: 'Checks', describe: 'The quality checks over the Timeline' }, { id: 'clip', label: 'Clip', describe: "The Clip editor's Clip as its principal components' curves, to edit" }];
const toggle = (active) => ['grid size-row place-items-center', active ? 'bg-selection text-selection-foreground' : 'bg-widget text-foreground hover:bg-widget-hover'];
</script>

<template>
  <div class="contents">
    <div class="ml-1 flex gap-px" role="group" aria-label="Shows">
      <button v-for="m in MODES" :key="m.id" v-tip="{ command: 'graph.mode_set', input: { mode: m.id }, label: m.label, description: m.describe }" type="button"
        :aria-pressed="graph.mode === m.id" :class="[toggle(graph.mode === m.id), 'w-auto px-2 first:rounded-l-widget last:rounded-r-widget']" @click="attempt('graph.mode_set', { mode: m.id })">{{ m.label }}</button>
    </div>
    <div v-if="graph.mode === 'clip'" class="ml-2 flex gap-px" role="group" aria-label="Kind">
      <button v-for="k in kindsShown" :key="k" type="button" :aria-pressed="kindShown === k" :class="[toggle(kindShown === k), 'w-auto px-2 capitalize first:rounded-l-widget last:rounded-r-widget']"
        @click="attempt('graph.mode_set', { mode: 'clip', kind: k })">{{ k }}</button>
    </div>
    <WarpedToggle v-if="graph.mode === 'clip'" label />
    <Popover v-if="graph.mode === 'checks'">
      <PopoverTrigger as-child>
        <button v-tip="{ label: 'Checks', description: 'Choose the quality checks and profiling timers drawn, and set them' }" type="button" class="ml-1 flex h-row items-center gap-1 rounded-widget bg-widget px-2 hover:bg-widget-hover">
          Checks<span v-if="on" class="text-muted-foreground tabular-nums">{{ on }}</span><ChevronDown class="size-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" :side-offset="4" class="bl-ui flex max-h-[70vh] w-80 flex-col gap-2 overflow-y-auto bg-menu p-2 text-ui text-menu-foreground">
        <div class="font-medium">Checks</div>
        <p v-if="!checks.size" class="m-0 text-menu-muted">No checks are registered.</p>
        <section v-for="[group, list] in groups" :key="group" class="flex flex-col gap-1">
          <div :class="['text-ui-sm text-menu-muted', group === 'profile' && 'mt-1 border-t border-outline pt-2']">{{ TITLES[group] ?? group }}</div>
          <div v-for="c in list" :key="c.id" class="flex flex-col gap-1">
            <button v-tip="{ label: c.label, description: c.describe, command: 'graph.check_set' }" type="button" role="checkbox" :aria-checked="!!chosen[c.id]?.on"
              class="group flex h-row items-center gap-1.5 rounded-widget px-1 text-left hover:bg-widget" @click="attempt('graph.check_set', { check: c.id, on: !chosen[c.id]?.on })">
              <span :class="['grid size-3.5 shrink-0 place-items-center rounded-sm', chosen[c.id]?.on ? 'bg-selection text-selection-foreground' : 'bg-field group-hover:bg-field-hover']">
                <Check v-if="chosen[c.id]?.on" class="size-3" :stroke-width="3" />
              </span>
              <span class="min-w-0 flex-1 truncate">{{ c.label }}</span>
              <span class="text-ui-sm text-menu-muted tabular-nums">{{ c.unit }}{{ limitOf(c.id) !== null ? `, limit ${limitOf(c.id)}` : '' }}</span>
            </button>
            <p class="m-0 pl-5 text-ui-sm text-menu-muted">{{ c.describe }}</p>
            <ObjectField v-if="chosen[c.id]?.on && hasSettings(c)" class="pl-5" :schema="c.settings" :model-value="settingsOf(c.id)" @commit="(v, keys) => set(c.id, v, keys)" />
          </div>
        </section>
      </PopoverContent>
    </Popover>
    <span data-spacer class="flex-1"></span>
    <ProportionalHeader v-if="graph.mode === 'clip'" class="mr-1.5" />
    <div v-if="graph.mode === 'checks'" class="flex gap-px" role="group" aria-label="Layout">
      <button v-for="l in LAYOUTS" :key="l.id" v-tip="{ command: 'graph.layout_set', input: { layout: l.id }, label: l.label, description: l.describe }" type="button"
        :aria-pressed="graph.layout === l.id" :class="[toggle(graph.layout === l.id), 'first:rounded-l-widget last:rounded-r-widget']" @click="attempt('graph.layout_set', { layout: l.id })">
        <component :is="l.icon" class="size-3.5" />
      </button>
    </div>
  </div>
</template>
