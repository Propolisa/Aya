<script setup>
// The Action picker's search by description (dev server only, see search.js): every move of the model ranked by how well
// it matches, looping previews with their action and score; picking one pins it (and chooses its action).
import { ref, shallowRef, watch } from 'vue';
import { Pin } from '@lucide/vue';
import { humanize } from '@/ui/props/schema.js';
import { keyOf } from '@/motions/clips.js';
import { clipOf } from '@/motion/action-picker.js';
import MovePreview from '@/motion/MovePreview.vue';
import { rankMoves, where } from './search.js';

const props = defineProps({ query: { type: String, required: true }, actions: { type: Array, required: true }, pins: { type: Array, default: () => [] } });
const emit = defineEmits(['pick']);
const SHOWN = 24, WAIT = 250;
const ranked = shallowRef([]), status = ref('');
const clipKey = (m) => { const c = clipOf(m); return c ? keyOf(c) : null; };
let timer = 0, asked = 0;
watch(() => [props.query, props.actions], () => {
  clearTimeout(timer); const ask = ++asked;
  timer = setTimeout(async () => {
    status.value = 'Searching';
    const moves = props.actions.flatMap((a) => a.moves.map((m) => ({ ...m, action: a.id })));
    try {
      const out = await rankMoves(props.query, moves, clipKey);
      if (ask === asked) { ranked.value = out.slice(0, SHOWN); status.value = `${moves.length} moves ranked by meaning (query on ${where.encoder}${where.type ? `, ${where.type} labels raised` : ''}); a dev server tool`; }
    } catch (e) { if (ask === asked) status.value = e.message; }
  }, WAIT);
}, { immediate: true });
</script>

<template>
  <p class="text-menu-muted">{{ status }}</p>
  <div class="grid max-h-[min(55vh,22rem)] grid-cols-4 gap-1 overflow-y-auto" data-move-search>
    <button v-for="{ move, score } in ranked" :key="move.atom" type="button" :aria-pressed="pins.includes(move.id)" :title="`${humanize(move.action)}: ${move.id}`"
      class="relative flex flex-col rounded-field text-left" :class="pins.includes(move.id) ? 'bg-select-soft p-0.5 ring-2 ring-select' : 'hover:ring-1 hover:ring-border'" @click="emit('pick', move)">
      <MovePreview :move="move" class="pointer-events-none aspect-square" />
      <span class="flex justify-between gap-1 px-0.5 text-[10px] text-menu-muted"><span class="truncate">{{ humanize(move.action) }}</span><span class="tabular-nums">{{ score.toFixed(2) }}</span></span>
      <Pin v-if="pins.includes(move.id)" class="absolute top-1 right-1 size-4 rounded-full bg-select p-0.5 text-menu" />
    </button>
  </div>
</template>
