<script setup>
// The History editor: the revisions of the datablock last made active (docs/revisions.md), newest first, each with its
// time, author and tags. Pick one to compare with the current values (or with another, Shift), restore it, name it or
// fork it; a fork compares with its parent and suggests its changes to it, and the parent's suggestions merge whole or
// change by change.
import { computed, ref, watch } from 'vue';
import { GitFork, GitMerge, GitPullRequestArrow, History, RotateCcw, Tag } from '@lucide/vue';
import { Badge } from '@/components/ui/badge';
import { types } from '@/core/doc.js';
import { formatPath } from '@/core/paths.js';
import { run, saving, state } from '@/aya.js';
import { invoke } from '@/ui/input/invoke.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { subject } from './history.ui.js';

const path = computed(() => subject.value && state.value[subject.value[0]]?.[subject.value[1]] && formatPath(subject.value));
const list = ref({ revisions: [] }), suggestions = ref([]), picked = ref([]), compared = ref(null), error = ref('');
const attempt = (name, input) => run(name, input).catch((e) => { error.value = e.message; });
// (today's by the time alone)
const time = (t) => (new Date(t).toDateString() === new Date().toDateString() ? new Date(t).toLocaleTimeString([], { hour12: false }) : new Date(t).toLocaleDateString());

async function load() {
  error.value = ''; compared.value = null; picked.value = [];
  list.value = path.value ? (await attempt('history.list', { path: path.value })) ?? { revisions: [] } : { revisions: [] };
  suggestions.value = path.value ? (await attempt('history.suggestions', { path: path.value })) ?? [] : [];
}
// (again after each save, and each edit or undo, which may name a revision or merge a suggestion)
watch([path, () => saving.state.revised, state], load, { immediate: true });
const merge = (s, changes) => attempt('history.merge', { path: path.value, suggestion: s.id, changes });
const open = (s) => s.changes.filter((c) => !s.merged.includes(c.path));

