<script setup>
// The problems list's header: how many, grouped by check or the worst first, and stepping with N and P.
import { computed } from 'vue';
import { ChevronLeft, ChevronRight } from '@lucide/vue';
import { run } from '@/aya.js';
import { data, problems } from './data.js';

const clips = computed(() => new Set(problems.value.map((p) => p.key)).size);
const FIELD = 'flex h-row items-center gap-1 rounded-widget bg-widget px-2 text-ui hover:bg-widget-hover';
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5">
    <span class="mr-1 text-muted-foreground tabular-nums">{{ problems.length }} problems in {{ clips }} clips</span>
    <button type="button" :class="FIELD" :aria-pressed="data.group" @click="data.group = !data.group">{{ data.group ? 'By Check' : 'Worst First' }}</button>
    <button type="button" :class="FIELD" title="Previous problem (P)" @click="run('data.previous_problem').catch(() => {})"><ChevronLeft class="size-3.5" /></button>
    <span class="tabular-nums text-muted-foreground">{{ data.problem >= 0 ? data.problem + 1 : '-' }}</span>
    <button type="button" :class="FIELD" title="Next problem (N)" @click="run('data.next_problem').catch(() => {})"><ChevronRight class="size-3.5" /></button>
  </div>
</template>
