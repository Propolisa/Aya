<script setup>
// Blender's Properties editor: on the left a tab per kind of datablock that has panels here; beside it the active
// datablock of that kind (browse to another, make a linked one local, rename or delete it) and its panels. A linked one's
// link button lists, on hover, what its override cannot apply: list conflicts, and unused overrides to clear. When its
// library changed since it took its values in, a chip offers the change as a reconciliation: taken whole in a click
// when it reconciles on its own, else on hover each conflict kept as the project has it or taken as the library's.
import { computed, ref } from 'vue';
import { ArrowDown, Box, ChevronDown, Link, Plus, X } from '@lucide/vue';
import { panels, typeUIs, ui } from '@/ui/registry.js';
import { types, withBuiltIns } from '@/core/doc.js';
import { conflictsAt, customOf, libraries, linkRevisions, unusedAt, upstreamOf } from '@/core/library.js';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { newCommandFor } from '@/core/builtins.js';
import { invoke } from '@/ui/input/invoke.js';
import { ctx, run, state } from '@/aya.js';
import PanelRegion from '@/ui/panels/PanelRegion.vue';
import { layoutOf } from '@/ui/panels/panel-state.js';
import { openMenu } from '@/ui/menu.js';
import { linkMenu } from './props.commands.js';
import { vTip } from '@/ui/panels/tooltip.js';
import Prop from './Prop.vue';
import { LINKED, activeId, activePath, followChanges } from './active.js';
import { iconClass, tabsOf } from './contexts.js';

followChanges();
const iconOf = (collection) => typeUIs.get(collection)?.icon ?? Box;
const labelOf = (collection) => typeUIs.get(collection)?.label ?? types.get(collection)?.name ?? collection;
const layout = layoutOf('properties', 'main');
const kinds = computed(() => [...new Set([...panels.values()].filter((p) => p.editor === 'properties' && p.category).map((p) => p.category))]);
const tabs = computed(() => tabsOf(kinds.value, layout.tab));
const tab = computed(() => (tabs.value.some((t) => t.collection === layout.tab) ? layout.tab : tabs.value[0]?.collection));
const type = computed(() => types.get(tab.value));
const path = computed(() => activePath(tab.value));
const made = computed(() => newCommandFor(type.value));
const browser = ref(null);

// (a kind another links: choosing one links it there, as Blender's ID browser does)
const choose = (collection, id) => { const [by, field] = LINKED[collection] ?? []; return by && activeId(by)
  ? run('data.set', { path: `${activePath(by)}.${field}`, value: id }).catch(() => {}) : (ui.active[collection] = id); };
const browse = () => openMenu(Object.values(withBuiltIns(tab.value, state.value[tab.value])).map(({ id, name }) => ({ label: name, checked: id === activeId(tab.value), run: () => choose(tab.value, id) })),
  browser.value, { title: type.value.name });
const show = (context) => run('properties.context', { context }).catch(() => {});
const remove = () => run('data.remove', { path: path.value }).catch(() => {});
const link = computed(() => path.value && state.value[tab.value]?.[activeId(tab.value)]?.link);
const conflicts = computed(() => (link.value ? conflictsAt(state.value, [tab.value, activeId(tab.value)]) : []));
const unused = computed(() => (link.value ? Object.keys(unusedAt(state.value, [tab.value, activeId(tab.value)])) : []));
// (the revision it reads, and whether its library has a newer one: docs/revisions.md)
const revisions = computed(() => link.value && linkRevisions(tab.value, link.value));
const attempt = (name, input) => run(name, input).catch(() => {});
// (what its library changed since it took its values in; the conflicts the person gives to the library's side)
const upstream = computed(() => link.value && state.value && upstreamOf(type.value, ctx.doc.stored[tab.value]?.[activeId(tab.value)] ?? {}));
const theirs = ref(new Set());
const side = (c, library) => { const next = new Set(theirs.value); if (library) next.add(c.path); else next.delete(c.path); theirs.value = next; };
const take = () => attempt('data.reconcile', { path: path.value, theirs: [...theirs.value].filter((p) => upstream.value?.conflicts.some((c) => c.path === p)) }).then(() => { theirs.value = new Set(); });
const from = computed(() => link.value && `${libraries.get(link.value.library)?.label ?? link.value.library} › ${link.value.id}`);
const custom = computed(() => link.value && customOf(state.value, [tab.value, activeId(tab.value)]));
const counted = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : '');
const customText = computed(() => {
  const c = custom.value, parts = c && [counted(c.changed, 'value changed', 'values changed'), counted(c.added, 'item added', 'items added'), counted(c.removed, 'removed', 'removed'), c.reordered ? 'reordered' : ''].filter(Boolean);
  return parts?.length ? `Here: ${parts.join(', ')}` : '';
});
const shown = (v) => (v === undefined ? 'removed' : JSON.stringify(v));
const linkOptions = (e) => openMenu(linkMenu(ctx, path.value), e.currentTarget, { title: 'Library Override' });
// (an override path starts with a field name or a quoted key)
const clear = (override) => attempt('data.override_reset', { path: `${path.value}${override.startsWith('[') ? '' : '.'}${override}` });
</script>

