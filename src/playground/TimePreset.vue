<script setup>
// The Time panel's preset: the one the project's Time links, chosen from the Time presets (time.preset_apply), and Reset
// to Preset once the project changed it. A project without a Time of its own plays Default.
import { computed } from 'vue';
import { ChevronDown, RotateCcw } from '@lucide/vue';
import { state } from '@/aya.js';
import { openMenu } from '@/ui/menu.js';
import { invoke } from '@/ui/input/invoke.js';
import { vTip } from '@/ui/panels/tooltip.js';
import Split from '@/ui/props/Split.vue';
import { TIME_PRESETS, timeOf } from '@/motion/time.js';
import { changedTime } from './time.js';

const now = computed(() => { const time = timeOf(state.value), own = !!state.value.times?.[time.id]; return { own, preset: own ? time.link?.id ?? null : 'default', changed: own && changedTime(time.id) }; });
const apply = (preset, e) => invoke('time.preset_apply', { preset }, { x: e.clientX, y: e.clientY });
const choose = (e) => openMenu(Object.entries(TIME_PRESETS).map(([id, p]) => ({ label: p.name, describe: p.describe, checked: id === now.value.preset, run: () => apply(id, e) })), e.currentTarget, { title: 'Time Presets' });
const BUTTON = 'ui-button';
</script>

<template>
  <Split label="Preset" data-time-preset>
    <div class="flex min-w-0 flex-1 flex-wrap gap-1">
      <button v-tip="{ command: 'time.preset_apply', label: 'Preset', description: 'The Time settings Play starts from' }" type="button" aria-label="Time preset"
        :class="[BUTTON, 'min-w-0 flex-1 text-left']" @click="choose">
        <span class="min-w-0 flex-1 truncate">{{ TIME_PRESETS[now.preset]?.name ?? 'Own' }}{{ now.changed ? ' (changed)' : '' }}</span><ChevronDown class="size-3.5 shrink-0 opacity-70" />
      </button>
      <button v-if="now.changed" v-tip="{ command: 'time.preset_apply', label: 'Reset to Preset', description: 'Forget the Time settings changed in this project' }" type="button"
        aria-label="Reset Time to its preset" :class="BUTTON" @click="apply(now.preset, $event)"><RotateCcw class="size-3" /></button>
      <span v-if="!now.own" class="basis-full text-ui-sm text-label">Plays Default; a preset chosen is kept with the project</span>
    </div>
  </Split>
</template>
