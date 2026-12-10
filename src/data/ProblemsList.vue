<script setup>
// Every problem span of the clips the table shows, the worst first or grouped by check: a click plays just that span
// under review, N and P step to the next and previous.
import { computed, useTemplateRef, watch } from 'vue';
import { useVirtualizer } from '@tanstack/vue-virtual';
import { data, problems, checkOf, openProblem } from './data.js';

const ROW = 22, scroller = useTemplateRef('scroller');
// (with groups, a heading row before each check's problems)
const items = computed(() => problems.value.flatMap((p, k) => (data.group && p.check !== problems.value[k - 1]?.check ? [{ heading: p.check, count: problems.value.filter((q) => q.check === p.check).length }, { p, k }] : [{ p, k }])));
const virtual = useVirtualizer(computed(() => ({ count: items.value.length, getScrollElement: () => scroller.value, estimateSize: () => ROW, overscan: 16 })));
watch(() => data.problem, (k) => { const at = items.value.findIndex((i) => i.k === k); if (at >= 0) virtual.value.scrollToIndex(at, { align: 'auto' }); });
const seconds = (f) => (f / 30).toFixed(1);
</script>

<template>
  <div ref="scroller" class="bl-ui h-full overflow-auto select-none" role="listbox">
    <p v-if="!problems.length" class="p-3 text-muted-foreground">No problems in the clips shown.</p>
    <div class="relative" :style="{ height: `${virtual.getTotalSize()}px` }">
      <div v-for="v in virtual.getVirtualItems()" :key="v.index" class="absolute inset-x-0" :style="{ height: `${ROW}px`, transform: `translateY(${v.start}px)` }">
        <template v-for="item in [items[v.index]]" :key="v.index">
          <h3 v-if="item.heading" class="flex h-full items-center bg-region px-2 text-ui-sm font-semibold text-muted-foreground">{{ checkOf(item.heading)?.label ?? item.heading }} ({{ item.count }})</h3>
          <button v-else type="button" role="option" :aria-selected="data.problem === item.k"
            :class="['grid h-full w-full grid-cols-[3rem_6rem_minmax(8rem,14rem)_6.5rem_1fr] items-center gap-1.5 px-2 text-left text-ui', data.problem === item.k ? 'bg-select text-text-hi' : item.k % 2 ? 'bg-row-alt hover:bg-widget' : 'hover:bg-widget']"
            @click="openProblem(item.k)">
            <span class="text-right tabular-nums text-weak">{{ item.p.severity.toFixed(2) }}x</span>
            <span class="truncate text-muted-foreground">{{ checkOf(item.p.check)?.label ?? item.p.check }}</span>
            <span class="truncate" :title="item.p.key">{{ item.p.name }}</span>
            <span class="tabular-nums text-muted-foreground">{{ seconds(item.p.from) }}-{{ seconds(item.p.to + 1) }} s</span>
            <span class="truncate text-muted-foreground" :title="item.p.reason">{{ item.p.reason }}</span>
          </button>
        </template>
      </div>
    </div>
  </div>
</template>
