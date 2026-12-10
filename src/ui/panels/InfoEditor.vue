<script setup>
// The Info log, newest at the bottom: each command as the script line that runs it again, with its time and outcome.
// Click selects, Shift click extends, Ctrl click toggles; the Info keymap copies, replays and deletes the selection.
import { nextTick, ref, watch } from 'vue';
import { CircleAlert, CircleCheck } from '@lucide/vue';
import { selected, shown } from './info.js';
import { scriptLine } from './script.js';

const list = ref(null);
let anchor = null;
const time = (t) => new Date(t).toLocaleTimeString([], { hour12: false });

function pick(e, r) {
  const ids = shown.value.map((x) => x.id), set = new Set(e.ctrlKey || e.metaKey || e.shiftKey ? selected.value : []);
  if (e.shiftKey && anchor !== null) {
    const [a, b] = [ids.indexOf(anchor), ids.indexOf(r.id)].sort((x, y) => x - y);
    ids.slice(a, b + 1).forEach((id) => set.add(id));
  } else if ((e.ctrlKey || e.metaKey) && set.has(r.id)) set.delete(r.id);
  else { set.add(r.id); anchor = r.id; }
  selected.value = set;
}

// stays at the newest entry while it was already there
watch(() => shown.value.length, async () => {
  const el = list.value, atEnd = el && el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
  await nextTick();
  if (atEnd) el.scrollTop = el.scrollHeight;
});
</script>

<template>
  <div ref="list" role="listbox" aria-label="Info log" aria-multiselectable="true" class="bl-ui flex h-full min-h-0 flex-col overflow-y-auto bg-region py-1 font-mono text-xs">
    <div v-for="r in shown" :key="r.id" role="option" :aria-selected="selected.has(r.id)" :title="r.error"
      class="flex h-(--row) shrink-0 cursor-default select-none items-center gap-2 px-2"
      :class="[selected.has(r.id) ? 'bg-selection-muted' : 'hover:bg-field-inset-hover', !r.ok ? 'text-fail' : r.effect === 'edit' || r.effect === 'destructive' ? 'text-field-foreground' : 'text-label']"
      @pointerdown="pick($event, r)">
      <component :is="r.ok ? CircleCheck : CircleAlert" class="size-3.5 shrink-0 opacity-70" />
      <span class="shrink-0 text-label">{{ time(r.time) }}</span>
      <span :class="['min-w-0 truncate', !r.error && 'flex-1']">{{ scriptLine(r) }}</span>
      <span v-if="r.error" class="min-w-0 flex-1 truncate">{{ r.error }}</span>
    </div>
    <p v-if="!shown.length" class="m-auto font-sans text-label">Commands you run appear here.</p>
  </div>
</template>
