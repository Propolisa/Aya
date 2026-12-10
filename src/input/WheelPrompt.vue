<script setup>
// A radial wheel (triggers.js wheel), as games pick items and emotes: shown while the control that opens it is held on
// the device in hand, each slot named by its binding, the one the stick or the button's slide points at lit.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { legend } from './prompts.js';
import { players } from './players.js';
import { playMaps } from './presets.js';
import { padHeld, sticks, touchLog, touchState, used } from './devices.js';
import { settingsOf } from './evaluate.js';
import { slotOf, triggers } from './triggers.js';
import { iconNamed } from './icons.js';
import { state } from '@/aya.js';

// (px: the wheel's outer and inner radius, and where its names sit)
const OUTER = 175, INNER = 70, RADIUS = 125;
const slots = computed(() => playMaps(state.value, [used.kind], players[0]?.contexts)
  .flatMap((m) => m.bindings.filter((b) => b.trigger.kind === 'wheel').map((b) => ({ ...settingsOf(triggers, b.trigger), name: b.name, control: b.controls[0] }))));
const heldNow = (path) => (path.startsWith('gamepad/') ? !!padHeld[path.slice(8)] : touchLog.held(path));
const pointed = (path) => (path.startsWith('gamepad/') ? sticks[path.slice(8)] ?? [0, 0] : touchState.slide);

// (read each frame while any wheel is bound: the controls held and where they point are not reactive)
const open = ref(null), pick = ref(-1);
let frame = requestAnimationFrame(function tick() {
  const wheel = slots.value.find((s) => heldNow(s.control));
  open.value = wheel ? slots.value.filter((s) => s.control === wheel.control) : null;
  if (wheel) { const at = slotOf(pointed(wheel.stick), wheel.slots); if (at >= 0) pick.value = at; } else pick.value = -1;
  frame = requestAnimationFrame(tick);
});
// (each pad wheel in the pad legend, by the button that opens it)
const wheelButtons = computed(() => [...new Set(slots.value.map((s) => s.control).filter((c) => c.startsWith('gamepad/')))]);
const legendOf = (c) => ({ id: `wheel ${c}`, pad: c.slice(8), label: 'Actions' });
watch(wheelButtons, (now, was = []) => {
  for (const c of was) { const k = legend.findIndex((e) => e.id === `wheel ${c}`); if (k >= 0) legend.splice(k, 1); }
  legend.push(...now.map(legendOf));
}, { immediate: true });
onBeforeUnmount(() => { cancelAnimationFrame(frame); for (const c of wheelButtons.value) { const k = legend.findIndex((e) => e.id === `wheel ${c}`); if (k >= 0) legend.splice(k, 1); } });
const placeOf = (s) => { const a = (2 * Math.PI * s.slot) / s.slots; return { left: `${Math.sin(a) * RADIUS}px`, top: `${-Math.cos(a) * RADIUS}px` }; };
// (a slot's slice of the ring, as an SVG path about the centre)
const sliceOf = (s) => {
  const at = (a, r) => `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`, a = (2 * Math.PI * s.slot) / s.slots, h = Math.PI / s.slots;
  return `M ${at(a - h, INNER)} L ${at(a - h, OUTER)} A ${OUTER} ${OUTER} 0 0 1 ${at(a + h, OUTER)} L ${at(a + h, INNER)} A ${INNER} ${INNER} 0 0 0 ${at(a - h, INNER)} Z`;
};
</script>

<template>
  <Transition enter-from-class="opacity-0 scale-95" leave-to-class="opacity-0" enter-active-class="transition duration-150" leave-active-class="transition-opacity duration-100">
    <div v-if="open" class="pointer-events-none absolute top-1/2 left-1/2 z-50 size-0 font-sans" data-wheel>
      <div class="absolute -top-[175px] -left-[175px] size-[350px] rounded-full bg-hud-back/60 shadow-[0_16px_48px_var(--hud-shade)] backdrop-blur-md" />
      <svg class="absolute -top-[175px] -left-[175px] size-[350px] overflow-visible" viewBox="-175 -175 350 350">
        <path v-for="s in open" :key="s.name" :d="sliceOf(s)" :class="['transition-[fill] duration-100', pick === s.slot ? 'fill-hud-accent/35 stroke-hud-accent' : 'fill-transparent stroke-hud-muted/25']" />
      </svg>
      <span v-for="s in open" :key="s.name" :style="placeOf(s)" :data-slot="s.slot"
        :class="['absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 text-sm font-semibold whitespace-nowrap transition-all duration-100',
          pick === s.slot ? 'scale-110 text-hud-text' : 'text-hud-muted']"><component :is="iconNamed(s.icon)" v-if="iconNamed(s.icon)" class="size-6" />{{ s.name }}</span>
    </div>
  </Transition>
</template>
