<script setup>
// Blender's keymap editor: every keymap with its items and their keys, found by name or by key. Click an item's keys
// to bind it to the next key or button pressed, with the modifiers held (Esc or a click elsewhere cancels; a press the
// input system took, the one that binds, opens no new capture). The box
// unbinds an item or binds it again; an item, a keymap or all of them restore Aya's own keys.
import { computed, reactive, ref } from 'vue';
import { Check, ChevronDown, ChevronRight, RotateCcw, Search, TriangleAlert, X } from '@lucide/vue';
import { keymaps } from '@/ui/registry.js';
import { keymapItems, overrides } from '@/ui/input/keymap.js';
import { BUTTONS, isModifierKey, isMouse, keyText, keysOf, parseKeys } from '@/ui/input/keys.js';
import { addModal } from '@/ui/input/events.js';
import { invoke } from '@/ui/input/invoke.js';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { describeItem } from './preferences.commands.js';

const query = ref(''), byKey = ref(false), expanded = reactive(new Set()), capturing = ref(null);
const attempt = (name, input) => run(name, input).catch(() => {});

const words = computed(() => query.value.toLowerCase().split(/\s+/).filter(Boolean));
const holds = (text) => words.value.every((w) => text.toLowerCase().includes(w));
// two items of one keymap on the same keys: only the first runs
const keysId = (b) => `${b.type} ${b.value} ${b.shift} ${b.ctrl} ${b.alt} ${b.any}`;
function rowsOf(name) {
  const items = keymapItems(name), on = Map.groupBy(items.filter((i) => i.binding), (i) => keysId(i.binding));
  return items.map((item) => ({ item, ...describeItem(item), key: item.binding ? keyText(item.binding) : '', changed: item.keys !== item.defaults,
    conflicts: item.binding ? on.get(keysId(item.binding)).filter((o) => o !== item).map((o) => describeItem(o).label) : [] }));
}
// the keymaps that act everywhere first, as Blender lists Window and Screen first
const FIRST = ['Window', 'Screen', 'User Interface'];
const names = () => [...FIRST.filter((n) => keymaps.has(n)), ...[...keymaps.keys()].filter((n) => !FIRST.includes(n))];
const shown = computed(() => names().map((name) => {
  const rows = rowsOf(name), found = rows.filter((r) => !words.value.length || (byKey.value ? holds(r.key) : holds(`${name} ${r.label} ${r.detail} ${r.item.command}`)));
  return { name, rows: found, total: rows.length, changed: rows.some((r) => r.changed) };
}).filter((k) => k.rows.length));
const changedAny = computed(() => Object.values(overrides.value).some((own) => Object.keys(own).length));
const isOpen = (name) => words.value.length > 0 || expanded.has(name);
const toggle = (name) => (expanded.has(name) ? expanded.delete(name) : expanded.add(name));

// the keys a press makes of an item's: a mouse button keeps the item's event (click, drag), a key its repeat
function keysFrom(item, event) {
  const was = item.binding ?? parseKeys(item.defaults || event.type), button = BUTTONS.includes(event.type) && BUTTONS.includes(was.type);
  return keysOf({ type: event.type, value: button ? was.value : 'PRESS', shift: event.shift, ctrl: event.ctrl, alt: event.alt, any: false, repeat: !isMouse(event.type) && was.repeat });
}
function capture(name, item, e) {
  const button = e.currentTarget;
  capturing.value = item.id;
  const done = () => { capturing.value = null; stop(); };
  const stop = addModal({ hints: [{ keys: 'Any key', label: 'Bind' }, { keys: 'Esc', label: 'Cancel' }], handle: (event) => {
    if (event.value !== 'PRESS' && event.value !== 'DOUBLE_CLICK') return false;
    if (event.type === 'ESC') { done(); return true; }
    if (isModifierKey(event.type) || /^TRACKPAD/.test(event.type)) return true;
    if (isMouse(event.type) && !button.contains(event.target)) { done(); return false; }
    done();
    attempt('preferences.keyitem_set', { keymap: name, item: item.id, keys: keysFrom(item, event) });
    return true;
  } });
}
const setActive = (name, item) => (item.binding ? attempt('preferences.keyitem_set', { keymap: name, item: item.id, keys: '' }) : attempt('preferences.keyitem_restore', { keymap: name, item: item.id }));
const ROW = 'flex h-(--row) min-w-0 items-center gap-1.5 rounded-field px-1';
const BUTTON = 'ui-button shrink-0';
</script>

