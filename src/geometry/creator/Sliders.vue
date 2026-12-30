<script setup>
// Numbers a person sets, each on a slider with what its two ends are, and any colour at all where one stands in for a colour (aya/complexion.js, aya/teeth.js).
import { Pipette, X } from '@lucide/vue';
import { ref } from 'vue';
import { vTip } from '@/ui/panels/tooltip.js';

const props = defineProps({ numbers: Object, colours: Object, now: Object, command: String, paint: { type: Function, default: () => null } }), emit = defineEmits(['show', 'keep', 'drop']), track = ref(null);
const range = (k) => [props.numbers[k].low ?? 0, props.numbers[k].high ?? 1], bent = (k) => props.numbers[k].bend ?? 1, share = (k, v) => 100 * Math.max(0, (v - range(k)[0]) / (range(k)[1] - range(k)[0])) ** (1 / bent(k));
// (as fine as it is said: hundredths, or three figures of a number with a unit)
const rounded = (k, v) => (props.numbers[k].step ? Math.round(v / props.numbers[k].step) * props.numbers[k].step : props.numbers[k].unit ? Number(v.toPrecision(3)) : Math.round(100 * v) / 100), along = (k, u) => { const [lo, hi] = range(k); return rounded(k, lo + Math.max(0, Math.min(1, u)) ** bent(k) * (hi - lo)); };
const said = (k, v) => { const { unit, reads } = props.numbers[k]; return reads ? reads(v) : unit === '%' ? `${Math.round(100 * v)}%` : unit ? `${v} ${unit}` : v.toFixed(2); };
// (a colour of its own in place of a slider's natural run)
const free = Object.fromEntries(Object.entries(props.colours).filter(([, c]) => c.of).map(([key, c]) => [c.of, { key, ...c }])), alone = Object.entries(props.colours).filter(([, c]) => !c.of);
// (what a slider runs through, where that is a colour)
const runs = (k) => (props.paint(k, props.now) ? `linear-gradient(to right, ${Array.from({ length: 9 }, (_, i) => props.paint(k, { ...props.now, [k]: along(k, i / 8) })).join(', ')})` : 'var(--field)');
const at = (k, e) => { const r = e.currentTarget.getBoundingClientRect(); return along(k, (e.clientX - r.left) / r.width); }, look = (k, v) => emit('show', { ...props.now, [k]: v });
const down = (k, e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); track.value = k; look(k, at(k, e)); }, move = (k, e) => { if (track.value === k) look(k, at(k, e)); }, up = (k) => { if (track.value !== k) return; track.value = null; emit('keep', { [k]: props.now[k] }); };
const nudge = (k, by) => emit('keep', { [k]: along(k, share(k, props.now[k]) / 100 + by) });
</script>

<template>
  <label v-for="[key, c] in alone" :key="key" v-tip="{ command: command, label: c.label, description: c.describe }" class="flex cursor-pointer items-center justify-between" :data-colour-of="key"><span class="font-medium">{{ c.label }}</span><span class="flex items-center gap-1.5"><button v-if="now[key]" type="button" class="text-label hover:text-foreground" :aria-label="`${c.label} as it starts`" @click.prevent="emit('keep', { [key]: null })"><X class="size-3.5" /></button><span class="size-6 rounded-full ring-1 ring-label" :style="{ background: now[key] ?? c.starts }" /></span>
    <input type="color" class="sr-only" :value="now[key] ?? c.starts" @input="(e) => emit('show', { ...now, [key]: e.target.value })" @change="(e) => emit('keep', { [key]: e.target.value })"></label>
  <div v-for="(c, k) in numbers" :key="k" class="flex flex-col gap-1" :data-turn-of="k">
    <div class="flex items-baseline justify-between"><span v-tip="{ label: c.label, description: c.describe }" class="font-medium">{{ c.label }}</span><span class="flex items-center gap-1.5"><button v-if="Math.abs(now[k] - c.at) > 0.004 && !now[free[k]?.key]" v-tip="{ label: 'Reset', description: 'Back to how it starts' }" type="button" class="text-xs tabular-nums text-label hover:text-foreground" @click="emit('keep', { [k]: c.at })">{{ said(k, now[k]) }}</button><span v-else-if="c.unit" class="text-xs tabular-nums text-label">{{ said(k, now[k]) }}</span>
      <template v-if="free[k]"><button v-if="now[free[k].key]" v-tip="{ label: 'Natural Again', description: 'Back to a colour the slider gives' }" type="button" class="text-label hover:text-foreground" :data-colour-clear="k" @click="emit('keep', { [free[k].key]: null })"><X class="size-3.5" /></button>
        <label v-tip="{ command: command, label: free[k].label, description: free[k].describe }" class="grid size-5 cursor-pointer place-items-center rounded-full border border-outline" :style="{ background: now[free[k].key] ?? 'var(--widget)' }"><Pipette v-if="!now[free[k].key]" class="size-3 text-label" />
          <input type="color" class="sr-only" :data-colour="k" :value="now[free[k].key] ?? '#7a4cff'" @input="(e) => emit('show', { ...now, [free[k].key]: e.target.value })" @change="(e) => emit('keep', { [free[k].key]: e.target.value })"></label></template></span></div>
    <div role="slider" tabindex="0" :aria-label="c.label" :aria-valuenow="now[k]" :aria-valuemin="range(k)[0]" :aria-valuemax="range(k)[1]" :class="['relative h-5 cursor-ew-resize touch-none rounded-full outline-none focus-visible:ring-1 focus-visible:ring-ring', now[free[k]?.key] && 'opacity-40']"
      @pointerdown="(e) => down(k, e)" @pointermove="(e) => move(k, e)" @pointerup="up(k)" @pointercancel="track = null; emit('drop')" @dblclick="emit('keep', { [k]: c.at })" @keydown.left.stop.prevent="nudge(k, -0.05)" @keydown.right.stop.prevent="nudge(k, 0.05)">
      <div class="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full" :style="{ background: runs(k) }" />
      <div v-if="runs(k) === 'var(--field)'" class="absolute left-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-selection" :style="{ width: `${share(k, now[k])}%` }" />
      <div class="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-outline bg-foreground shadow" :style="{ left: `${share(k, now[k])}%` }" />
    </div>
    <div class="flex justify-between text-xs text-label"><span>{{ c.ends[0] }}</span><span>{{ c.ends[1] }}</span></div>
  </div>
</template>
