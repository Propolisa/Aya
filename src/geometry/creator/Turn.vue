<script setup>
// One control of a body: a picture of either end on the character itself, and a slider between that shows the change as it moves.
import { computed, ref, watch } from 'vue';
import Picture from './Picture.vue';
import { vTip } from '@/ui/panels/tooltip.js';

const props = defineProps({ name: String, label: String, describe: String, ends: Array, value: { type: Number, default: 0 }, low: Number, high: Number, settings: Object, view: Object });
const emit = defineEmits(['show', 'keep', 'drop']);
const track = ref(null), held = ref(null), now = computed(() => held.value ?? props.value), share = (v) => (100 * (v - props.low)) / (props.high - props.low);
watch(() => props.value, () => { held.value = null; });
const at = (e) => { const r = track.value.getBoundingClientRect(), v = props.low + ((e.clientX - r.left) / r.width) * (props.high - props.low); return Math.max(props.low, Math.min(props.high, Math.abs(v) < 0.06 * (props.high - props.low) / 2 ? 0 : Math.round(100 * v) / 100)); };
function down(e) { if (e.button) return; track.value.setPointerCapture(e.pointerId); held.value = at(e); emit('show', held.value); }
function move(e) { if (held.value == null || !track.value.hasPointerCapture(e.pointerId)) return; held.value = at(e); emit('show', held.value); }
function up() { if (held.value == null) return; if (held.value === props.value) { held.value = null; emit('drop'); } else emit('keep', held.value); }
const nudge = (by) => emit('keep', Math.max(props.low, Math.min(props.high, Math.round(100 * (props.value + by)) / 100)));
const keys = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1 };
</script>

<template>
  <div class="grid grid-cols-[52px_1fr_52px] items-center gap-2" :data-turn="name">
    <button v-tip="{ label: ends[0], description: `${label}: a step toward ${ends[0].toLowerCase()}` }" type="button" class="group rounded-md" @click="nudge(-0.35)">
      <Picture :settings="settings" :controls="{ [name]: Math.max(low, -1.3) }" :view="view" class="size-[52px] opacity-80 group-hover:opacity-100" />
    </button>
    <div class="flex min-w-0 flex-col gap-1">
      <div class="flex items-baseline justify-between text-ui"><span v-tip="{ label, description: describe }" class="truncate font-medium">{{ label }}</span>
        <button v-if="now" v-tip="{ label: 'Reset', description: 'Back to how it was fitted' }" type="button" class="text-xs tabular-nums text-label hover:text-foreground" @click="emit('keep', 0)">{{ now > 0 ? '+' : '' }}{{ now.toFixed(2) }}</button></div>
      <div ref="track" role="slider" tabindex="0" :aria-label="label" :aria-valuenow="now" :aria-valuemin="low" :aria-valuemax="high" class="relative h-5 cursor-ew-resize touch-none rounded-full outline-none focus-visible:ring-1 focus-visible:ring-ring"
        @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="held = null; emit('drop')" @dblclick="emit('keep', 0)" @keydown="(e) => keys[e.key] && (e.preventDefault(), e.stopPropagation(), nudge(keys[e.key]))">
        <div class="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-field" />
        <div class="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-selection" :style="{ left: `${Math.min(share(0), share(now))}%`, width: `${Math.abs(share(now) - share(0))}%` }" />
        <div class="absolute top-1/2 h-2.5 w-px -translate-y-1/2 bg-label/60" :style="{ left: `${share(0)}%` }" />
        <div class="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-outline bg-foreground shadow" :style="{ left: `${share(now)}%` }" />
      </div>
      <div class="flex justify-between text-xs text-label"><span>{{ ends[0] }}</span><span>{{ ends[1] }}</span></div>
    </div>
    <button v-tip="{ label: ends[1], description: `${label}: a step toward ${ends[1].toLowerCase()}` }" type="button" class="group rounded-md" @click="nudge(0.35)">
      <Picture :settings="settings" :controls="{ [name]: Math.min(high, 1.3) }" :view="view" class="size-[52px] opacity-80 group-hover:opacity-100" />
    </button>
  </div>
</template>
