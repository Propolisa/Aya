<script setup>
// The card over the 3D Viewport while the Gym's scenarios play there (floating, or docked in its sidebar): which scenario and what it wants, how far it has
// played, its verdict so far and in full at its end (each problem a button to its moment on the Timeline), gym.run's
// verdict on the same scenario beside it, and the suite's transport, large enough to tap on a phone.
import { computed } from 'vue';
import { Pause, Play, RotateCcw, SkipBack, SkipForward, X } from '@lucide/vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { stageState } from '../viewport/view.js';
import { clock } from '@/timeline/ruler.js';
import { timeline } from '@/timeline/live.js';
import { wantOf } from './gym.js';
import { watching, current, scenarioOf, showProblem } from './watch.js';

const attempt = (name, input) => run(name, input).catch(() => {});
const DOT = { good: 'bg-good', fail: 'bg-fail', muted: 'bg-muted' }, TEXT = { good: 'text-good', fail: 'text-fail', muted: 'text-foreground' };
const BUTTON = 'grid size-7 shrink-0 place-items-center rounded-widget hover:bg-widget-hover disabled:opacity-40';
const item = computed(() => current()), scenario = computed(() => scenarioOf(item.value));
const v = computed(() => watching.verdict);
const problemsOf = (n) => `${n} problem${n === 1 ? '' : 's'}`;
const state = computed(() => ({
  loading: ['muted', 'Loading'], playing: v.value ? [v.value.passed ? 'good' : 'fail', v.value.passed ? 'Passing so far' : `${problemsOf(v.value.problems.length)} so far`] : ['muted', 'Playing'],
  taken: ['muted', `Taken over at ${clock(watching.taken ?? 0)}${v.value ? `, ${v.value.passed ? 'passing' : problemsOf(v.value.problems.length)} till then` : ''}`], done: v.value?.passed ? ['good', 'Passed'] : ['fail', `Failed: ${problemsOf(v.value?.problems.length)}`], idle: ['muted', watching.error || 'Stopped'],
}[watching.phase]));
// gym.run's verdict, and whether this play's final one differs from it
const server = computed(() => watching.server && (watching.server.passed ? 'passed' : problemsOf(watching.server.problems.length)));
const differs = computed(() => watching.final && watching.server && watching.server.passed !== v.value.passed);
const problems = computed(() => (watching.phase === 'done' || watching.phase === 'taken' ? timeline.marks.slice(0, 3) : []));
const progress = computed(() => `${Math.min(100, (100 * watching.t) / (watching.length || 1))}%`);
</script>

<template>
  <div v-if="item && scenario" class="flex flex-col gap-1" aria-label="Scenario playing" data-watch-card>
    <header class="flex items-center gap-2">
      <span class="size-2.5 shrink-0 rounded-full" :class="DOT[state[0]]" />
      <span class="line-clamp-2 min-w-0 flex-1 font-semibold">{{ scenario.name }}</span>
      <span class="shrink-0 text-muted-foreground tabular-nums">{{ watching.at + 1 }}/{{ watching.items.length }}</span>
    </header>
    <p class="m-0 line-clamp-2 text-label" :title="wantOf(scenario)">Wants {{ wantOf(scenario) }}</p>
    <div class="h-1 overflow-hidden rounded-full bg-widget"><div class="h-full bg-select" :style="{ width: progress }" /></div>
    <div class="flex flex-wrap items-center gap-x-2 tabular-nums">
      <span class="min-w-0 flex-1 basis-40" :class="TEXT[state[0]]">{{ state[1] }}</span>
      <span class="shrink-0 text-muted-foreground">{{ item.runtime }} {{ clock(watching.t) }} / {{ clock(watching.length) }}</span>
    </div>
    <p v-if="server" class="m-0 truncate text-label">gym.run: {{ server }}<span v-if="differs" class="text-fail">, differs</span></p>
    <button v-for="(m, k) in problems" :key="k" type="button" class="truncate rounded-widget px-1 text-left text-fail hover:bg-widget-hover" :title="m.label" @click="showProblem(m)">{{ clock(m.t) }} {{ m.label }}</button>
    <nav class="flex items-center justify-between gap-1" aria-label="Suite">
      <button v-tip="{ command: 'gym.watch_previous' }" type="button" :class="BUTTON" :disabled="watching.at <= 0" @click="attempt('gym.watch_previous')"><SkipBack class="size-4" /></button>
      <button v-tip="{ command: 'gym.watch_pause', label: stageState.playing ? 'Pause' : 'Play' }" type="button" :class="BUTTON" @click="attempt('gym.watch_pause')"><component :is="stageState.playing ? Pause : Play" class="size-4" /></button>
      <button v-tip="{ command: 'gym.watch_next' }" type="button" :class="BUTTON" :disabled="watching.at >= watching.items.length - 1" @click="attempt('gym.watch_next')"><SkipForward class="size-4" /></button>
      <button v-tip="{ command: 'gym.watch_reset' }" type="button" :class="BUTTON" @click="attempt('gym.watch_reset')"><RotateCcw class="size-4" /></button>
      <button v-tip="{ command: 'gym.watch_speed', label: 'Speed' }" type="button" :class="[BUTTON, 'w-auto px-1.5 tabular-nums']" @click="attempt('gym.watch_speed', { speed: watching.speed >= 2 ? 0.25 : watching.speed >= 1 ? watching.speed + 0.5 : watching.speed * 2 })">{{ watching.speed }}x</button>
      <button v-tip="{ command: 'gym.watch_stop' }" type="button" :class="BUTTON" @click="attempt('gym.watch_stop')"><X class="size-4" /></button>
    </nav>
  </div>
</template>
