<script setup>
// The clip table's header: how many clips the view keeps, search, the set, type, grade and review filters, and each
// check threshold as a chip ("Flips of Head at least 40 °/frame"), added from a popover.
import { computed, reactive } from 'vue';
import { Plus, Search, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import FacetFilter from '@/components/FacetFilter.vue';
import { POSE_NAMES } from '@/checks/pose.js';
import { data, index, local, rows, sets, types, checkList, checkOf } from './data.js';
import { GRADES } from './table.js';

const f = computed(() => data.view.filters);
const options = (list) => list.map((value) => ({ value }));
const REVIEW = ['any', 'bad', 'rated', 'unrated', 'decided'];
const draft = reactive({ check: 'flip', joint: 'any', min: 40 });
const add = () => { f.value.thresholds = [...f.value.thresholds, { check: draft.check, ...(draft.joint !== 'any' && { joint: draft.joint }), min: +draft.min }]; };
const remove = (k) => { f.value.thresholds = f.value.thresholds.filter((_, i) => i !== k); };
const say = (t) => `${checkOf(t.check)?.label ?? t.check}${t.joint ? ` of ${t.joint}` : ''} at least ${t.min} ${checkOf(t.check)?.unit ?? ''}`;
const FIELD = 'h-row gap-1 rounded-widget border-0 bg-widget px-2 text-ui';
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5">
    <span class="mr-1 text-muted-foreground tabular-nums">{{ rows.length }} of {{ (index?.clips.length ?? 0) + local.length }}</span>
    <label class="flex h-row w-40 items-center gap-1 rounded-widget bg-field px-1.5 shadow-[inset_0_0_0_1px_var(--outline)]">
      <Search class="size-3 text-muted-foreground" />
      <input v-model="f.q" type="search" aria-label="Search clips by name" class="min-w-0 flex-1 bg-transparent text-ui outline-none placeholder:text-muted-foreground" placeholder="Search name" @keydown.esc="f.q ? (f.q = '') : $event.target.blur()">
    </label>
    <FacetFilter v-model="f.sets" title="Set" :options="options(sets)" />
    <FacetFilter v-model="f.types" title="Type" :options="options(types)" />
    <FacetFilter v-model="f.grades" title="Grade" :options="options(GRADES)" />
    <Select v-model="f.review">
      <SelectTrigger size="sm" :class="[FIELD, 'w-28']" title="Filter by the owner's review"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem v-for="r in REVIEW" :key="r" :value="r">{{ r === 'any' ? 'Any review' : r === 'bad' ? 'Rated bad' : r[0].toUpperCase() + r.slice(1) }}</SelectItem></SelectContent>
    </Select>
    <span v-for="(t, k) in f.thresholds" :key="k" class="flex h-row items-center gap-1 rounded-widget bg-select px-2 text-ui text-text-hi">
      {{ say(t) }}<button type="button" aria-label="Remove the threshold" class="hover:text-fail" @click="remove(k)"><X class="size-3" /></button>
    </span>
    <Popover>
      <PopoverTrigger as-child><Button variant="ghost" size="xs" :class="FIELD"><Plus class="size-3" />Threshold</Button></PopoverTrigger>
      <PopoverContent class="bl-ui flex w-64 flex-col gap-1.5 p-2 text-ui" align="start">
        <Select v-model="draft.check">
          <SelectTrigger size="sm" :class="FIELD"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem v-for="c in checkList" :key="c.id" :value="c.id">{{ c.label }}</SelectItem></SelectContent>
        </Select>
        <Select v-model="draft.joint">
          <SelectTrigger size="sm" :class="FIELD"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="any">Any joint</SelectItem><SelectItem v-for="j in POSE_NAMES" :key="j" :value="j">{{ j }}</SelectItem></SelectContent>
        </Select>
        <label class="flex items-center gap-1.5">At least <input v-model="draft.min" type="number" step="any" class="h-row w-20 rounded-widget bg-field px-1.5 outline-none"> {{ checkOf(draft.check)?.unit }}</label>
        <Button size="xs" class="h-row" @click="add">Add</Button>
      </PopoverContent>
    </Popover>
  </div>
</template>
