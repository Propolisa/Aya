<script setup>
import { run } from '@/aya.js';
import { SETS, LABEL } from '@/motions/clips.js';
import { library, filters, licence, loading, upstreamCount, allCount, GENERATED, OVERVIEW } from '@/motions/library.js';
import { ASSET_SETS, assetsIn } from '@/motions/assets.js';

const ROW = 'flex h-row items-center gap-2 rounded-widget px-1.5 text-left';
const recorded = SETS.filter((s) => !GENERATED.includes(s));
// (the project's and Global's sets under their headings)
const OWN = [['Project', 'project'], ['Global', 'global']].map(([title, scope]) => [title, Object.keys(ASSET_SETS).filter((s) => ASSET_SETS[s][0] === scope)]);
const HEADING = 'mt-2 mb-0.5 px-1.5 text-ui-sm text-muted-foreground';
</script>

<template>
  <div class="flex flex-col">
    <button type="button" :class="[ROW, filters.set === OVERVIEW ? 'bg-select text-text-hi' : 'hover:bg-widget']" @click="run('motions.show', { set: OVERVIEW })">
      <span class="min-w-0 flex-1 truncate">Overview</span>
    </button>
    <template v-for="[title, sets] in OWN" :key="title">
      <div :class="HEADING">{{ title }}</div>
      <button v-for="s in sets" :key="s" type="button" :class="[ROW, filters.set === s ? 'bg-select text-text-hi' : 'hover:bg-widget']" @click="run('motions.show', { set: s })">
        <span class="min-w-0 flex-1 truncate">{{ ASSET_SETS[s][1] ? 'Poses' : 'Motions' }}</span><span class="text-ui-sm tabular-nums opacity-70">{{ assetsIn(s).length || '' }}</span>
      </button>
    </template>
    <div :class="HEADING">Mocap</div>
    <button type="button" :class="[ROW, filters.set === 'takes' ? 'bg-select text-text-hi' : 'hover:bg-widget']" @click="run('motions.show', { set: 'takes' })">
      <span class="min-w-0 flex-1 truncate">Your Takes</span><span class="text-ui-sm tabular-nums opacity-70">{{ assetsIn('takes').length || '' }}</span>
    </button>
    <button type="button" :class="[ROW, !filters.set ? 'bg-select text-text-hi' : 'hover:bg-widget']" @click="run('motions.show', { set: 'all' })">
      <span class="min-w-0 flex-1 truncate">All sets</span><span class="text-ui-sm tabular-nums opacity-70">{{ allCount || '' }}</span>
    </button>
    <button v-for="s in recorded" :key="s" type="button" :class="[ROW, filters.set === s ? 'bg-select text-text-hi' : 'hover:bg-widget']" @click="run('motions.show', { set: s })">
      <span class="min-w-0 flex-1 truncate">{{ LABEL[s] }}</span><span class="text-ui-sm tabular-nums opacity-70">{{ library[s]?.length ?? '' }}</span>
    </button>
    <div :class="HEADING">Generated</div>
    <button v-for="s in GENERATED" :key="s" type="button" :class="[ROW, filters.set === s ? 'bg-select text-text-hi' : 'text-muted-foreground hover:bg-widget']" @click="run('motions.show', { set: s })">
      <span class="min-w-0 flex-1 truncate">{{ LABEL[s] }}</span><span class="text-ui-sm tabular-nums opacity-70">{{ library[s]?.length ?? '' }}</span>
    </button>
    <label class="flex h-row items-center gap-1.5 px-1.5 text-ui-sm text-muted-foreground" title="Count the generated clips in All sets too">
      <input v-model="filters.generated" type="checkbox"> In All sets
    </label>
    <p class="mt-2 mb-0 px-1.5 text-ui-sm text-muted-foreground">{{ loading ? 'Loading the sets...' : `${upstreamCount} clips upstream of training in ${SETS.length} sets, and ${library[GENERATED[0]]?.length ?? 0} generated (${licence})` }}</p>
  </div>
</template>
