<script setup>
// A body's skin set by hand: a complexion to begin from, each thing it is made of on a slider, and the light it is looked at in.
import { Camera, Dices, Pipette } from '@lucide/vue';
import { computed, ref } from 'vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { COLOURS, COMPLEXION, COMPLEXIONS, SIDED, sideOf, toneOf, whole } from '../aya/complexion.js';
import { AREAS, areaOf, joined, OF_AREA } from '../aya/areas.js';
import { creator, entryOf } from './creator.js';
import { ROOMS } from './light-room.js';
import { MOVED, OF_AREAS } from './hair-worn.js';
import Sliders from './Sliders.vue';

const props = defineProps({ body: String, complexion: Object }), emit = defineEmits(['failed']);
const now = computed(() => whole(creator.skin ?? props.complexion)), css = (c) => `rgb(${toneOf(c).map((v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))).join(' ')})`;
// (one side alone shows only what it may have of its own)
const side = ref('both'), SIDES = { both: 'Both Sides', right: 'Right', left: 'Left' }, HAIRY = [...MOVED, ...Object.values(OF_AREAS).flat()], some = (all) => Object.fromEntries(Object.entries(all).filter(([k, { of }]) => !HAIRY.includes(k) && !HAIRY.includes(of) && (side.value === 'both' || SIDED.includes(k)))), seen = computed(() => (side.value === 'both' ? now.value : sideOf(now.value, side.value)));
// (one area of the face over the rest of the skin; pointed at, it flushes, to show where it is)
const area = ref('cheeks'), mine = computed(() => areaOf(now.value, area.value, side.value)), kept = () => whole(props.complexion);
const showArea = (key, set) => { const was = kept(), own = side.value === 'both' ? null : side.value; creator.skin = own ? { ...was, sides: { right: {}, left: {}, ...was.sides, [own]: { ...was.sides?.[own], areas: joined(was.sides?.[own]?.areas, { [key]: set }) } } } : { ...was, areas: joined(was.areas, { [key]: set }), sides: was.sides && Object.fromEntries(['right', 'left'].map((s) => [s, { ...was.sides[s], areas: { ...was.sides[s]?.areas, [key]: {} } }])) }; };
// (the tone of one made from a photo is a guess, till it is said to be right or set)
const guess = computed(() => entryOf()?.settings.aya.gnm?.between ?? null), sure = () => run('body.tone_sure', { body: props.body }).catch((e) => emit('failed', e.message));
const TONES = 9, toneAt = (i) => guess.value[0] + (i / (TONES - 1)) * (guess.value[1] - guess.value[0]), nearestTone = computed(() => { let best = 0; for (let i = 1; i < TONES; i++) if (Math.abs(toneAt(i) - now.value.tone) < Math.abs(toneAt(best) - now.value.tone)) best = i; return best; });
const show = (c) => { creator.skin = side.value === 'both' ? { ...c, sides: null } : { ...now.value, sides: { right: {}, left: {}, ...now.value.sides, [side.value]: Object.fromEntries(SIDED.map((k) => [k, c[k]])) } }; };
const keep = (set) => run('body.complexion', { body: props.body, set, side: side.value }).then(() => emit('failed', ''), (e) => emit('failed', e.message)).finally(() => { creator.skin = null; });
</script>

