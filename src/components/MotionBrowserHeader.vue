<script setup>
import { watch } from 'vue';
import { ArrowDownUp, Search, Sparkles } from '@lucide/vue';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import FacetFilter from '@/components/FacetFilter.vue';
import { LABEL } from '@/motions/clips.js';
import { view } from '@/motions/player.js';
import { filters, facets, filtered, motions, active, reset, sortsFor, GROUPS, OVERVIEW } from '@/motions/library.js';
import { ASSET_LABEL, isAssetSet } from '@/motions/assets.js';
import { prefs } from '@/ui/preferences/preferences.js';
import { available } from '@/semantic/search.js';
import { busy, failed, searchMeaning, status } from '@/semantic/results.js';

// the search's clips by meaning, a second after typing stops or at once on Enter, while Preferences allow it
const byMeaning = () => available && prefs.semantic;
const ask = (now = false) => searchMeaning(byMeaning() ? filters.q : '', now);
watch([() => filters.q, byMeaning], () => ask());
// (the corpus's own sets: sorted, rated, judged and drawn on a stick or a character; the project's and Global's are not)
const corpus = () => filters.set !== OVERVIEW && !isAssetSet(filters.set);
const sorts = () => sortsFor(isAssetSet(filters.set));
const sortShown = () => sorts()[filters.sort] ?? Object.values(sorts())[0];
const SEGMENT = 'h-row rounded-none px-2 text-ui first:rounded-l-widget last:rounded-r-widget data-[state=off]:bg-widget data-[state=on]:bg-select data-[state=on]:text-text-hi';
</script>

<template>
  <div class="flex min-w-max items-center gap-1.5">
    <b class="ml-1 text-text-hi">{{ filters.set === OVERVIEW ? 'Overview' : ASSET_LABEL[filters.set] ?? (filters.set ? LABEL[filters.set] : 'All mocap sets') }}</b>
    <span v-if="filters.set !== OVERVIEW" class="mr-1 text-muted-foreground tabular-nums">{{ filtered.length }} of {{ motions.length }}</span>
    <label class="flex h-row w-48 items-center gap-1 rounded-widget bg-field px-1.5 shadow-[inset_0_0_0_1px_var(--outline)]" :title="status || 'Search clips by name, prompt or meaning'">
      <component :is="busy ? Sparkles : Search" :class="['size-3', busy ? 'animate-pulse text-select' : failed ? 'text-fail' : 'text-muted-foreground']" data-search-busy />
      <input v-model="filters.q" type="search" aria-label="Search clips" class="min-w-0 flex-1 bg-transparent text-ui outline-none placeholder:text-muted-foreground" placeholder="Search"
        @keydown.enter="ask(true)" @keydown.esc="filters.q ? (filters.q = '') : $event.target.blur()">
    </label>
    <Popover v-if="filters.set !== OVERVIEW">
      <PopoverTrigger as-child>
        <button type="button" class="flex h-row items-center gap-1 rounded-widget bg-widget px-2 hover:bg-widget-hover" title="Sort and group the clips"><ArrowDownUp class="size-3" />{{ sortShown() }}<span v-if="corpus() && filters.group !== 'none'" class="text-muted-foreground">by {{ GROUPS[filters.group] }}</span></button>
      </PopoverTrigger>
      <PopoverContent class="flex w-56 flex-col gap-1.5 p-2 text-ui" align="start">
        <template v-for="[key, label, options] in [['sort', 'Sort', sorts()], ...(corpus() ? [['group', 'Group', GROUPS]] : [])]" :key="key">
          <span class="text-muted-foreground">{{ label }}</span>
          <ToggleGroup :model-value="filters[key]" type="single" class="gap-px" @update:model-value="(v) => v && (filters[key] = v)">
            <ToggleGroupItem v-for="(text, value) in options" :key="value" :value="value" :class="SEGMENT">{{ text }}</ToggleGroupItem>
          </ToggleGroup>
        </template>
      </PopoverContent>
    </Popover>
    <FacetFilter v-if="facets.category.length > 1" v-model="filters.category" :title="corpus() ? 'Category' : 'Covers'" :options="facets.category" />
    <FacetFilter v-if="!corpus() && facets.tags.length" v-model="filters.tags" title="Tags" :options="facets.tags" />
    <FacetFilter v-if="corpus() && facets.verdict.length" v-model="filters.verdict" title="Verdict" :options="facets.verdict" />
    <FacetFilter v-if="corpus()" v-model="filters.review" title="Review" :options="facets.review" />
    <button v-if="active" type="button" class="h-row rounded-widget px-2 hover:bg-widget" title="Clear the search and every filter" @click="reset">Clear Filters</button>
    <ToggleGroup v-if="corpus()" :model-value="view.mode" type="single" class="gap-px" @update:model-value="(v) => v && (view.mode = v)">
      <ToggleGroupItem value="stick" :class="SEGMENT">Stick</ToggleGroupItem>
      <ToggleGroupItem value="character" :class="SEGMENT">Character</ToggleGroupItem>
    </ToggleGroup>
  </div>
</template>
