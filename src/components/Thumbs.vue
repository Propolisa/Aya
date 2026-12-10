<script setup>
// A tap rates 1 or -1 and a second tap clears it. A long press picks how much.
import { ref } from 'vue';

const props = defineProps({ rating: { type: Number, default: 0 } });
const emit = defineEmits(['rate']);
const RATINGS = { up: [[1, 'ok'], [2, 'good'], [3, 'great']], down: [[-1, 'minor issue'], [-2, 'bad'], [-3, 'unusable']] }, HOLD = 450;
const picking = ref(null);
let timer = null, held = false;
const press = (side) => { held = false; timer = setTimeout(() => { held = true; picking.value = side; }, HOLD); };
const release = () => clearTimeout(timer);
const tap = (side) => { if (held) return; const sign = side === 'up' ? 1 : -1; emit('rate', Math.sign(props.rating) === sign ? 0 : sign); };
const pick = (r) => { picking.value = null; emit('rate', r); };
</script>

<template>
  <div class="relative flex gap-1" @click.stop @dblclick.stop @mousedown.stop>
    <button v-for="side in ['up', 'down']" :key="side" type="button"
      :title="side === 'up' ? 'Thumbs up: seen and agreed (hold to pick how good)' : 'Thumbs down: leave it out of training (hold to pick how bad)'"
      :class="['relative grid size-[30px] place-items-center rounded-full border bg-card p-0 text-muted-foreground',
        side === 'up' && rating > 0 && 'border-good bg-good text-white', side === 'down' && rating < 0 && 'border-fail bg-fail text-white']"
      @pointerdown.stop="press(side)" @pointerup="release" @pointerleave="release" @contextmenu.prevent @click="tap(side)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" :class="['size-4', side === 'up' && 'rotate-180']"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.7a2 2 0 0 0-2 1.7l-1.4 9a2 2 0 0 0 2 2.3z" /><path d="M17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3" /></svg>
      <span v-if="side === 'up' ? rating > 1 : rating < -1" class="absolute -right-1 -bottom-1 rounded-lg bg-card px-[3px] text-[10px] font-bold text-foreground">{{ Math.abs(rating) }}</span>
    </button>
    <div v-if="picking" class="absolute top-[34px] right-0 z-10 flex flex-col gap-0.5 rounded-lg border bg-card p-1 shadow-lg" @pointerdown.stop>
      <button v-for="[r, label] in RATINGS[picking]" :key="r" type="button" :class="['rounded-md px-2.5 py-1 text-left text-xs whitespace-nowrap hover:bg-border', rating === r && 'bg-border']" @click="pick(r)">{{ label }}</button>
    </div>
  </div>
</template>
