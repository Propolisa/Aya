<script setup>
// Tags typed in, each a chip in its colour. Tags in use are offered as you type (Up and Down pick, Enter, Tab or a comma
// adds); Backspace on an empty field takes the last off. Right click a chip to set its colour or give back its own.
import { computed, ref } from 'vue';
import { X } from '@lucide/vue';
import { run } from '@/aya.js';
import { openMenu } from '@/ui/menu.js';
import { ownColour, tagColour, tagsInUse, tidyTag } from './tags.js';

const props = defineProps({ tags: { type: Array, default: () => [] } });
const emit = defineEmits(['change']);
const typed = ref(''), focused = ref(false), at = ref(0), picker = ref(null), field = ref(null);
// (the offers drawn over the page, under the field, so no panel clips them)
const below = computed(() => { typed.value; focused.value; props.tags.length; const r = field.value?.getBoundingClientRect(); return r ? { left: `${r.left}px`, top: `${r.bottom + 2}px`, minWidth: `${r.width}px` } : {}; });
const offered = computed(() => {
  const q = tidyTag(typed.value).toLowerCase();
  return tagsInUse.value.filter((t) => !props.tags.includes(t) && t.toLowerCase().includes(q)).sort((a, b) => a.toLowerCase().startsWith(q) ? (b.toLowerCase().startsWith(q) ? 0 : -1) : (b.toLowerCase().startsWith(q) ? 1 : 0)).slice(0, 8);
});
const add = (tag) => { const t = tidyTag(tag); typed.value = ''; at.value = 0; if (t && !props.tags.includes(t)) emit('change', [...props.tags, t]); };
const remove = (tag) => emit('change', props.tags.filter((t) => t !== tag));
function key(e) {
  const pick = focused.value && typed.value && offered.value[at.value];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { at.value = Math.max(0, Math.min(offered.value.length - 1, at.value + (e.key === 'ArrowDown' ? 1 : -1))); e.preventDefault(); }
  else if (e.key === 'Enter' || e.key === ',' || (e.key === 'Tab' && typed.value)) { add(e.key === ',' || !pick ? typed.value : pick); e.preventDefault(); }
  else if (e.key === 'Backspace' && !typed.value && props.tags.length) remove(props.tags.at(-1));
  else if (e.key === 'Escape') { typed.value = ''; e.target.blur(); }
}
let colouring = '';
const setColour = (tag, colour) => run('tag.colour_set', { tag, colour }).catch(() => {});
const menu = (tag, e) => openMenu([{ label: 'Set Colour…', run: () => { colouring = tag; picker.value.value = tagColour(tag); picker.value.click(); } },
  { label: "Name's Colour", disabled: !ownColour(tag), run: () => setColour(tag, null) }, '-', { label: 'Remove', run: () => remove(tag) }], e, { title: tag });
</script>

<template>
  <div ref="field" class="relative flex min-h-(--row) min-w-0 flex-1 flex-wrap items-center gap-0.5 rounded-field bg-field-inset px-0.5 py-px" data-tag-field>
    <span v-for="t in tags" :key="t" class="flex h-4.5 items-center gap-0.5 rounded-full pr-0.5 pl-1.5 text-[11px] text-white" :style="{ background: tagColour(t) }"
      data-tag @contextmenu.prevent="menu(t, $event)">{{ t }}<button type="button" class="grid size-3.5 place-items-center rounded-full hover:bg-black/25" :aria-label="`Remove ${t}`" @click="remove(t)"><X class="size-2.5" /></button></span>
    <input v-model="typed" size="1" :placeholder="tags.length ? '' : 'Add tags'" spellcheck="false" autocomplete="off" aria-label="Add a tag"
      class="h-4.5 min-w-12 flex-1 bg-transparent px-1 text-xs text-field-foreground outline-none" data-tag-input
      @keydown="key" @focus="focused = true" @blur="focused = false; add(typed)" @input="at = 0">
    <Teleport to="body"><ul v-if="focused && offered.length" class="fixed z-50 rounded-widget bg-menu p-0.5 text-xs shadow-lg" :style="below" data-tag-offers>
      <li v-for="(t, i) in offered" :key="t" :class="['flex cursor-default items-center gap-1.5 rounded-widget px-1.5 leading-(--row)', i === at && 'bg-select text-text-hi']"
        @mousedown.prevent="add(t)" @mouseenter="at = i"><span class="size-2 rounded-full" :style="{ background: tagColour(t) }"></span>{{ t }}</li>
    </ul></Teleport>
    <input ref="picker" type="color" class="sr-only" tabindex="-1" @change="setColour(colouring, $event.target.value)">
  </div>
</template>
