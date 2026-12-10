<script setup>
// Preferences > Input > Bindings: each action down the side, with what binds it on each kind of device across. Click a
// control to rebind it to the next key, button or stick pressed (a touch widget is picked from a list); each device's
// preset is chosen above its column, and Reset to Preset brings it back. Bindings the project changed show as overridden.
import { computed, ref } from 'vue';
import { ChevronDown, RotateCcw } from '@lucide/vue';
import { doc, run, state } from '@/aya.js';
import { overriddenAt } from '@/core/library.js';
import { openMenu } from '@/ui/menu.js';
import { invoke } from '@/ui/input/invoke.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { actions } from './actions.js';
import { DEVICES, TOUCH, controlName } from './controls.js';
import { modifiers } from './modifiers.js';
import { triggers } from './triggers.js';
import { INPUT_PRESETS } from './presets.js';
import { changedIn, playMap } from './input.commands.js';
import { captureControl } from './capture.js';

const attempt = (name, input) => run(name, input).catch(() => {});
const columns = computed(() => Object.keys(DEVICES).map((device) => {
  const map = playMap(state.value, device), own = !!state.value.inputmaps?.[map.id];
  return { device, map, own, preset: map.link?.id ?? (own ? null : map.id), changed: own && changedIn(doc, map.id) };
}));
const rows = computed(() => [...actions.values()].map((action) => ({ action, cells: columns.value.map((c) => c.map.bindings.flatMap((binding, i) => (binding.action === action.id
  ? [{ binding, overridden: binding.controls.map((_, k) => c.own && overriddenAt(state.value, ['inputmaps', c.map.id, 'bindings', i, 'controls', k])) }] : []))) })));

const presetName = (id) => INPUT_PRESETS[id]?.name ?? 'Own';
const choosePreset = (c, e) => openMenu(Object.entries(INPUT_PRESETS).filter(([, p]) => p.device === c.device)
  .map(([id, p]) => ({ label: p.name, checked: id === c.preset, run: () => invoke('input.preset_apply', { device: c.device, preset: id }, { x: e.clientX, y: e.clientY }) })), e.currentTarget, { title: DEVICES[c.device].label });

const capturing = ref(null), CAPTURE = { keyboard: 'Press a key', gamepad: 'Press a button' };
const keyOf = (c, binding, k) => `${c.device} ${binding.name} ${k}`;
function rebind(c, binding, k, e) {
  const input = (to) => to && attempt('input.binding_set', { device: c.device, binding: binding.name, control: k, to });
  if (c.device === 'touch') return openMenu([...Object.keys(TOUCH), 'drag'].map((w) => ({ label: controlName(`touch/${w}`), checked: binding.controls[k] === `touch/${w}`, run: () => input(`touch/${w}`) })), e.currentTarget, { title: 'Touch Control' });
  capturing.value = keyOf(c, binding, k);
  captureControl(c.device, e.currentTarget, (to) => { capturing.value = null; input(to); });
}
const describeBinding = (b) => [triggers.get(b.trigger.kind)?.label, ...b.modifiers.map((m) => modifiers.get(m.kind)?.label ?? m.kind)].filter(Boolean).join(', ');
const BUTTON = 'ui-button shrink-0';
</script>

<template>
  <div class="grid min-w-0 grid-cols-[minmax(4.5rem,0.7fr)_repeat(3,minmax(0,1fr))] items-start gap-x-1.5 gap-y-1">
    <span></span>
    <div v-for="c in columns" :key="c.device" class="flex min-w-0 flex-col gap-1">
      <span class="truncate text-label">{{ DEVICES[c.device].label }}</span>
      <div class="flex min-w-0 gap-1">
        <button v-tip="{ label: 'Preset', description: `The ${DEVICES[c.device].label} bindings Play starts from`, command: 'input.preset_apply' }" type="button" :aria-label="`${DEVICES[c.device].label} preset`"
          class="flex h-(--row) min-w-0 flex-1 items-center rounded-field bg-field px-2 text-left text-field-foreground hover:bg-field-hover" @click="choosePreset(c, $event)">
          <span class="min-w-0 flex-1 truncate">{{ presetName(c.preset) }}</span><ChevronDown class="size-3.5 shrink-0 opacity-70" />
        </button>
        <button v-if="c.changed" v-tip="{ command: 'input.preset_apply', label: 'Reset to Preset', description: 'Forget the bindings changed in this project' }" type="button"
          :aria-label="`Reset ${DEVICES[c.device].label} to its preset`" :class="BUTTON" @click="invoke('input.preset_apply', { device: c.device, preset: c.preset }, { x: $event.clientX, y: $event.clientY })"><RotateCcw class="size-3" /></button>
      </div>
    </div>
    <template v-for="r in rows" :key="r.action.id">
      <span v-tip="{ label: r.action.label, description: `${r.action.describe} (${r.action.type})`, path: r.action.id }" class="flex h-(--row) items-center truncate text-label">{{ r.action.label }}</span>
      <div v-for="(cell, ci) in r.cells" :key="ci" class="flex min-w-0 flex-wrap items-center gap-1">
        <span v-if="!cell.length" class="flex h-(--row) items-center px-1 text-label">None</span>
        <div v-for="{ binding, overridden } in cell" :key="binding.name" v-tip="{ label: binding.name, description: describeBinding(binding) }"
          class="flex min-w-0 flex-wrap items-center gap-px" :data-binding="binding.name">
          <button v-for="(path, k) in binding.controls" :key="k" type="button" :data-overridden="overridden[k] || undefined" :aria-label="`${r.action.label}: ${controlName(path, columns[ci].map.layout)}`"
            :class="['h-(--row) min-w-6 truncate rounded-field px-1.5', capturing === keyOf(columns[ci], binding, k) ? 'bg-select text-text-hi' : 'bg-field text-field-foreground hover:bg-field-hover']"
            @click="rebind(columns[ci], binding, k, $event)">{{ capturing === keyOf(columns[ci], binding, k) ? CAPTURE[columns[ci].device] : controlName(path, columns[ci].map.layout) }}</button>
          <span v-if="binding.trigger.kind !== 'held'" class="px-1 text-ui-sm text-label">{{ triggers.get(binding.trigger.kind)?.label }}</span>
        </div>
      </div>
    </template>
  </div>
</template>
