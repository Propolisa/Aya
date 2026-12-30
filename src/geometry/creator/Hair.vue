<script setup>
// A body's hair, an area at a time. The head's and the beard's: a cut, a shade and a finish to begin from, each its own row, and all they are made of on
// sliders. Pointed at, each is tried on the body.
import { Dices } from '@lucide/vue';
import { computed, onUnmounted, ref } from 'vue';
import { run } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { COLOURS, COMPLEXION, sideOf, whole } from '../aya/complexion.js';
import { CUTS, DYES, FINISHES, FROM, grownColour, GROUPS, HAIR, inPlaits, isGrown, presetOf, SHADES, wholeHair } from '../aya/hair.js';
import { hexOf } from '../aya/colouring.js';
import { creator } from './creator.js';
import { beardAs, BEARDS } from '../aya/beard.js';
import { areaHair, HAIR_AREAS, ON_BEARD } from '../aya/hair-areas.js';
import { AREA_PRESETS, beardOf, headHairOf, OF_AREAS } from './hair-worn.js';
import Sliders from './Sliders.vue';

const props = defineProps({ body: String, aya: Object }), emit = defineEmits(['failed']);
const AREAS = { head: 'Head', brows: 'Brows', lashes: 'Lashes', beard: 'Beard' }, SIDES = { both: 'Both Sides', right: 'Right', left: 'Left' }, WORN = { shade: ['Shade', SHADES], finish: ['Finish', FINISHES] }, ROWS = { head: { cut: ['Cut and Type', CUTS], ...WORN }, beard: { beard: ['Beard', BEARDS], ...WORN } };
const TIE = [['Tie It', 1, 'Put the tie back round the bun as it was'], ['Loosen It', 0.5, 'Let it slip half off'], ['Take It Out', 0, 'Take the tie out: the bun comes undone and hangs']];
const area = ref('head'), side = ref('both'), open = ref('Colour'), bearded = computed(() => area.value === 'beard'), trial = computed(() => (bearded.value ? 'beard' : 'hair')), kept = computed(() => (bearded.value ? beardOf(props.aya) ?? { ...areaHair({ head: headHairOf(props.aya) }, 'beard'), dense: 0 } : headHairOf(props.aya))), now = computed(() => (creator[trial.value] ? wholeHair(creator[trial.value]) : kept.value));
const told = (command, input) => run(command, { body: props.body, ...input }).then(() => emit('failed', ''), (e) => emit('failed', e.message)), keep = (input) => told('body.hair', { area: area.value, ...input }).finally(() => { creator.hair = creator.beard = null; }), tries = (h) => { creator[trial.value] = h; };
const bare = ref({}), picture = (row, name) => `${import.meta.env.BASE_URL}hair/${row}-${name.toLowerCase().replace(/\W+/g, '-')}.webp`, asPreset = (row, name) => (row === 'beard' ? beardAs(name) : presetOf(row, name)), isNow = (row, name) => Object.entries(row === 'beard' ? BEARDS[name] : presetOf(row, name)).every(([k, v]) => kept.value[k] === v);
// (a dye or bleach of something there is none of would do nothing; and a beard has fewer numbers than a head)
const some = (all, group) => Object.fromEntries(Object.entries(all).filter(([k, c]) => c.group === group && (!bearded.value || all === DYES || HAIR_AREAS.beard.only.includes(k)) && !((c.of ?? c.with) && !(c.of === 'plaits' ? inPlaits(now.value) : now.value[c.of ?? c.with] > 0))).map(([k, { of: _, ...c }]) => [k, bearded.value ? { ...c, ...ON_BEARD[k] } : c]));
const paint = (k, h) => (['melanin', 'red', 'core'].includes(k) ? hexOf(grownColour(h)) : null);
// (brows and lashes are still told by the complexion)
const skin = computed(() => whole(creator.skin ?? props.aya.complexion)), seen = computed(() => (side.value === 'both' ? skin.value : sideOf(skin.value, side.value))), mine = computed(() => OF_AREAS[area.value] ?? []), of = (all, key) => Object.fromEntries(Object.entries(all).filter(([k, c]) => key(k, c)));
const dyes = computed(() => (area.value === 'brows' ? { hairColour: { ...COLOURS.hairColour, label: 'Any Brow Colour', describe: "Brows of any colour; without, of the head's own pigment", of: 'brows' } } : of(COLOURS, (_, c) => mine.value.includes(c.of))));
const tried = (c) => { creator.skin = side.value === 'both' ? c : { ...skin.value, sides: { right: {}, left: {}, ...skin.value.sides, [side.value]: Object.fromEntries(mine.value.concat('lashColour').map((k) => [k, c[k]])) } }; }, keepSkin = (set) => told('body.complexion', { set, side: 'hairColour' in set ? 'both' : side.value }).finally(() => { creator.skin = null; });
onUnmounted(() => { creator.hair = creator.beard = creator.skin = null; });
</script>

