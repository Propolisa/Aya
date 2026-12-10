<script setup>
// A rule's action, picked from the actions its Character's built model has: each a family of recorded moves, shown by
// its most typical one looping, a few of them on hover; None for a rule that only holds a state; and moves pinned within
// the action. An action or pinned move the model lacks shows as missing.
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import { AlertTriangle, Check, ChevronDown, ChevronLeft, Pin, Sparkles } from '@lucide/vue';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { run, state } from '@/aya.js';
import { formatPath, getAt, parsePath } from '@/core/paths.js';
import { humanize } from '@/ui/props/schema.js';
import { useButton } from '@/ui/props/button.js';
import { characterOf, modelActions } from './action-picker.js';
import { missingOf } from './model-actions.js';
import MovePreview from './MovePreview.vue';
import MoveSearch from '@/semantic/MoveSearch.vue';
import { available } from '@/semantic/search.js';

const props = defineProps({ schema: { type: Object, required: true }, modelValue: null, label: String, path: String });
const emit = defineEmits(['commit']);
const NONE = 'none';

const keys = computed(() => parsePath(props.path)), rulePath = computed(() => formatPath(keys.value.slice(0, -1))), movesPath = computed(() => `${rulePath.value}.moves`);
const rule = computed(() => getAt(state.value, keys.value.slice(0, -1)) ?? {}), pins = computed(() => rule.value.moves ?? []);
const character = computed(() => characterOf(state.value, keys.value.at(-2)));
const actions = shallowRef(null), status = ref('');
watch(() => character.value && [character.value.pipeline, character.value.detail], (at) => {
  actions.value = null; status.value = at ? 'Loading the model' : 'No Character follows this rule';
  if (at) modelActions(...at).then((a) => { actions.value = a; status.value = ''; }, (e) => { status.value = e.message; });
}, { immediate: true });

const chosen = computed(() => actions.value?.find((a) => a.id === props.modelValue));
const warning = computed(() => (actions.value ? missingOf(actions.value, { action: props.modelValue, moves: pins.value }) : ''));
const counted = (a) => (a === chosen.value && pins.value.length ? `${pins.value.length} of ${a.moves.length}` : `${a.moves.length}`);
const open = ref(false), view = ref('actions'), hovered = ref(null), query = ref('');
const shown = computed(() => actions.value?.find((a) => a.id === (hovered.value ?? props.modelValue)));
const lost = computed(() => pins.value.filter((id) => chosen.value && !chosen.value.moves.some((m) => m.id === id)));

const choose = (id) => {
  open.value = false;
  if (id === props.modelValue) return;
  if (!pins.value.length) emit('commit', id);
  else run('data.set_many', { edits: [{ path: props.path, value: id }, { path: movesPath.value, value: [] }] }).catch(() => {});
};
const pin = (list) => run('data.set', { path: movesPath.value, value: list }).catch(() => {});
const toggle = (id) => pin(pins.value.includes(id) ? pins.value.filter((p) => p !== id) : [...pins.value, id]);
// a found move pins it, in its own action
const pinFound = (move) => (move.action === props.modelValue ? toggle(move.id)
  : run('data.set_many', { edits: [{ path: props.path, value: move.action }, { path: movesPath.value, value: [move.id] }] }).catch(() => {}));
const list = ref(null);
watch(open, async (on) => {
  if (!on) return;
  view.value = 'actions'; hovered.value = null;
  await nextTick(); list.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
});
const handlers = useButton({ get path() { return props.path; }, get schema() { return props.schema; }, get label() { return props.label; },
  get value() { return props.modelValue; }, commit: (v) => emit('commit', v) });
const row = (on) => ['flex w-full items-center gap-2 rounded-field px-1 py-0.5 text-left', on ? 'bg-menu-active text-menu-active-foreground' : 'hover:bg-field-hover'];
</script>

