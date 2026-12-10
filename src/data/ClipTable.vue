<script setup>
// Every clip's source checks as a table: a column a check (its worst reading in the check's own unit, its problem count
// and a sparkline over the clip), set, action types, grade and rating; sorted by a header, virtualized so the whole
// library scrolls smoothly. A click shows the clip under review; the selection is the Library's.
import { computed, onMounted, useTemplateRef } from 'vue';
import { useVirtualizer } from '@tanstack/vue-virtual';
import { ArrowDown, ArrowUp } from '@lucide/vue';
import { picked } from '@/motions/selection.js';
import { reviews } from '@/motions/review.js';
import { startJob } from '@/ui/screen/jobs.js';
import { data, index, rows, checkList, loadIndex, openClip } from './data.js';
import { effectiveOf } from './decisions.js';
import { GRADE_CLASS, formatReading } from './format.js';
import Spark from './Spark.vue';

const ROW = 22, scroller = useTemplateRef('scroller');
const virtual = useVirtualizer(computed(() => ({ count: rows.value.length, getScrollElement: () => scroller.value, estimateSize: () => ROW, overscan: 16 })));
const FIELDS = [['name', 'Clip'], ['used', 'Used'], ['set', 'Set'], ['types', 'Types'], ['grade', 'Grade'], ['rating', 'Rating']];
const columns = computed(() => `minmax(11rem,1fr) 3rem 4.5rem 7rem 4.5rem 3rem repeat(${checkList.value.length}, 6.75rem)`);
const sortBy = (by) => { const s = data.view.sort; data.view.sort = { by, desc: s.by === by ? !s.desc : by !== 'name' && by !== 'set' }; };
const counts = (row, id) => row.spans.filter((s) => s.check === id).length;
onMounted(() => loadIndex().finally(startJob('Loading the clip checks index')));
</script>

<template>
  <div ref="scroller" class="bl-ui h-full overflow-auto select-none" role="grid" :aria-rowcount="rows.length" data-select="motions">
    <div class="sticky top-0 z-10 grid min-w-max border-b border-border bg-region text-ui-sm text-muted-foreground" :style="{ gridTemplateColumns: columns }">
      <button v-for="[id, label] in FIELDS" :key="id" type="button" class="flex h-row items-center gap-0.5 px-1.5 text-left hover:text-foreground" :disabled="id === 'types'" @click="sortBy(id)">
        {{ label }}<component :is="data.view.sort.desc ? ArrowDown : ArrowUp" v-if="data.view.sort.by === id" class="size-3" />
      </button>
      <button v-for="c in checkList" :key="c.id" type="button" class="flex h-row items-center gap-0.5 px-1.5 text-left hover:text-foreground" :title="`${c.describe}. Worst reading in ${c.unit}, its limit ${c.limit}`" @click="sortBy(c.id)">
        <span class="truncate">{{ c.label }}</span><component :is="data.view.sort.desc ? ArrowDown : ArrowUp" v-if="data.view.sort.by === c.id" class="size-3 shrink-0" />
      </button>
    </div>
    <p v-if="!index" class="p-3 text-muted-foreground">{{ data.status || 'Loading the clip checks index' }}</p>
    <p v-else-if="!rows.length" class="p-3 text-muted-foreground">No clips match.</p>
    <div class="relative min-w-max" :style="{ height: `${virtual.getTotalSize()}px` }">
      <div v-for="v in virtual.getVirtualItems()" :key="rows[v.index].key" role="row" :data-key="rows[v.index].key"
        :class="['absolute inset-x-0 grid items-center text-ui', picked.has(rows[v.index].key) ? 'bg-select text-text-hi' : v.index % 2 ? 'bg-row-alt' : '', data.clip?.key === rows[v.index].key && 'shadow-[inset_2px_0_0_var(--playhead)]']"
        :style="{ height: `${ROW}px`, transform: `translateY(${v.start}px)`, gridTemplateColumns: columns }" @click="openClip(rows[v.index].key)" @pointerdown.right="openClip(rows[v.index].key)">
        <template v-for="r in [rows[v.index]]" :key="r.key">
          <span :class="['truncate px-1.5', r.used && 'font-semibold text-text-hi']" :title="r.key">{{ r.name }}</span>
          <span class="px-1.5 tabular-nums text-muted-foreground" :title="r.used ? `Named ${r.used} times in the project's graph and gym results` : 'Not named in the project'">{{ r.used || '' }}</span>
          <span class="truncate px-1.5 text-muted-foreground">{{ r.set }}</span>
          <span class="truncate px-1.5 text-muted-foreground" :title="r.types?.join(', ')">{{ r.types?.join(', ') }}</span>
          <span :class="['px-1.5 text-ui-sm font-bold uppercase', GRADE_CLASS[effectiveOf(r, reviews[r.key]).grade]]">{{ effectiveOf(r, reviews[r.key]).grade }}</span>
          <span class="px-1.5 tabular-nums" :class="(reviews[r.key]?.rating ?? 0) < 0 ? 'text-fail' : 'text-muted-foreground'">{{ reviews[r.key]?.rating || '' }}</span>
          <span v-for="c in checkList" :key="c.id" :class="['flex items-center gap-1 px-1.5 tabular-nums', (r.checks?.[c.id]?.worst ?? 0) >= 1 ? 'text-weak' : 'text-muted-foreground']">
            <template v-if="r.checks?.[c.id]">
              <span class="w-8 text-right">{{ formatReading(r.checks[c.id].worst * c.limit) }}</span>
              <Spark :values="r.checks[c.id].spark" />
              <sup v-if="counts(r, c.id)" class="text-fail">{{ counts(r, c.id) }}</sup>
            </template>
          </span>
        </template>
      </div>
    </div>
  </div>
</template>