<template>
  <div class="flex flex-col gap-4" data-creator-hair>
    <div class="flex gap-1"><button v-for="(label, key) in AREAS" :key="key" type="button" :data-hair-area="key" :aria-pressed="area === key" :class="['flex-1 rounded-full px-2.5 py-1 text-xs', area === key ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @click="area = key">{{ label }}</button></div>
    <template v-if="area === 'head' || bearded">
      <div class="flex items-center gap-1" data-hair-from><span class="flex-1 text-xs text-label">Hair from</span><button v-for="(label, key) in bearded ? { read: FROM.read, grown: FROM.grown } : FROM" :key="key" v-tip="{ command: 'body.hair', label, description: { model: 'The hair its own model has', read: 'Real hair that lies as the hair of its model does: read from its shape, then changed by the numbers below', grown: 'Hair grown by the numbers below', imported: 'Hair made in another program: not yet' }[key] }" type="button" :disabled="key === 'imported'" :aria-pressed="kept.from === key" :class="['rounded-full px-2.5 py-1 text-xs disabled:opacity-40', kept.from === key ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @click="key === 'read' && !kept.read ? told('body.hair_read', { area }) : keep({ from: key })">{{ label }}</button></div>
      <template v-if="isGrown(kept)">
        <section v-for="([label, all], row) in ROWS[area]" :key="row" class="flex flex-col gap-1.5" :data-hair-row="row"><span class="font-medium">{{ label }}</span>
          <div class="grid grid-cols-4 gap-1.5"><button v-for="(_, name) in all" :key="name" v-tip="{ command: 'body.hair', label: name, description: { cut: 'A cut to begin from: its colour and shine stay', beard: 'A beard to begin from: where it grows, its colour and shine stay', shade: 'A shade to begin from: its cut stays', finish: 'How it shines: cut and colour stay' }[row] }" type="button" :data-hair-preset="name" :aria-pressed="isNow(row, name)" :class="['flex flex-col items-center gap-1 rounded-lg bg-widget p-1 text-[10px] hover:bg-widget-hover', isNow(row, name) && 'ring-2 ring-selection']"
            @pointerenter="tries({ ...kept, ...(row === 'cut' && { from: 'grown' }), ...asPreset(row, name) })" @pointerleave="tries(null)" @click="keep({ [row]: name })"><img v-if="!bare[`${row} ${name}`]" :src="picture(row, name)" alt="" @error="bare[`${row} ${name}`] = true" loading="lazy" class="aspect-square w-full rounded-md bg-field object-cover"><span class="line-clamp-2 text-center leading-tight">{{ name }}</span></button></div></section>
        <button v-tip="{ command: 'body.hair', label: 'Another Like This', description: 'The same settings on another person: each lock and stray hair falls elsewhere' }" type="button" class="flex items-center justify-center gap-2 rounded-lg bg-widget py-2 hover:bg-widget-hover" data-hair-own @click="keep({ set: { own: 1 + Math.floor(9998 * Math.random()) } })"><Dices class="size-4" />Another like this</button>
        <details v-for="group in GROUPS.filter((g) => Object.keys(some(HAIR, g)).length)" :key="group" :open="open === group" class="border-t border-border/60 pt-3" :data-hair-group="group" @toggle="(e) => { if (e.target.open) open = group; }"><summary class="cursor-pointer font-medium">{{ group }}</summary>
          <div class="flex flex-col gap-4 pt-3"><Sliders :key="`${area} ${group} ${now.ends > 0} ${now.streaks > 0} ${now.tied > 0} ${inPlaits(now)}`" :numbers="some(HAIR, group)" :colours="Object.fromEntries(Object.entries(some(DYES, group)).map(([k, c]) => [k, { starts: '#7a4cff', ...c }]))" :now="now" command="body.hair" :paint="paint" @show="tries" @keep="(set) => keep({ set })" @drop="tries(null)" />
            <div v-if="group === 'Devices' && now.wound > 0.95" class="flex gap-1.5" data-hair-tie><button v-for="[label, holds, description] in TIE" :key="label" v-tip="{ command: 'body.tie', label, description }" type="button" class="flex-1 rounded-lg bg-widget py-2 hover:bg-widget-hover" @click="run('body.tie', { holds }).then(() => emit('failed', ''), (e) => emit('failed', e.message))">{{ label }}</button></div></div></details>
      </template>
    </template>
    <template v-else>
      <div class="flex items-center gap-1" data-hair-side><span class="flex-1 text-xs text-label">For</span><button v-for="(label, key) in SIDES" :key="key" v-tip="{ command: 'body.complexion', label, description: 'Faces are rarely the same on both sides: set one alone' }" type="button" :aria-pressed="side === key" :class="['rounded-full px-2.5 py-1 text-xs', side === key ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @click="side = key">{{ label }}</button></div>
      <div class="grid grid-cols-4 gap-1.5"><button v-for="(set, name) in AREA_PRESETS[area]" :key="name" v-tip="{ command: 'body.complexion', label: name, description: `${AREAS[area]} to begin from` }" type="button" :data-hair-preset="`${area} ${name}`" class="rounded-md bg-widget py-1.5 text-xs hover:bg-widget-hover" @pointerenter="tried({ ...seen, ...set })" @pointerleave="creator.skin = null" @click="keepSkin(set)">{{ name }}</button></div>
      <Sliders :key="`${area} ${side}`" :numbers="of(COMPLEXION, (k) => mine.includes(k))" :colours="dyes" :now="seen" command="body.complexion" @show="tried" @keep="keepSkin" @drop="creator.skin = null" />
    </template>
  </div>
</template>