<template>
  <div class="flex flex-col gap-4" data-creator-complexion>
    <div v-if="guess" class="flex flex-col gap-2 rounded-lg border border-selection p-3" data-tone-guess><span class="font-medium">Is this their skin tone?</span><span class="text-xs text-label">One photo cannot tell deeper skin in bright light from lighter skin in dim light. These are the likely ones.</span>
      <div class="flex gap-1"><button v-for="i in TONES" :key="i" v-tip="{ command: 'body.complexion', label: `Tone ${toneAt(i - 1).toFixed(2)}`, description: 'Try this tone' }" type="button" :aria-pressed="nearestTone === i - 1" :class="['h-8 flex-1 rounded', nearestTone === i - 1 && 'ring-2 ring-selection']" :style="{ background: css({ ...now, tone: toneAt(i - 1) }) }" @pointerenter="creator.skin = { ...now, tone: toneAt(i - 1) }" @pointerleave="creator.skin = null" @click="keep({ tone: Math.round(100 * toneAt(i - 1)) / 100 })" /></div>
      <button v-tip="{ command: 'body.tone_sure' }" type="button" class="rounded-lg bg-widget py-1.5 hover:bg-widget-hover" data-tone-sure @click="sure">Yes, this is right</button></div>
    <div class="grid grid-cols-8 gap-1.5">
      <button v-for="(c, name) in COMPLEXIONS" :key="name" v-tip="{ command: 'body.complexion', label: name, description: 'A complexion to begin from' }" type="button" :data-complexion="name" class="flex flex-col items-center gap-1 text-[10px] text-label hover:text-foreground"
        @pointerenter="creator.skin = whole(c)" @pointerleave="creator.skin = null" @click="side = 'both'; keep(whole(c))"><span class="aspect-square w-full rounded-full border border-outline" :style="{ background: `radial-gradient(circle at 35% 30%, ${css({ ...c, tone: Math.max(0, c.tone - 0.08) })}, ${css(c)} 60%, ${css({ ...c, tone: c.tone + 0.12 })})` }" /><span class="w-full truncate text-center">{{ name }}</span></button>
    </div>
    <button v-tip="{ command: 'body.complexion', label: 'Another Like This', description: 'The same settings on another person: its marks, iris and stray hairs fall elsewhere' }" type="button" class="flex items-center justify-center gap-2 rounded-lg bg-widget py-2 hover:bg-widget-hover" data-complexion-own @click="keep({ own: 1 + Math.floor(9998 * Math.random()) })"><Dices class="size-4" />Another like this</button>
    <button v-tip="{ command: 'body.colour_read' }" type="button" class="flex items-center justify-center gap-2 rounded-lg bg-widget py-2 hover:bg-widget-hover" data-colour-read @click="run('body.colour_read', { body }).then(() => emit('failed', ''), (e) => emit('failed', e.message))"><Pipette class="size-4" />From its model</button>
    <div class="flex items-center gap-1" data-complexion-side><span class="flex-1 text-xs text-label">Eyes and areas for</span><button v-for="(label, key) in SIDES" :key="key" v-tip="{ command: 'body.complexion', label, description: 'Faces are rarely the same on both sides: set one alone' }" type="button" :aria-pressed="side === key" :class="['rounded-full px-2.5 py-1 text-xs', side === key ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @click="side = key">{{ label }}</button></div>
    <Sliders :key="side" :numbers="some(COMPLEXION)" :colours="some(COLOURS)" :now="seen" command="body.complexion" :paint="(k, c) => (['tone', 'warmth', 'flush'].includes(k) ? css(c) : null)" @show="show" @keep="keep" @drop="creator.skin = null" />
    <div class="flex flex-col gap-3 border-t border-border/60 pt-3" data-complexion-areas><span class="font-medium">One area of the face</span>
      <div class="flex flex-wrap gap-1"><button v-for="(a, key) in AREAS" :key="key" v-tip="{ command: 'body.complexion', label: a.label, description: 'Its own tone, warmth and flush over the rest of the skin' }" type="button" :data-area="key" :aria-pressed="area === key" :class="['rounded-full px-2.5 py-1 text-xs', area === key ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']"
        @pointerenter="showArea(key, { flush: 1 })" @pointerleave="creator.skin = null" @click="area = key">{{ a.label }}</button></div>
      <Sliders :key="`${area} ${side}`" :numbers="OF_AREA" :colours="{}" :now="mine" command="body.complexion" @show="(c) => showArea(area, c)" @keep="(set) => keep({ areas: { [area]: set } })" @drop="creator.skin = null" /></div>
    <div class="flex flex-col gap-2 border-t border-border/60 pt-3"><span class="font-medium">Seen in</span>
      <div class="flex flex-wrap gap-1"><button v-for="(_, name) in ROOMS" :key="name" v-tip="{ command: 'body.light', label: name, description: 'The light it is looked at in: nothing of the body' }" type="button" :aria-pressed="creator.light === name" :class="['rounded-full px-3 py-1 text-xs', creator.light === name ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @click="run('body.light', { light: name })">{{ name }}</button></div>
      <label v-tip="{ command: 'body.light', label: 'Live Light', description: 'Light goes on through skin, teeth and gums from where it falls, each frame' }" class="flex items-center gap-1.5 text-xs text-label"><input type="checkbox" class="accent-[var(--selection)]" data-live :checked="creator.live" @change="(e) => run('body.light', { live: e.target.checked })">Live light</label>
      <label v-tip="{ command: 'body.light', label: 'Exact Light', description: 'Every pixel asks the body\'s own shapes for its shadows and openness. For a still: slow to move about in' }" class="flex items-center gap-1.5 text-xs text-label"><input type="checkbox" class="accent-[var(--selection)]" data-exact :checked="creator.exact" @change="(e) => run('body.light', { exact: e.target.checked })">Exact light</label>
      <button v-tip="{ command: 'body.still' }" type="button" :disabled="creator.still != null" class="flex items-center justify-center gap-2 rounded-lg bg-widget py-2 hover:bg-widget-hover disabled:opacity-60" data-still @click="run('body.still', {}).catch((e) => emit('failed', e.message))"><Camera class="size-4" />{{ creator.still == null ? 'Take a still' : `Taking it: ${Math.round(100 * creator.still)}%` }}</button></div>
  </div>
</template>
