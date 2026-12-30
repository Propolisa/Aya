<script setup>
// A reference as Blender's ID field: the kind's icon or a preview and the entry's name. Click to pick from the entries,
// each with its name, what it is and a preview, filtered as you type; None when the field may be left empty.
import { computed, ref, watch } from 'vue';
import { Box, Check, ChevronDown } from '@lucide/vue';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { state } from '@/aya.js';
import { entriesOf, refIssue, refOf } from '@/core/refs.js';
import { typeUIs } from '@/ui/registry.js';
import { useButton } from './button.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: null, label: String, path: String });
const emit = defineEmits(['commit']);
const SEARCH_FROM = 7;
const kind = computed(() => refOf(props.schema));
const type = computed(() => typeUIs.get(kind.value));
const entries = computed(() => (entriesOf(kind.value, state.value) ?? []).map((e) => ({ ...e,
  describe: e.describe ?? type.value?.detail?.(e.block), image: e.image ?? type.value?.image?.(e.block), icon: e.icon ?? type.value?.icon ?? Box })));
// (the entry chosen shows its kind's preview where it has one, as Blender's ID field does)
const chosen = computed(() => { const e = entries.value.find((x) => x.id === props.modelValue); return e && { ...e, image: e.image ?? type.value?.preview?.(state.value, [[e.id, 1]]) }; });
// (a name that leads nowhere is drawn so, and says why)
const issue = computed(() => refIssue(props.schema, props.modelValue, state.value));
const unset = computed(() => props.schema.safeParse(undefined));
const open = ref(false), query = ref('');
const matching = computed(() => { const q = query.value.toLowerCase(); return entries.value.filter((e) => !q || `${e.name} ${e.id} ${e.describe ?? ''}`.toLowerCase().includes(q)); });
// (results from more than one of the project, Global and Aya's own: a tab for each, opening on the chosen entry's)
const ORIGINS = { project: 'Project', global: 'Global', 'built-in': 'Aya' };
const origin = ref('project');
const counts = computed(() => Object.fromEntries(Object.keys(ORIGINS).map((o) => [o, matching.value.filter((e) => (e.origin ?? 'project') === o).length])));
const tabs = computed(() => Object.fromEntries(Object.entries(ORIGINS).filter(([o]) => counts.value[o] > 0))), tabbed = computed(() => Object.keys(tabs.value).length > 1);
const shown = computed(() => (tabbed.value ? matching.value.filter((e) => (e.origin ?? 'project') === origin.value) : matching.value));
watch(open, (on) => { if (on) origin.value = chosen.value?.origin ?? Object.keys(tabs.value)[0] ?? 'project'; });
const pick = (value) => { open.value = false; query.value = ''; emit('commit', value); };
const handlers = useButton({ get path() { return props.path; }, get schema() { return props.schema; }, get label() { return props.label; },
  get value() { return props.modelValue; }, commit: (v) => emit('commit', v) });
const row = (on) => ['flex w-full min-w-0 items-center gap-2 rounded-field px-1.5 py-1 text-left text-xs', on ? 'bg-selection text-selection-foreground' : 'hover:bg-menu-active hover:text-menu-active-foreground'];
</script>

<template>
  <div class="flex min-w-0 flex-1">
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <button type="button" role="combobox" :aria-label="label" :aria-expanded="open" :aria-invalid="!!issue" :title="issue || undefined" v-bind="handlers"
        class="flex h-(--row) min-w-0 flex-1 cursor-default select-none items-center gap-1 overflow-hidden rounded-field bg-field pl-1 pr-1 text-xs text-field-foreground shadow-field hover:bg-field-hover">
        <img v-if="chosen?.image" :src="chosen.image" alt="" class="size-(--row) shrink-0 rounded-sm">
        <component :is="chosen?.icon ?? type?.icon ?? Box" v-else class="size-3.5 shrink-0 opacity-80" />
        <span class="min-w-0 flex-1 truncate text-left" :class="issue ? 'text-fail' : !modelValue && 'text-label'">{{ chosen?.name ?? (modelValue || 'None') }}</span>
        <ChevronDown class="size-3.5 shrink-0 opacity-70" />
      </button>
    </PopoverTrigger>
    <PopoverContent data-popup align="start" class="bl-ui flex max-h-80 w-80 flex-col gap-1 bg-menu p-1 text-menu-foreground">
      <input v-if="entries.length >= SEARCH_FROM" v-model="query" :aria-label="`Search ${label}`" placeholder="Search"
        class="h-(--row) shrink-0 rounded-field bg-field-inset px-2 text-xs text-field-foreground outline-none">
      <div v-if="tabbed" role="tablist" class="flex shrink-0 gap-px">
        <button v-for="(text, o) in tabs" :key="o" type="button" role="tab" :aria-selected="origin === o" data-origin-tab
          :class="['h-(--row) flex-1 px-2 text-xs first:rounded-l-field last:rounded-r-field', origin === o ? 'bg-selection text-selection-foreground' : 'bg-field hover:bg-field-hover']" @click="origin = o">{{ text }} ({{ counts[o] }})</button>
      </div>
      <div role="listbox" :aria-label="label" class="flex min-h-0 flex-col overflow-y-auto">
        <button v-if="unset.success && !unset.data" type="button" role="option" :aria-selected="!modelValue" :class="row(!modelValue)" @click="pick(unset.data)">
          <span class="flex-1 text-label">None</span>
        </button>
        <button v-for="e in shown" :key="e.id" type="button" role="option" :aria-selected="e.id === modelValue" :class="row(e.id === modelValue)" @click="pick(e.id)">
          <img v-if="e.image" :src="e.image" alt="" class="size-8 shrink-0 rounded-sm">
          <component :is="e.icon" v-else class="size-3.5 shrink-0 opacity-80" />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate">{{ e.name }}</span>
            <span v-if="e.describe" class="line-clamp-2 text-ui-sm opacity-70">{{ e.describe }}</span>
          </span>
          <Check v-if="e.id === modelValue" class="size-3.5 shrink-0" />
        </button>
        <p v-if="!shown.length" class="m-0 px-1.5 py-1 text-xs text-label">{{ entries.length ? 'Nothing matches' : `No ${kind} yet` }}</p>
      </div>
    </PopoverContent>
  </Popover>
  </div>
</template>