<template>
  <div class="flex min-w-0 flex-1">
    <Popover v-model:open="open">
      <PopoverTrigger as-child>
        <button type="button" role="combobox" :aria-label="label" v-bind="handlers"
          class="flex h-(--row) min-w-0 flex-1 items-center gap-1 overflow-hidden rounded-field bg-field pl-2 pr-1 text-xs text-field-foreground shadow-field hover:bg-field-hover">
          <AlertTriangle v-if="warning" class="size-3.5 shrink-0 text-fail" />
          <span class="min-w-0 flex-1 truncate text-left" :class="warning && 'text-fail'">{{ modelValue === NONE ? 'None' : humanize(modelValue ?? '') }}{{ warning ? ' (missing)' : '' }}</span>
          <Pin v-if="pins.length" class="size-3 shrink-0 opacity-70" />
          <ChevronDown class="size-3.5 shrink-0 opacity-70" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" class="bl-ui flex w-88 max-w-[calc(100vw-2rem)] flex-col gap-1 bg-menu p-1.5 text-xs text-menu-foreground" data-action-picker>
        <p v-if="warning" class="flex items-start gap-1 text-fail"><AlertTriangle class="mt-px size-3.5 shrink-0" />{{ warning }}</p>
        <p v-if="status" class="text-menu-muted">{{ status }}</p>

        <label v-if="available && actions" class="flex h-(--row) items-center gap-1 rounded-field bg-field px-1.5" title="Semantic search (dev server tool, research model, never exported)">
          <Sparkles class="size-3 shrink-0 text-menu-muted" />
          <input v-model="query" type="search" aria-label="Find moves by description" class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-menu-muted" placeholder="Find moves by description" @keydown.esc.stop="query = ''">
        </label>
        <MoveSearch v-if="available && actions && query.trim()" :query="query.trim()" :actions="actions" :pins="pins" @pick="pinFound" />

        <template v-else-if="view === 'actions'">
          <div class="flex flex-col gap-1 rounded-field bg-field-inset p-1">
            <div class="grid grid-cols-4 gap-1">
              <MovePreview v-for="m in shown?.typical ?? []" :key="m.atom" :move="m" class="aspect-square" />
            </div>
            <span class="truncate text-menu-muted">{{ shown ? `${humanize(shown.id)}: ${shown.typical.length} of its ${shown.moves.length} recorded moves, the most typical first` : 'None: plays no move, its layers hold while its situation does' }}</span>
          </div>
          <div ref="list" class="flex max-h-[min(45vh,18rem)] flex-col overflow-y-auto" role="listbox" @pointerleave="hovered = null">
            <button type="button" role="option" :aria-selected="modelValue === NONE" :class="row(modelValue === NONE)" @pointerenter="hovered = NONE" @click="choose(NONE)">
              <span class="grid size-9 shrink-0 place-items-center rounded-field bg-field-inset text-menu-muted">-</span>
              <span class="min-w-0 flex-1"><span class="block">None</span><span class="block truncate text-menu-muted">Holds a state, plays no move</span></span>
              <Check v-if="modelValue === NONE" class="size-3.5" />
            </button>
            <button v-if="actions && modelValue !== NONE && !chosen" type="button" role="option" aria-selected="true" :class="row(true)" @click="open = false">
              <span class="grid size-9 shrink-0 place-items-center rounded-field bg-field-inset"><AlertTriangle class="size-4 text-fail" /></span>
              <span class="min-w-0 flex-1"><span class="block text-fail">{{ humanize(modelValue ?? '') }} (missing)</span><span class="block truncate text-menu-muted">Not in this model</span></span>
            </button>
            <button v-for="a in actions ?? []" :key="a.id" type="button" role="option" :aria-selected="a === chosen" :data-action="a.id" :class="row(a === chosen)"
              @pointerenter="hovered = a.id" @click="choose(a.id)">
              <MovePreview :move="a.typical[0]" class="size-9 shrink-0" />
              <span class="min-w-0 flex-1">
                <span class="block">{{ humanize(a.id) }}</span>
                <span class="block truncate text-menu-muted">{{ a.id }} moves{{ Object.keys(a.axes).length ? `, by ${Object.keys(a.axes).join(', ')}` : '' }}</span>
              </span>
              <span class="shrink-0 tabular-nums text-menu-muted">{{ counted(a) }}</span>
              <Check v-if="a === chosen" class="size-3.5 shrink-0" />
            </button>
          </div>
          <button v-if="chosen" type="button" :class="row(false)" class="justify-between" data-pin-moves @click="view = 'moves'">
            <span class="flex items-center gap-1"><Pin class="size-3.5" />Pin Moves</span>
            <span class="text-menu-muted">{{ pins.length ? `${pins.length} pinned` : 'all moves play' }}</span>
          </button>
        </template>

        <template v-else-if="chosen">
          <div class="flex items-center gap-1">
            <button type="button" class="grid size-6 place-items-center rounded-field hover:bg-field-hover" title="Back to the actions" @click="view = 'actions'"><ChevronLeft class="size-4" /></button>
            <span class="min-w-0 flex-1 truncate">{{ humanize(chosen.id) }}: the moves it may play</span>
            <button type="button" class="rounded-field bg-field px-2 py-0.5 hover:bg-field-hover" :disabled="!pins.length" title="Unpin all: every move of the action plays" @click="pin([])">All</button>
          </div>
          <p class="text-menu-muted">{{ pins.length ? `${pins.length} pinned: the best of these is matched each time` : 'None pinned: the best of all is matched each time' }}</p>
          <p v-for="id in lost" :key="id" class="flex items-center gap-1 text-fail"><AlertTriangle class="size-3.5 shrink-0" /><span class="min-w-0 flex-1 truncate">{{ id }}</span>
            <button type="button" class="rounded-field px-1 hover:bg-field-hover" @click="toggle(id)">Unpin</button></p>
          <div class="grid max-h-[min(55vh,22rem)] grid-cols-4 gap-1 overflow-y-auto">
            <button v-for="m in chosen.moves" :key="m.atom" type="button" :aria-pressed="pins.includes(m.id)" :title="m.id"
              class="relative rounded-field" :class="pins.includes(m.id) ? 'bg-select-soft p-0.5 ring-2 ring-select' : 'hover:ring-1 hover:ring-border'" @click="toggle(m.id)">
              <MovePreview :move="m" class="pointer-events-none aspect-square" :class="pins.includes(m.id) && 'opacity-90'" />
              <Pin v-if="pins.includes(m.id)" class="absolute top-1 right-1 size-4 rounded-full bg-select p-0.5 text-menu" />
            </button>
          </div>
        </template>
      </PopoverContent>
    </Popover>
  </div>
</template>
