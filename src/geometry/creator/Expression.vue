<script setup>
// A body's face moved by hand: a face to begin from, what a face does on sliders for both sides or one, and where it looks. Nothing of the body changes.
import { Play, Square, X } from '@lucide/vue';
import { computed, onUnmounted, ref } from 'vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { acted, ACTS, FACES, much } from './acting.js';
import { creator } from './creator.js';

const emit = defineEmits(['failed']), side = ref(null), track = ref(null), playing = ref(false), SIDES = { null: 'Both Sides', right: 'Right', left: 'Left' }, WIDE = 0.55, TALL = 0.4;
const now = computed(() => creator.face?.actions ?? {}), look = computed(() => { const [up, over] = creator.face?.look?.Left ?? [0, 0]; return { x: over / WIDE, y: up / TALL }; });
const face = (set, over = 0) => run('body.face', { actions: now.value, look: creator.face?.look ?? null, over, ...set }).then(() => emit('failed', ''), (e) => emit('failed', e.message));
const two = (key) => !!ACTS_BY[key].other, ACTS_BY = Object.assign({}, ...Object.values(ACTS)), share = (key, v) => (two(key) ? 50 + 50 * v : 100 * v), at = (key, e) => { const r = e.currentTarget.getBoundingClientRect(), u = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), v = two(key) ? 2 * u - 1 : u; return Math.abs(v) < 0.03 ? 0 : v; };
const turn = (key, v) => face({ actions: acted(now.value, key, side.value, v) });
const down = (key, e) => { if (e.button) return; stop(); e.currentTarget.setPointerCapture(e.pointerId); track.value = key; turn(key, at(key, e)); }, move = (key, e) => { if (track.value === key) turn(key, at(key, e)); }, nudge = (key, by) => turn(key, Math.max(two(key) ? -1 : 0, Math.min(1, much(now.value, key, side.value) + by)));
const gaze = (e) => { const r = e.currentTarget.getBoundingClientRect(), x = Math.max(-1, Math.min(1, (2 * (e.clientX - r.left)) / r.width - 1)), y = Math.max(-1, Math.min(1, (2 * (e.clientY - r.top)) / r.height - 1)), to = [TALL * y, WIDE * x, 0]; face({ look: { Left: to, Right: to } }); };
// (one face after another, a while on each)
let turned = 0; const stop = () => { playing.value = false; turned++; }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function play() { if (playing.value) { stop(); return face({ actions: {}, look: null }, 0.4); } playing.value = true; const mine = ++turned; for (let k = 0; mine === turned; k++) { const names = Object.keys(FACES); await face({ actions: FACES[names[k % names.length]], look: null }, 0.45); await wait(1500); } }
onUnmounted(stop);
</script>

<template>
  <div class="flex flex-col gap-4" data-creator-expression>
    <div class="grid grid-cols-4 gap-1.5">
      <button v-for="(actions, name) in FACES" :key="name" v-tip="{ command: 'body.face', label: name, description: 'A face to begin from' }" type="button" :data-face="name" class="rounded-md bg-widget py-1.5 text-xs hover:bg-widget-hover" @click="stop(); face({ actions, look: null }, 0.4)">{{ name }}</button>
    </div>
    <div class="flex items-center justify-between gap-2">
      <div class="flex gap-1"><button v-for="(label, key) in SIDES" :key="key" type="button" :aria-pressed="String(side) === key" :class="['rounded-full px-2.5 py-1 text-xs', String(side) === key ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @click="side = key === 'null' ? null : key">{{ label }}</button></div>
      <button v-tip="{ label: playing ? 'Stop' : 'Play Them', description: 'One face after another' }" type="button" class="flex items-center gap-1.5 rounded-full bg-widget px-3 py-1 text-xs hover:bg-widget-hover" data-face-play @click="play"><component :is="playing ? Square : Play" class="size-3" />{{ playing ? 'Stop' : 'Play them' }}</button>
    </div>
    <div class="flex flex-col gap-1"><span class="font-medium">Looks</span>
      <div v-tip="{ command: 'body.face', label: 'Looks', description: 'Where the eyes turn to. Twice clicked, ahead' }" class="relative h-20 cursor-crosshair touch-none rounded-lg bg-field" data-face-look @pointerdown="(e) => { stop(); e.currentTarget.setPointerCapture(e.pointerId); gaze(e); }" @pointermove="(e) => e.buttons && gaze(e)" @dblclick="face({ look: null }, 0.2)">
        <div class="absolute inset-y-2 left-1/2 w-px bg-label/40" /><div class="absolute inset-x-2 top-1/2 h-px bg-label/40" /><div class="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-outline bg-foreground shadow" :style="{ left: `${50 + 50 * look.x}%`, top: `${50 + 50 * look.y}%` }" />
      </div></div>
    <div v-for="(acts, part) in ACTS" :key="part" class="flex flex-col gap-2 border-t border-border/60 pt-3"><span class="font-medium">{{ part }}</span>
      <div v-for="(act, key) in acts" :key="key" class="grid grid-cols-[96px_1fr_18px] items-center gap-2 text-xs" :data-act="key"><span class="truncate text-label">{{ act.label }}</span>
        <div role="slider" tabindex="0" :aria-label="act.label" :aria-valuenow="much(now, key, side)" :aria-valuemin="two(key) ? -1 : 0" aria-valuemax="1" class="relative h-5 cursor-ew-resize touch-none rounded-full outline-none focus-visible:ring-1 focus-visible:ring-ring"
          @pointerdown="(e) => down(key, e)" @pointermove="(e) => move(key, e)" @pointerup="track = null" @pointercancel="track = null" @dblclick="turn(key, 0)" @keydown.left.stop.prevent="nudge(key, -0.1)" @keydown.right.stop.prevent="nudge(key, 0.1)">
          <div class="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-field" />
          <div class="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-selection" :style="{ left: `${Math.min(share(key, 0), share(key, much(now, key, side)))}%`, width: `${Math.abs(share(key, much(now, key, side)) - share(key, 0))}%` }" />
          <div class="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-outline bg-foreground shadow" :style="{ left: `${share(key, much(now, key, side))}%` }" />
        </div>
        <button v-if="much(now, key, side)" type="button" class="text-label hover:text-foreground" :aria-label="`${act.label} back to rest`" @click="turn(key, 0)"><X class="size-3" /></button><span v-else />
      </div></div>
  </div>
</template>
