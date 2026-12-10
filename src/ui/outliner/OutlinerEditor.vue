<script setup>
// Blender's Outliner: each row indented under its parent, with its disclosure triangle, icon and name; selected rows
// highlighted and the active one brightest, a linked datablock with the link icon. In Data API mode each value is its
// field, edited in place. The Outliner keymap acts on the row under the pointer, which this keeps in outliner.hovered.
import { computed, nextTick, watch } from 'vue';
import { Box, Braces, ChevronRight, Dot, Link, List } from '@lucide/vue';
import { ctx, state, run } from '@/aya.js';
import { types } from '@/core/doc.js';
import { typeUIs, ui } from '@/ui/registry.js';
import { levels } from '@/ui/menu.js';
import Prop from '@/ui/props/Prop.vue';
import { kindOf } from '@/ui/props/schema.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { customOf, libraries, upstreamOf } from '@/core/library.js';
import { outliner, outlinerRows } from './outliner.js';

const rows = computed(() => outlinerRows(state.value, outliner));
const FIELD_ICONS = { object: Braces, record: Braces, list: List };
const iconOf = (r) => (r.kind === 'field' ? FIELD_ICONS[kindOf(r.schema)] ?? Dot : typeUIs.get(r.collection)?.icon ?? Box);
const detailOf = (r) => (r.kind === 'block' ? typeUIs.get(r.collection)?.detail?.(state.value[r.collection][r.id]) : r.count && r.kind === 'field' ? r.count : '');
const isActive = (r) => r.path === outliner.active;
const isActiveBlock = (r) => r.kind === 'block' && ui.active[r.collection] === r.id;
// (a linked row's state: its own changes, and its library's since it took it in, each a share of the link's tooltip)
const linkOf = (r) => {
  const custom = customOf(state.value, [r.collection, r.id]), upstream = upstreamOf(types.get(r.collection), ctx.doc.stored[r.collection]?.[r.id]);
  const own = custom && custom.changed + custom.added + custom.removed + +custom.reordered;
  return { custom: !!own, upstream, tip: {
    label: `From ${libraries.get(r.link.library)?.label ?? r.link.library} › ${r.link.id}`,
    description: [own ? `${own} ${own === 1 ? 'change' : 'changes'} of its own, in the override colour` : 'Plays its library as it is',
      upstream && `its library changed ${upstream.changes.length} since it took it in${upstream.conflicts.length ? `, ${upstream.conflicts.length} meeting its own` : ''}: Take in Properties`].filter(Boolean).join('; '),
  } };
};

const hover = (e) => { outliner.hovered = e.target.closest?.('[data-key]')?.dataset.key ?? null; };
// (kept while a menu opened on a row is in use, so its items act on that row)
const leave = () => { if (!levels.length) outliner.hovered = null; };
const toggle = (r) => run('outliner.item_openclose', { path: r.path }).catch(() => {});

const finishRename = (r, e) => {
  if (outliner.renaming !== r.path) return;
  const name = e.target.value.trim();
  outliner.renaming = null;
  if (name && name !== r.label) run('data.set', { path: `${r.path}.name`, value: name }).catch(() => {});
};
const focusRename = (el) => { if (el && document.activeElement !== el) { el.focus(); el.select(); } };

watch(() => outliner.scrollTo, async (path) => {
  if (!path) return;
  await nextTick();
  document.querySelector(`[data-select="outliner"] [data-key="${CSS.escape(path)}"]`)?.scrollIntoView({ block: 'nearest' });
  outliner.scrollTo = null;
});
</script>

<template>
  <div class="bl-ui h-full overflow-y-auto bg-region py-0.5 text-xs select-none" role="tree" aria-label="Outliner" aria-multiselectable="true" data-select="outliner"
    @pointerover="hover" @pointerleave="leave">
    <div v-for="(r, i) in rows" :key="r.path" role="treeitem" :data-key="r.path" :aria-level="r.depth + 1" :aria-selected="outliner.selected.has(r.path)"
      :aria-expanded="r.expandable ? r.open : undefined"
      class="flex h-(--row) min-w-0 cursor-default items-center gap-1 pr-1.5"
      :class="[outliner.selected.has(r.path) ? (isActive(r) ? 'bg-selection text-selection-foreground' : 'bg-selection-muted') : isActive(r) ? 'bg-field-inset-hover' : i % 2 ? 'bg-row-alt hover:bg-field-inset-hover' : 'hover:bg-field-inset-hover']"
      :style="{ paddingLeft: `calc(${r.depth} * var(--indent) + 2px)` }">
      <button v-if="r.expandable" type="button" :aria-label="r.open ? 'Close' : 'Open'" class="grid size-4 shrink-0 place-items-center rounded-field text-label hover:text-foreground" @click="toggle(r)">
        <ChevronRight class="size-3 transition-transform" :class="r.open && 'rotate-90'" />
      </button>
      <span v-else class="w-4 shrink-0" />
      <component :is="iconOf(r)" class="size-3.5 shrink-0" :class="r.kind === 'field' ? 'text-label' : 'opacity-90'" />
      <input v-if="outliner.renaming === r.path" :ref="focusRename" :value="r.label" aria-label="Name" class="h-[calc(var(--row)-2px)] min-w-0 flex-1 rounded-field bg-field-edit px-1 text-field-foreground outline-none"
        @keydown.enter="$event.target.blur()" @keydown.esc="outliner.renaming = null" @blur="finishRename(r, $event)">
      <span v-else class="min-w-0 truncate" :class="[r.kind === 'collection' && (r.count ? 'font-medium' : 'text-label'), isActiveBlock(r) && 'text-text-hi']">{{ r.label }}</span>
      <span v-if="r.link" v-tip="linkOf(r).tip" class="relative shrink-0" :data-upstream="linkOf(r).upstream ? (linkOf(r).upstream.conflicts.length ? 'conflicts' : 'clean') : undefined">
        <Link class="size-3" :class="linkOf(r).custom ? 'text-overridden' : 'text-label'" aria-label="Linked" />
        <span v-if="linkOf(r).upstream" class="absolute -right-0.5 -top-0.5 size-1.5 rounded-full" :class="linkOf(r).upstream.conflicts.length ? 'bg-fail' : 'bg-weak'" />
      </span>
      <span v-if="r.kind === 'collection'" class="shrink-0 text-label tabular-nums">{{ r.count }}</span>
      <span class="min-w-2 flex-1" />
      <span v-if="detailOf(r)" class="shrink-0 truncate text-label tabular-nums">{{ detailOf(r) }}</span>
      <div v-if="outliner.mode === 'data_api' && r.kind === 'field' && !r.expandable" class="flex w-1/2 shrink-0"><Prop :path="r.path" text="" /></div>
    </div>
    <p v-if="!rows.length" class="m-4 text-center text-label">Nothing matches "{{ outliner.filter }}".</p>
  </div>
</template>
