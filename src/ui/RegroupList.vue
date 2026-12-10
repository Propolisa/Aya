<script setup>
// Items in groups, regrouped by hand: an item dragged onto another group's item goes before it, onto a group's end
// after its last, onto New Group into a group of its own. Split starts a new group at an item, Merge adds a group to
// the one before it. The groups are plain data ([{ items }], regroup.js); each change is emitted, not made.
import { onUnmounted } from 'vue';
import { vDrag } from '@/ui/input/index.js';
import { lists } from './regroup-drop.js';

const props = defineProps({ groups: { type: Array, required: true }, label: { type: Function, default: (item) => String(item) } });
const emit = defineEmits(['move', 'split', 'merge']);
const id = lists.add((item, group, at) => emit('move', item, group, at));
onUnmounted(() => lists.remove(id));
const dragged = (item) => () => [{ type: 'regroup', value: { list: id, item }, label: props.label(item) }];
</script>

<template>
  <div class="flex flex-col gap-2" :data-regroup="id">
    <section v-for="(group, g) in groups" :key="g" class="flex flex-col gap-1 rounded-sm bg-secondary p-2" :data-regroup-group="g">
      <header class="flex items-center gap-2">
        <slot name="group" :group="group" :index="g" />
        <button v-if="g > 0" type="button" class="ml-auto rounded-widget bg-widget px-2 hover:bg-widget-hover" data-regroup-merge @click="emit('merge', g - 1, g)">Merge Up</button>
      </header>
      <div v-for="(item, at) in group.items" :key="String(item)" v-drag="dragged(item)" class="flex cursor-grab items-center gap-2 rounded-widget bg-widget p-1 hover:bg-widget-hover" :data-regroup-at="at">
        <slot name="item" :item="item" :index="at" :group="group" />
        <button v-if="at > 0" type="button" class="ml-auto rounded-widget px-2 text-muted-foreground hover:bg-widget-hover hover:text-text-hi" data-regroup-split @click.stop="emit('split', g, at)">Split Here</button>
      </div>
      <div class="h-3 rounded-widget" :data-regroup-at="group.items.length" />
    </section>
    <div class="rounded-sm border border-dashed border-border p-2 text-center text-muted-foreground" :data-regroup-group="groups.length" data-regroup-at="0">Drop here for a new group</div>
  </div>
</template>