<template>
  <div class="flex min-w-0 flex-col gap-1">
    <div class="flex min-w-0 items-center gap-1">
      <label class="flex h-(--row) min-w-16 flex-1 items-center gap-1 rounded-field bg-field-inset px-1.5">
        <Search class="size-3 shrink-0 text-label" />
        <input v-model="query" data-filter type="search" :aria-label="byKey ? 'Find items by key' : 'Find items by name'" :placeholder="byKey ? 'Key, e.g. ctrl z' : 'Name'"
          class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-label [&::-webkit-search-cancel-button]:appearance-none" @keydown.esc="query ? (query = '') : $event.target.blur()">
        <button v-if="query" type="button" aria-label="Clear search" class="text-label hover:text-foreground" @click="query = ''"><X class="size-3" /></button>
      </label>
      <div class="flex shrink-0 gap-px" role="radiogroup" aria-label="Find by">
        <button v-for="[key, label] in [[false, 'Name'], [true, 'Key-Binding']]" :key="label" type="button" role="radio" :aria-checked="byKey === key"
          :class="['h-(--row) px-2 first:rounded-l-field last:rounded-r-field', byKey === key ? 'bg-select text-text-hi' : 'bg-field text-field-foreground hover:bg-field-hover']" @click="byKey = key">{{ label }}</button>
      </div>
      <button v-if="changedAny" v-tip="{ command: 'preferences.keymap_restore', label: 'Restore All' }" type="button" :class="BUTTON" @click="invoke('preferences.keymap_restore', {}, { x: $event.clientX, y: $event.clientY })">
        <RotateCcw class="size-3" />Restore All
      </button>
    </div>
    <p v-if="!shown.length" class="m-0 px-1 text-label">No item {{ byKey ? 'is bound to' : 'is named' }} {{ query }}.</p>
    <section v-for="k in shown" :key="k.name" class="flex min-w-0 flex-col rounded-panel bg-panel">
      <header :class="[ROW, 'cursor-default bg-panel-header text-panel-title', isOpen(k.name) && 'rounded-b-none']" @click="toggle(k.name)">
        <component :is="isOpen(k.name) ? ChevronDown : ChevronRight" class="size-3.5 shrink-0 opacity-80" />
        <span class="truncate">{{ k.name }}</span>
        <span class="text-label">{{ words.length ? `${k.rows.length} of ${k.total}` : k.total }}</span>
        <span class="flex-1"></span>
        <button v-if="k.changed" v-tip="{ command: 'preferences.keymap_restore', input: { keymap: k.name }, label: `Restore ${k.name}` }" type="button" :class="BUTTON"
          @click.stop="attempt('preferences.keymap_restore', { keymap: k.name })"><RotateCcw class="size-3" />Restore</button>
      </header>
      <div v-if="isOpen(k.name)" class="flex flex-col p-(--panel-gap)">
        <div v-for="r in k.rows" :key="r.item.id" :class="[ROW, 'odd:bg-row-alt']">
          <button v-tip="{ label: r.item.binding ? 'Unbind' : 'Bind Again', description: r.item.binding ? 'Leave this item without keys' : 'Give this item its own keys back' }" type="button" role="checkbox" :aria-checked="!!r.item.binding"
            :aria-label="`${r.label} active`" class="grid size-3.5 shrink-0 place-items-center rounded-sm bg-field text-field-foreground hover:bg-field-hover" @click="setActive(k.name, r.item)">
            <Check v-if="r.item.binding" class="size-3" />
          </button>
          <span v-tip="{ label: r.label, description: r.item.command, path: r.item.id }" :class="['min-w-0 truncate', !r.item.binding && 'text-label']">{{ r.label }}</span>
          <span class="min-w-0 flex-1 truncate text-label">{{ r.detail }}</span>
          <TriangleAlert v-if="r.conflicts.length" v-tip="{ label: 'Same keys as', description: r.conflicts.join(', ') + ' in this keymap: only the first runs' }" class="size-3.5 shrink-0 text-weak" />
          <button type="button" :aria-label="`Keys of ${r.label}`" :title="capturing === r.item.id ? 'Press a key or button; Esc cancels' : 'Click, then press the new keys'"
            :class="['h-(--row) w-32 shrink-0 truncate rounded-field px-2', capturing === r.item.id ? 'bg-select text-text-hi' : r.item.binding ? 'bg-field text-field-foreground hover:bg-field-hover' : 'bg-field-inset text-label hover:bg-field-inset-hover']"
            @pointerdown.left="!$event.defaultPrevented && capture(k.name, r.item, $event)" @keydown.enter.prevent="capture(k.name, r.item, $event)">{{ capturing === r.item.id ? 'Press a key' : r.key || 'None' }}</button>
          <button v-if="r.changed" v-tip="{ command: 'preferences.keyitem_restore', label: 'Restore', description: `Back to ${r.item.defaults ? keyText(parseKeys(r.item.defaults)) : 'no keys'}` }" type="button"
            :aria-label="`Restore ${r.label}`" class="grid size-(--row) shrink-0 place-items-center rounded-field text-label hover:bg-field-hover hover:text-foreground"
            @click="attempt('preferences.keyitem_restore', { keymap: k.name, item: r.item.id })"><RotateCcw class="size-3" /></button>
          <span v-else class="size-(--row) shrink-0"></span>
        </div>
      </div>
    </section>
  </div>
</template>