<template>
  <div class="bl-ui flex h-full min-h-0 bg-region text-xs">
    <nav class="flex flex-col items-end gap-px bg-region-tabs py-(--panel-gap) pl-1" aria-label="Properties tabs">
      <template v-for="{ collection: c, gap } in tabs" :key="c">
        <span v-if="gap" class="h-(--tab-gap)" aria-hidden="true" />
        <button v-tip="{ label: labelOf(c), description: types.get(c)?.describe }" type="button" :aria-pressed="c === tab"
          class="flex size-(--tab-size) items-center justify-center rounded-l-field" :class="c === tab ? 'bg-region' : 'bg-tab hover:bg-tab-hover'" @click="show(c)">
          <component :is="iconOf(c)" class="size-4" :class="iconClass(c) || (c === tab ? 'text-panel-title' : 'text-label')" />
        </button>
      </template>
    </nav>
    <div class="flex min-w-0 flex-1 flex-col">
      <div v-if="type && !typeUIs.get(tab)?.single" class="flex items-center gap-px px-(--panel-gap) pt-(--panel-gap)">
        <button ref="browser" v-tip="{ label: `Browse ${type.name}`, description: `Choose the ${type.name} to show` }" type="button"
          class="flex h-(--row) items-center gap-0.5 rounded-l-field bg-field px-1.5 text-field-foreground hover:bg-field-hover" @click="browse">
          <component :is="iconOf(tab)" class="size-3.5" :class="iconClass(tab)" /><ChevronDown class="size-3 opacity-70" />
        </button>
        <HoverCard v-if="link" :open-delay="500" :close-delay="200">
          <HoverCardTrigger as-child>
            <button type="button" aria-label="Library Override" class="flex size-(--row) items-center justify-center bg-field hover:bg-field-hover"
              :class="conflicts.length || unused.length ? 'text-fail' : 'text-overridden'" @click="linkOptions">
              <Link class="size-3.5" />
            </button>
          </HoverCardTrigger>
          <HoverCardContent align="start" class="bl-ui flex w-auto max-w-96 flex-col gap-1 border-0 bg-tooltip px-2.5 py-2 text-xs text-tooltip-foreground">
            <div class="font-medium">From {{ from }}</div>
            <div v-if="revisions" class="text-tooltip-muted">{{ link.version === undefined ? `Follows its latest revision, ${revisions.latest.n}` : `Took in revision ${revisions.current?.n ?? link.version}${revisions.newer ? ` of ${revisions.latest.n}` : ', its latest'}` }}</div>
            <div data-custom :class="customText ? 'text-overridden' : 'text-tooltip-muted'">{{ customText || `Nothing changed here: it plays ${from} as it is` }}</div>
            <div class="text-tooltip-muted">Change any value or add, remove and reorder its named items: each is kept as this project's own, in the override colour, and the rest follows {{ from }} as it took it in. Click for Make Local Copy, Make Local and Reset All Overrides</div>
            <section v-if="upstream" aria-label="Upstream Changes" class="mt-1 flex flex-col gap-1">
              <div class="flex items-center gap-2">
                <span class="flex-1 font-medium">Upstream: {{ upstream.changes.length }} {{ upstream.changes.length === 1 ? 'change' : 'changes' }}{{ upstream.conflicts.length ? `, ${upstream.conflicts.length} where they meet its edits` : ', reconciled with its edits' }}</span>
                <button v-tip="{ command: 'data.reconcile', label: 'Take', description: `Take the library's changes in, its own edits kept but those set to Theirs` }" type="button"
                  class="h-(--row) rounded-field bg-field px-1.5 text-field-foreground hover:bg-field-hover" @click="take">Take</button>
              </div>
              <div v-for="c in upstream.changes" :key="c.path" class="truncate font-mono text-tooltip-muted">{{ c.path || 'all' }}</div>
              <div v-for="c in upstream.conflicts" :key="c.path" :data-conflict="c.path" class="flex flex-col gap-0.5">
                <span class="min-w-0 truncate font-mono">{{ c.path }}</span>
                <div v-if="c.kind !== 'list'" class="flex gap-1">
                  <button type="button" :aria-pressed="!theirs.has(c.path)" class="h-(--row) min-w-0 flex-1 truncate rounded-field px-1.5 text-left" :class="theirs.has(c.path) ? 'bg-field text-label hover:bg-field-hover' : 'bg-field-active text-panel-title font-medium ring-1 ring-current'" @click="side(c, false)">Mine {{ shown(c.mine) }}</button>
                  <button type="button" :aria-pressed="theirs.has(c.path)" class="h-(--row) min-w-0 flex-1 truncate rounded-field px-1.5 text-left" :class="theirs.has(c.path) ? 'bg-field-active text-panel-title font-medium ring-1 ring-current' : 'bg-field text-label hover:bg-field-hover'" @click="side(c, true)">Theirs {{ shown(c.theirs) }}</button>
                </div>
              </div>
            </section>
            <div v-for="c in conflicts" :key="c" class="text-tooltip-muted">Conflict: {{ c }}</div>
            <section v-if="unused.length" aria-label="Unused Overrides" class="mt-1 flex flex-col gap-1">
              <div class="flex items-center gap-2">
                <span class="flex-1 font-medium">Unused Overrides</span>
                <button v-tip="{ command: 'data.override_clear_unused', label: 'Clear All' }" type="button" class="h-(--row) rounded-field bg-field px-1.5 text-field-foreground hover:bg-field-hover"
                  @click="attempt('data.override_clear_unused', { path })">Clear All</button>
              </div>
              <div class="text-tooltip-muted">Its library no longer has what these override</div>
              <div v-for="o in unused" :key="o" :data-unused="o" class="flex items-center gap-2">
                <span class="min-w-0 flex-1 truncate font-mono">{{ o }}</span>
                <button v-tip="{ command: 'data.override_reset', label: 'Clear', description: 'Clear this unused override: Reset to Library at its path' }" type="button"
                  class="h-(--row) rounded-field bg-field px-1.5 text-field-foreground hover:bg-field-hover" @click="clear(o)">Clear</button>
              </div>
            </section>
            <div class="font-mono text-tooltip-muted opacity-80">Commands: data.make_local_copy, data.make_local, data.override_reset</div>
          </HoverCardContent>
        </HoverCard>
        <button v-if="upstream" v-tip="{ command: 'data.reconcile', label: 'Take Upstream Changes', description: `${from} changed ${upstream.changes.length} ${upstream.changes.length === 1 ? 'value' : 'values'}${revisions?.newer ? ` (revision ${revisions.current.n} to ${revisions.latest.n})` : ''}; ${upstream.conflicts.length ? `${upstream.conflicts.length} meet its edits: hover the link to choose Mine or Theirs for each` : 'they reconcile with its edits. Click to take them in'}` }"
          type="button" data-upstream class="flex h-(--row) shrink-0 items-center gap-0.5 bg-field px-1.5 font-mono hover:bg-field-hover" :class="upstream.conflicts.length ? 'text-fail' : 'text-weak'" @click="upstream.conflicts.length ? linkOptions($event) : take()">
          <ArrowDown class="size-3" />{{ upstream.changes.length }}
        </button>
        <Prop v-if="path" :path="`${path}.name`" text="" class="rounded-none" />
        <button v-else v-tip="{ command: made.command, label: `New ${type.name}` }" type="button"
          class="flex h-(--row) flex-1 items-center gap-1 rounded-r-field bg-field px-2 text-field-foreground hover:bg-field-hover" @click="invoke(made.command, made.input, $event)">
          <Plus class="size-3.5" />New {{ type.name }}
        </button>
        <button v-if="path" v-tip="{ command: 'data.remove', label: `Delete ${type.name}` }" type="button" :aria-label="`Delete ${type.name}`"
          class="flex size-(--row) items-center justify-center rounded-r-field bg-field text-field-foreground hover:bg-field-hover" @click="remove">
          <X class="size-3.5" />
        </button>
      </div>
      <PanelRegion editor="properties" region="main" :category="tab" class="min-h-0 flex-1" />
    </div>
  </div>
</template>