// a click compares a revision with the current values, Shift a click with the one picked before
async function pick(n, e) {
  picked.value = e.shiftKey && picked.value.length ? [picked.value.at(-1), n] : [n];
  const [from, to = 'current'] = [...picked.value].sort((a, b) => a - b);
  compared.value = await attempt('history.compare', { path: path.value, from, to });
}
const compareParent = async () => { picked.value = []; compared.value = await attempt('history.compare', { path: path.value, from: 'parent', to: 'current' }); };
const restore = async (version) => { await attempt('history.restore', { path: path.value, version }); await load(); };
const show = (v) => (v === undefined ? '-' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const ROW = 'flex h-(--row) shrink-0 items-center rounded-field bg-field px-1.5 text-field-foreground hover:bg-field-hover';
</script>

<template>
  <div class="bl-ui flex h-full min-h-0 flex-col gap-1 bg-region p-(--panel-gap) text-xs" data-history>
    <div class="flex h-(--row) items-center gap-1.5 px-1">
      <History class="size-3.5 text-label" />
      <span v-if="path" class="min-w-0 flex-1 truncate font-medium">{{ types.get(subject[0])?.name }} {{ state[subject[0]][subject[1]].name }}</span>
      <span v-else class="flex-1 text-label">Make a datablock active to see its history</span>
      <button v-if="list.forkedFrom" v-tip="{ command: 'data.suggest' }" type="button" :class="ROW" @click="attempt('data.suggest', { path })"><GitPullRequestArrow class="mr-1 size-3.5" />Suggest</button>
      <button v-if="list.forkedFrom" v-tip="{ command: 'history.compare', label: 'Compare with Parent', description: `Forked from ${list.forkedFrom.id}, revision ${list.forkedFrom.version ?? 'unsaved'}` }" type="button" :class="ROW" @click="compareParent">
        <GitFork class="mr-1 size-3.5" />{{ list.forkedFrom.id }}<span v-if="list.forkedFrom.version">&nbsp;r{{ list.forkedFrom.version }}</span>
      </button>
    </div>
    <p v-if="error" class="m-0 px-1 text-fail">{{ error }}</p>
    <p v-if="path && !list.revisions.length" class="m-0 px-1 text-label">No revisions yet: each Save adds one</p>
    <div class="flex min-h-0 flex-col gap-px overflow-auto">
      <div v-for="r in list.revisions" :key="r.n" :data-revision="r.n" class="flex h-(--row) shrink-0 cursor-default items-center gap-1.5 rounded-field px-1"
        :class="picked.includes(r.n) ? 'bg-selected text-selected-foreground' : 'odd:bg-row-alt hover:bg-field-hover'" @click="pick(r.n, $event)">
        <span class="w-7 shrink-0 font-mono text-label">r{{ r.n }}</span>
        <span class="w-15 shrink-0 truncate" :title="new Date(r.time).toLocaleString()">{{ time(r.time) }}</span>
        <span class="min-w-0 flex-1 truncate text-label">{{ r.hash ? (r.author || 'unknown') : 'deleted' }}<template v-if="r.from"> restores r{{ r.from }}</template></span>
        <Badge v-for="t in r.tags" :key="t" variant="secondary" class="h-4 px-1 text-[10px]">{{ t }}</Badge>
        <button v-tip="{ command: 'history.tag' }" type="button" aria-label="Name Revision" :class="ROW" @click.stop="invoke('history.tag', { path, version: r.n }, $event)"><Tag class="size-3.5" /></button>
        <button v-tip="{ command: 'data.fork' }" type="button" aria-label="Fork" :class="ROW" @click.stop="attempt('data.fork', { path, version: r.n })"><GitFork class="size-3.5" /></button>
        <button v-if="r.hash && r.n !== list.revisions[0].n" v-tip="{ command: 'history.restore' }" type="button" aria-label="Restore" :class="ROW" @click.stop="restore(r.n)"><RotateCcw class="size-3.5" /></button>
      </div>
    </div>
    <section v-for="s in suggestions.filter((x) => open(x).length)" :key="s.id" class="flex flex-col gap-px rounded-field bg-field-inset p-1" aria-label="Suggestion" :data-suggestion="s.id">
      <div class="flex h-(--row) items-center gap-1.5 px-1">
        <GitPullRequestArrow class="size-3.5 text-label" />
        <span class="min-w-0 flex-1 truncate"><span class="font-medium">{{ s.from }}</span> suggests {{ open(s).length }} changes<span class="text-label"> by {{ s.author || 'unknown' }}, {{ time(s.time) }}</span></span>
        <button v-tip="{ command: 'history.merge', label: 'Merge All' }" type="button" :class="ROW" data-merge-all @click="merge(s)"><GitMerge class="mr-1 size-3.5" />Merge All</button>
      </div>
      <div v-if="s.note" class="px-1 text-label">{{ s.note }}</div>
      <div v-if="s.graph" class="flex flex-wrap gap-x-2 px-1">
        <span v-for="n in s.graph.nodes.added" :key="`+${n}`" class="text-good">+ node {{ n }}</span>
        <span v-for="n in s.graph.nodes.removed" :key="`-${n}`" class="text-fail">- node {{ n }}</span>
        <span v-for="n in s.graph.nodes.changed" :key="`~${n}`" class="text-weak">~ node {{ n }}</span>
      </div>
      <div v-for="c in open(s)" :key="c.path" class="flex min-w-0 items-center gap-1 px-1 font-mono" :data-change="c.path">
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate" :title="c.path">{{ c.path }}</span>
          <span class="flex min-w-0 gap-1 pl-2"><span class="min-w-0 truncate text-fail" :title="show(c.before)">{{ show(c.before) }}</span><span class="text-label">to</span><span class="min-w-0 truncate text-good" :title="show(c.after)">{{ show(c.after) }}</span></span>
        </span>
        <button v-tip="{ command: 'history.merge', label: 'Merge This Change' }" type="button" aria-label="Merge This Change" :class="ROW" @click="merge(s, [c.path])"><GitMerge class="size-3.5" /></button>
      </div>
    </section>
    <section v-if="compared" class="flex min-h-0 flex-col gap-px overflow-auto rounded-field bg-field-inset p-1" aria-label="Comparison" data-compare>
      <div class="px-1 font-medium">{{ compared.from }} to {{ compared.to }}<span v-if="!compared.values.length && !compared.graph?.nodes.added.length" class="font-normal text-label">: the same</span></div>
      <template v-if="compared.graph">
        <div v-for="n in compared.graph.nodes.added" :key="`+${n}`" class="px-1 text-good">+ node {{ n }}</div>
        <div v-for="n in compared.graph.nodes.removed" :key="`-${n}`" class="px-1 text-fail">- node {{ n }}</div>
        <div v-for="n in compared.graph.nodes.changed" :key="`~${n}`" class="px-1 text-weak">~ node {{ n }}</div>
        <div v-for="w in compared.graph.wires.added" :key="`+${w}`" class="px-1 font-mono text-good">+ wire {{ w }}</div>
        <div v-for="w in compared.graph.wires.removed" :key="`-${w}`" class="px-1 font-mono text-fail">- wire {{ w }}</div>
      </template>
      <div v-for="c in compared.values" :key="c.path" class="flex min-w-0 flex-col px-1 font-mono">
        <span class="truncate" :title="c.path">{{ c.path }}</span>
        <span class="flex min-w-0 gap-1 pl-2"><span class="min-w-0 truncate text-fail" :title="show(c.before)">{{ show(c.before) }}</span><span class="text-label">to</span><span class="min-w-0 truncate text-good" :title="show(c.after)">{{ show(c.after) }}</span></span>
      </div>
    </section>
  </div>
</template>
