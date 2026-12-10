<script setup>
// A Skeleton's bones as a tree, each with its chain and the canonical bone whose turn it takes: click one to map it to
// another or to none. Bones in no chain and unmapped are dimmed; a chain's goal is marked.
import { computed } from 'vue';
import { Crosshair } from '@lucide/vue';
import { run } from '@/aya.js';
import { openMenu } from '@/ui/menu.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { presets, chainLabel } from './skeleton.js';

const props = defineProps({ skeleton: { type: Object, required: true } });
const CANONICAL = Object.values(presets.get('aya').chains).flat();
const chainOf = computed(() => new Map(Object.entries(props.skeleton.chains).flatMap(([id, c]) => c.bones.map((n) => [n, { id, goal: c.goal === n }]))));
// the bones depth first, each with how deep it is
const tree = (bones, parent = -1, depth = 0) => bones.flatMap((b, i) => (b.parent === parent ? [{ b, depth }, ...tree(bones, i, depth + 1)] : []));
const rows = computed(() => tree(props.skeleton.bones).map(({ b, depth }) => ({ name: b.name, depth, chain: chainOf.value.get(b.name), to: props.skeleton.map[b.name] ?? '' })));
const map = (bone, to) => run('skeleton.map', { skeleton: props.skeleton.id, bone, to }).catch(() => {});
const choose = (row, event) => openMenu([{ label: 'None', checked: !row.to, run: () => map(row.name, '') }, '-',
  ...CANONICAL.map((n) => ({ label: n, checked: n === row.to, run: () => map(row.name, n) }))], event.currentTarget, { title: row.name });
</script>

<template>
  <div role="tree" aria-label="Bones" class="bl-ui flex max-h-80 flex-col overflow-y-auto rounded-field bg-field-inset p-0.5">
    <div v-for="row in rows" :key="row.name" role="treeitem" class="grid h-(--row) shrink-0 grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,2fr)] items-center gap-1 pr-1 text-xs">
      <span class="flex min-w-0 items-center gap-1 truncate" :class="!row.chain && !row.to && 'text-label'" :style="{ paddingLeft: `calc(${row.depth} * var(--indent) * 0.5 + 2px)` }">
        <Crosshair v-if="row.chain?.goal" v-tip="{ label: 'Goal', description: 'The bone this chain\'s IK places' }" class="size-3 shrink-0" />{{ row.name }}
      </span>
      <span class="truncate text-label">{{ row.chain ? chainLabel(row.chain.id) : '' }}</span>
      <button v-tip="{ label: 'Canonical bone', description: 'The canonical bone whose turn it takes; click to change' }" type="button"
        class="h-(--row) truncate rounded-field px-1 text-left hover:bg-field-inset-hover" :class="!row.to && 'text-label'" @click="choose(row, $event)">{{ row.to || 'None' }}</button>
    </div>
  </div>
</template>
