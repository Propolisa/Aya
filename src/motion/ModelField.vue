<script setup>
// The model a character is drawn as: its head portrait and name; click to choose another, or the skeleton alone.
import { computed, ref, shallowRef } from 'vue';
import { Bone, ChevronDown } from '@lucide/vue';
import { run } from '@/aya.js';
import { models } from '@/motions/player.js';
import { openMenu } from '@/ui/menu.js';
import { vTip } from '@/ui/panels/tooltip.js';
import Split from '@/ui/props/Split.vue';

const props = defineProps({ path: { type: String, required: true }, value: { type: String, required: true } });
const root = ref(null), known = shallowRef({});
models().then((m) => { known.value = Object.fromEntries(Object.entries(m.MODELS).map(([k, { name }]) => [k, { name, thumb: m.thumbOf(k, 64) }])); });
const chosen = computed(() => known.value[props.value]);
const choose = (value) => run('data.set', { path: props.path, value }).catch(() => {});
const open = () => openMenu([{ label: 'Skeleton', checked: props.value === 'skeleton', run: () => choose('skeleton') }, '-',
  ...Object.entries(known.value).map(([k, m]) => ({ label: m.name, image: m.thumb, checked: k === props.value, run: () => choose(k) }))], root.value, { title: 'Model' });
</script>

<template>
  <Split label="Model">
    <button ref="root" v-tip="{ label: 'Model', description: 'The model it is drawn as, or the skeleton alone', path }" type="button"
      class="flex h-(--row) min-w-0 flex-1 items-center gap-1.5 rounded-field bg-field pl-1 pr-1 text-xs text-field-foreground shadow-field hover:bg-field-hover" @click="open">
      <img v-if="chosen" :src="chosen.thumb" alt="" class="size-row"><Bone v-else class="size-3.5" />
      <span class="min-w-0 flex-1 truncate text-left">{{ chosen?.name ?? (value === 'skeleton' ? 'Skeleton' : value) }}</span>
      <ChevronDown class="size-3.5 shrink-0 opacity-70" />
    </button>
  </Split>
</template>
