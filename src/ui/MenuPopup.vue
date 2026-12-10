<script setup>
// One open menu: its rows with their keys, accelerator letters underlined, and a search field while searching.
import { nextTick, onMounted, ref, watch } from 'vue';
import { Check, ChevronRight, Search } from '@lucide/vue';
import { activate, hideTip, hover, place, search, showTab } from './menu.js';

const props = defineProps({ menu: { type: Object, required: true }, level: { type: Number, required: true } });
const root = ref(null), field = ref(null), style = ref({ left: '-100vw', top: '0px' });
// the row whose variant icon is under the pointer, shown with that variant's label
const over = ref(null);
const shown = (row, i) => (over.value?.[0] === i ? row.variants[over.value[1]] : row);
const searching = () => props.menu.query !== null;

onMounted(() => { props.menu.el = root.value; style.value = place(props.menu, root.value); if (searching()) field.value?.focus(); });
watch(searching, async (now) => { if (!now) return; await nextTick(); field.value?.focus(); });

// A search row no menu or editor names shows what it does.
const described = (row) => props.menu.find && !row.path?.length && row.describe;
// The label split around its accelerator letter, the first at a word's start if any.
const parts = ({ label, accel }) => {
  const at = accel ? label.toLowerCase().search(new RegExp(`\\b${accel}`)) : -1, i = at >= 0 ? at : accel ? label.toLowerCase().indexOf(accel) : -1;
  return i < 0 ? [label, '', ''] : [label.slice(0, i), label[i], label.slice(i + 1)];
};
</script>

<template>
  <div ref="root" :data-menu="level" role="menu" :style="style" :class="['bl-ui fixed z-50 flex flex-col rounded-md border bg-popover p-1 text-xs text-popover-foreground shadow-lg',
    menu.find ? 'w-[28rem]' : 'min-w-44']" :aria-label="menu.title" @contextmenu.prevent @pointerdown="$event.target !== field && $event.preventDefault()">
    <div v-if="menu.title" class="px-2 pt-0.5 pb-1 font-semibold">{{ menu.title }}</div>
    <div v-if="menu.tabs" role="tablist" class="mb-1 flex gap-px px-1">
      <button v-for="(t, i) in menu.tabs" :key="t.label" type="button" role="tab" :aria-selected="menu.tab === i" data-menu-tab
        :class="['h-(--menu-row) flex-1 px-2 first:rounded-l-sm last:rounded-r-sm', menu.tab === i ? 'bg-select text-text-hi' : 'bg-widget hover:bg-widget-hover']" @click="showTab(menu, i)">{{ t.label }}</button>
    </div>
    <label v-if="menu.query !== null" class="mb-1 flex h-(--menu-row) shrink-0 items-center gap-1.5 rounded-sm border bg-background px-1.5">
      <Search class="size-3.5 text-muted-foreground" />
      <input ref="field" :value="menu.query" class="min-w-0 flex-1 bg-transparent outline-none" spellcheck="false" @input="search(menu, $event.target.value)">
    </label>
    <div :class="['min-h-0 overflow-y-auto', menu.find && 'max-h-[60vh]']">
      <template v-for="(row, i) in menu.rows" :key="i">
        <div v-if="row.separator" class="mx-1 my-1 h-px bg-border"></div>
        <div v-else :data-row="i" role="menuitem" :aria-disabled="row.disabled" :data-command="row.command"
          :class="['flex h-(--menu-row) cursor-default items-center gap-2 rounded-sm px-2 whitespace-nowrap',
            i === menu.active && (row.disabled ? 'bg-secondary' : 'bg-menu-active text-menu-active-foreground'), row.disabled && 'opacity-50']"
          @pointermove="hover(level, i)" @pointerleave="hideTip" @click="activate(level, i)">
          <span class="grid w-3.5 shrink-0 place-items-center"><Check v-if="row.checked" class="size-3.5" /></span>
          <span class="flex min-w-0 flex-1 items-center gap-1 truncate">
            <img v-if="row.image" :src="row.image" alt="" class="size-(--menu-row) shrink-0">
            <template v-for="(p, k) in row.path ?? []" :key="k"><span class="opacity-60">{{ p }}</span><ChevronRight class="size-3 shrink-0 opacity-60" /></template>
            <span :class="['truncate', described(row) && 'shrink-0']">{{ parts(shown(row, i))[0] }}<u>{{ parts(shown(row, i))[1] }}</u>{{ parts(shown(row, i))[2] }}</span>
            <span v-if="described(row)" class="truncate pl-2 opacity-60">{{ row.describe }}</span>
          </span>
          <span v-if="row.key" class="shrink-0 pl-4 opacity-60">{{ row.key }}</span>
          <ChevronRight v-if="row.submenu" class="size-3.5 shrink-0" />
          <button v-for="(v, k) in row.variants ?? []" :key="k" type="button" :data-variant="k" :aria-label="v.label" class="-mr-1 grid size-(--menu-row) shrink-0 place-items-center rounded-sm opacity-70 hover:bg-widget-hover hover:opacity-100"
            @pointerenter="over = [i, k]; hideTip()" @pointerleave="over = null" @click.stop="activate(level, i, false, k)"><component :is="v.icon" class="size-3.5" /></button>
        </div>
      </template>
      <div v-if="menu.query !== null && !menu.rows.length" class="px-2 py-1 text-muted-foreground">Nothing matches</div>
    </div>
  </div>
</template>
