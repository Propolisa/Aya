<script setup>
// The Gym editor's header: which gym, the runtime it runs (and one to compare with, none by default) and Run; then watching in the 3D Viewport: Play the
// selection (or the transport while a suite plays: previous, pause, next, reset, stop), its speed, and what plays it.
import { computed } from 'vue';
import { Box, Pause, Play, RotateCcw, SkipBack, SkipForward, Square } from '@lucide/vue';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { run, state } from '@/aya.js';
import { ui } from '@/ui/registry.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { stageState, loadLevel } from '../viewport/view.js';
import { view, gyms, gym, runtimeChoices, comparison, runGym, selected, pair, compareWith } from './gym.view.js';
import { watching, SPEEDS, watchable } from './watch.js';

const FIELD = 'h-row gap-1 rounded-widget border-0 bg-widget px-2 text-ui', BUTTON = 'ui-button';
const ICON = 'grid size-row shrink-0 place-items-center rounded-widget hover:bg-widget disabled:opacity-40';
// the 3D Viewport plays the gym's level, loaded in place
const showLevel = () => loadLevel('level', { level: gym.value.level, gym: gym.value.id });
const attempt = (name, input) => run(name, input).catch(() => {});
const suite = computed(() => watching.items.length > 0);
const playOn = computed(() => [['viewport', '3D Viewport'], ...(view.runtimes.length > 1 ? [['both', 'Both compared']] : []), ...Object.keys(state.value.characters ?? {}).map((id) => `character:${id}`).filter(watchable).map((r) => [r, r])]);
pair();
// (Run stands out while a runtime compared has no results)
const notRun = computed(() => !!comparison.value?.passed.some((n) => n === null));
const speed = computed({ get: () => String(watching.speed), set: (v) => attempt('gym.watch_speed', { speed: +v }) });
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5">
    <Select :model-value="gym?.id" @update:model-value="(id) => (ui.active = { ...ui.active, gyms: id })">
      <SelectTrigger size="sm" :class="[FIELD, 'w-36']"><SelectValue placeholder="No gym" /></SelectTrigger>
      <SelectContent><SelectItem v-for="g in gyms" :key="g.id" :value="g.id">{{ g.name }}</SelectItem></SelectContent>
    </Select>
    <Select v-model="view.runtimes[0]">
      <SelectTrigger size="sm" :class="[FIELD, 'w-36']" aria-label="Runtime"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem v-for="r in runtimeChoices" :key="r" :value="r">{{ r }}</SelectItem></SelectContent>
    </Select>
    <span class="ml-1 text-label">Compare with</span>
    <Select v-model="compareWith">
      <SelectTrigger size="sm" :class="[FIELD, 'w-28']" aria-label="Compare with"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="none">None</SelectItem><SelectItem v-for="r in runtimeChoices.filter((c) => c !== view.runtimes[0])" :key="r" :value="r">{{ r }}</SelectItem></SelectContent>
    </Select>
    <button type="button" :class="[BUTTON, notRun && !view.running && 'primary']" :disabled="!gym || view.running" @click="runGym">
      <Play class="size-3" />{{ view.running ? 'Running' : 'Run' }}
    </button>
    <button type="button" :class="BUTTON" :disabled="!gym" title="Play this gym's level in the 3D Viewport" @click="showLevel"><Box class="size-3" />Level</button>

    <div class="ml-2 flex items-center gap-px" data-watch>
      <button v-if="!suite" v-tip="{ command: 'gym.watch_selected' }" type="button" :class="BUTTON" :disabled="!selected.size" @click="attempt('gym.watch_selected')">
        <Play class="size-3" fill="currentColor" />Play {{ selected.size || '' }}
      </button>
      <template v-else>
        <button v-tip="{ command: 'gym.watch_previous' }" type="button" :class="ICON" :disabled="watching.at <= 0" @click="attempt('gym.watch_previous')"><SkipBack class="size-3.5" /></button>
        <button v-tip="{ command: 'gym.watch_pause', label: stageState.playing ? 'Pause' : 'Play' }" type="button" :class="ICON" @click="attempt('gym.watch_pause')"><component :is="stageState.playing ? Pause : Play" class="size-3.5" /></button>
        <button v-tip="{ command: 'gym.watch_next' }" type="button" :class="ICON" :disabled="watching.at >= watching.items.length - 1" @click="attempt('gym.watch_next')"><SkipForward class="size-3.5" /></button>
        <button v-tip="{ command: 'gym.watch_reset' }" type="button" :class="ICON" @click="attempt('gym.watch_reset')"><RotateCcw class="size-3.5" /></button>
        <button v-tip="{ command: 'gym.watch_stop' }" type="button" :class="ICON" @click="attempt('gym.watch_stop')"><Square class="size-3" /></button>
        <span class="ml-1 text-muted-foreground tabular-nums">{{ watching.at + 1 }} of {{ watching.items.length }}</span>
      </template>
      <Select v-model="speed">
        <SelectTrigger size="sm" :class="[FIELD, 'ml-1 w-16']" aria-label="Speed"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem v-for="s in SPEEDS" :key="s" :value="String(s)">{{ s }}x</SelectItem></SelectContent>
      </Select>
      <span class="ml-1 text-label">on</span>
      <Select v-model="view.playOn">
        <SelectTrigger size="sm" :class="[FIELD, 'ml-1 w-32']" aria-label="Play on"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem v-for="[value, label] in playOn" :key="value" :value="value">{{ label }}</SelectItem></SelectContent>
      </Select>
    </div>
    <span v-if="comparison" class="ml-2 text-muted-foreground tabular-nums">
      {{ gym.scenarios.length }} scenarios<template v-for="(n, side) in comparison.passed" :key="side">, {{ view.runtimes[side] }} {{ n ?? 'not run' }}{{ n === null ? '' : ' passed' }}</template>
    </span>
  </div>
</template>
