<script setup>
// The Play area's touch widgets, shown on a touch screen: the stick and the buttons the Touch map binds, each named by its
// action (Use's by what it takes now) and placed against the area's size (touch-layout.js). While a Character
// plays they are the input's alone (devices.js ownership).
import { computed, ref, useTemplateRef, watch } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { state } from '@/aya.js';
import { playing } from '@/playground/character.js';
import { actionNamed, offered } from './actions.js';
import { TOUCH } from './controls.js';
import { ownership, owns, touchLog, touchState } from './devices.js';
import { live } from './play.js';
import { mapsOf, players } from './players.js';
import { touchLayout } from './touch-layout.js';

const IDS = { stick: 'stick', primary: 'tAction', secondary: 'tDown', tertiary: 'tFreerun', use: 'tUse', extra: 'tExtra', corner: 'tView', top: 'tTop' };
const layer = useTemplateRef('layer'), size = ref([0, 0]);
useResizeObserver(layer, ([e]) => { size.value = [e.contentRect.width, e.contentRect.height]; });
watch(() => playing.character, (c) => { ownership.owned = !!c; }, { immediate: true });

const slot = computed(() => Math.max(0, players.findIndex((p) => p.devices.includes('touch'))));
const bindings = computed(() => mapsOf(state.value, players[slot.value] ?? { devices: ['touch'], contexts: ['play'] }).filter((m) => m.device === 'touch').flatMap((m) => m.bindings));
// (a widget bound to several actions shows the one on offer now, else the first that is not shown only on offer)
const actionOf = (widget) => {
  const on = bindings.value.filter((b) => b.controls.includes(`touch/${widget}`)).map((b) => b.action);
  return on.find((a) => offered.has(a) && actionNamed(a, state.value)?.offered) ?? on.find((a) => !actionNamed(a, state.value)?.offered) ?? on[0];
};
// (an offered action's widget is placed only while play offers it)
const placed = computed(() => Object.keys(TOUCH).filter((w) => !actionNamed(actionOf(w), state.value)?.offered || offered.has(actionOf(w))));
const layout = computed(() => touchLayout(...size.value, placed.value).widgets);
// (every widget is there from the start, the ones no binding uses hidden: the stage's page binds to them by id as it loads;
// one bound to Use shows only while the Character is offered something, named by the nearest offer; an offered action's
// while play offers it, named by what it does now)
const widgets = computed(() => Object.keys(TOUCH).map((w) => {
  const action = actionOf(w), r = layout.value[w], named = actionNamed(action, state.value), contextual = action === 'use', offer = playing.offers[0];
  const label = contextual ? offer?.label ?? '' : offered.get(action) ?? named?.short ?? named?.label ?? '';
  return { w, id: IDS[w], shown: !!action && size.value[0] > 0 && (!contextual || !!offer) && placed.value.includes(w), label, on: !!playing.character && !!live[slot.value]?.[action],
    style: { left: `${r.x}px`, top: `${r.y}px`, width: `${r.size}px`, height: `${r.size}px`, fontSize: `${Math.min(13, Math.max(9, r.size * 0.2))}px` } };
}));

// the stick's push, [x, y] up to 1 at its rim, y up
let pointer = null;
const knob = computed(() => { const r = layout.value.stick.size / 2, [u, v] = touchState.stick; return `translate(${u * r}px, ${-v * r}px)`; });
function push(e, el) {
  const r = el.getBoundingClientRect(), radius = r.width / 2, x = e.clientX - r.left - radius, y = e.clientY - r.top - radius, l = Math.hypot(x, y), k = l > radius ? radius / l : 1;
  touchState.stick = [x * k / radius, -y * k / radius];
}
function stick(e, el) {
  if (e.type === 'pointerdown') { pointer = e.pointerId; el.setPointerCapture(e.pointerId); push(e, el); }
  else if (e.pointerId !== pointer || e.type === 'pointerleave') return;
  else if (e.type === 'pointermove') push(e, el);
  else { pointer = null; touchState.stick = [0, 0]; }
}
// (a held button's slide from where it was pressed, [x, y] up to 1 a third of its width away, y up: where a wheel it
// opens points)
let pressed = null;
function slide(e) {
  const x = (e.clientX - pressed.x) / pressed.reach, y = (pressed.y - e.clientY) / pressed.reach, l = Math.max(1, Math.hypot(x, y));
  touchState.slide = [x / l, y / l];
}
function button(e, el, path) {
  if (e.type === 'pointerdown') { pressed = { id: e.pointerId, x: e.clientX, y: e.clientY, reach: el.getBoundingClientRect().width / 3 }; touchState.slide = [0, 0]; touchLog.down(path); }
  else if (e.pointerId === pressed?.id && e.type === 'pointermove') slide(e);
  else if (e.type !== 'pointermove') touchLog.up(path);
}
// Heard on the way down to a widget, before its own listeners: a press the stage reads itself, View's camera
// cycle, goes on to it
function heard(e) {
  const el = e.target.closest?.('[data-widget]'), w = el?.dataset.widget;
  if (!w || !e.isTrusted || !owns(`touch/${w}`)) return;
  e.stopPropagation();
  if (e.type === 'pointerdown') e.preventDefault();
  if (w === 'stick') stick(e, el); else button(e, el, `touch/${w}`);
}
</script>

<template>
  <div ref="layer" class="touch-layer" @pointerdown.capture="heard" @pointermove.capture="heard" @pointerup.capture="heard" @pointercancel.capture="heard" @pointerleave.capture="heard">
    <template v-for="x in widgets" :key="x.w">
      <div v-if="x.w === 'stick'" v-show="x.shown" :id="x.id" data-widget="stick" class="touch" :style="x.style"><div id="knob" :style="{ transform: knob }"></div></div>
      <div v-else v-show="x.shown" :id="x.id" :data-widget="x.w" :class="['touch tbutton', x.w === 'primary' && 'big']" :data-on="x.on || undefined" :style="x.style">{{ x.label }}</div>
    </template>
  </div>
</template>

<style>
.touch-layer { position: absolute; inset: 0; pointer-events: none; z-index: 2; }
.touch-layer .touch { display: none; position: absolute; user-select: none; touch-action: none; pointer-events: auto; border-radius: 50%; place-items: center; border: 2px solid var(--touch-edge); background: var(--touch-fill); }
@media (pointer: coarse) { .touch-layer .touch { display: grid; } }
.touch-layer #knob { width: 42%; height: 42%; border-radius: 50%; background: var(--touch-knob); }
.touch-layer .tbutton { text-align: center; line-height: 1.1; font-weight: 600; color: var(--touch-text); text-shadow: 0 1px 2px var(--touch-shadow); }
.touch-layer .tbutton.big { background: var(--touch-big); border-color: var(--touch-big-edge); }
.touch-layer .tbutton.on, .touch-layer .tbutton[data-on] { background: var(--ring); }
</style>
