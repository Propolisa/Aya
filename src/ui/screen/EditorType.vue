<script setup>
import { computed, ref } from 'vue';
import { ChevronDown } from '@lucide/vue';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { editors } from '@/ui/registry.js';
import { run } from '@/aya.js';

// Blender's editor type menu at the start of every area header.
const props = defineProps({ area: { type: String, required: true }, editor: { type: String, required: true } });
const open = ref(false);
const current = computed(() => editors.get(props.editor));
// Blender's groups, in its order
const GROUPS = ['General', 'Animation', 'Scripting', 'Data'];
const groups = computed(() => Object.entries(Object.groupBy(editors.values(), (e) => e.group ?? 'General')).sort(([a], [b]) => GROUPS.indexOf(a) - GROUPS.indexOf(b)));
const choose = (id) => { open.value = false; run('screen.space_type_set_or_cycle', { space_type: id, area: props.area }).catch(() => {}); };
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <button type="button" :title="`Editor Type: ${current?.name ?? editor}`" aria-label="Editor Type"
        class="flex h-row shrink-0 items-center gap-0.5 rounded-widget bg-field px-1.5 text-foreground shadow-[inset_0_0_0_1px_var(--outline)] hover:bg-widget">
        <component :is="current?.icon" class="size-3.5" /><ChevronDown class="size-2.5 text-muted-foreground" />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" :side-offset="2" :collision-padding="8" class="flex w-auto min-w-44 gap-3 bg-menu p-1 text-ui">
      <div v-for="[group, list] in groups" :key="group" class="flex flex-col">
        <div class="px-2 py-0.5 text-ui-sm text-muted-foreground">{{ group }}</div>
        <button v-for="e in list" :key="e.id" type="button" :class="['flex h-row items-center gap-2 rounded-widget px-2 text-left hover:bg-select hover:text-text-hi', e.id === editor && 'bg-select-soft']" @click="choose(e.id)">
          <component :is="e.icon" class="size-3.5" />{{ e.name }}
        </button>
      </div>
    </PopoverContent>
  </Popover>
</template>
