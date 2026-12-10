<script setup>
// A header's pull-down button, as Blender's: a press opens its menu (drag to an item and release to run it), a press
// on it again closes it, and while one is open the pointer moving onto a neighbour opens the neighbour's.
import { computed, ref } from 'vue';
import { menus } from './registry.js';
import { closeMenus, levels, openMenu } from './menu.js';

const props = defineProps({ menu: { type: String, required: true }, label: { type: String, default: '' } });
const el = ref(null);
const open = computed(() => levels[0]?.anchor.opener === el.value);
const press = () => (open.value ? closeMenus() : openMenu(props.menu, el.value, { held: 'LEFTMOUSE' }));
const enter = () => {
  const opener = levels[0]?.anchor.opener;
  if (opener && opener !== el.value && opener.parentElement === el.value.parentElement) openMenu(props.menu, el.value);
};
</script>

<template>
  <button ref="el" type="button" :data-menu-button="menu" :aria-expanded="open" :class="['bl-ui flex h-row shrink-0 items-center gap-1 rounded-widget px-2 outline-none', open ? 'bg-widget text-text-hi' : 'hover:bg-widget']"
    @pointerdown.left="press" @pointerenter="enter" @keydown.enter.prevent="press">
    <slot>{{ label || menus.get(menu)?.label }}</slot>
  </button>
</template>
