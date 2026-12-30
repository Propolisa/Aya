<script setup>
// The Body creator: start from a preset or fit the model, click a part of the body or pick it here, and turn it with sliders whose
// ends are pictures of the character itself. Everything it keeps is a command, so undo, scripts and the Assistant have it too.
import { computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue';
import { ChevronDown, Dices, Eye, RotateCcw, ScanFace, Sparkles, Square } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { AYA_CONTROLS } from '../collider-fit.js';
import { AYA_PRESETS, FEET, LIMITS } from '../aya/index.js';
import Complexion from './Complexion.vue';
import EyesOpen from './EyesOpen.vue';
import Expression from './Expression.vue';
import Hair from './Hair.vue';
import Muscles from './Muscles.vue';
import Sliders from './Sliders.vue';
import Teeth from './Teeth.vue';
import { PARTS } from './told-apart.js';
import { pictured } from '../whose-face.js';
import Undershirt from './Undershirt.vue';
import Picture from './Picture.vue';
import WhoseFace from './WhoseFace.vue';
import Turn from './Turn.vue';
import { ayaOf, bodyId, creator, letGo, lookOf, show, showTurned } from './creator.js';
import { DEV_SERVER } from '@/core/dev-server.js';
import { LOAD, STANDS, variation } from './creator.commands.js';
import { ENDS, KINDS, NEAR, REGIONS } from './regions.js';

// (only on a server of one's own, and left out of a build: photo-person.js)
const FromPhoto = import.meta.env.DEV && DEV_SERVER ? defineAsyncComponent(() => import('./FromPhoto.vue')) : null;
const soling = ref(null);
const failed = ref(''), entry = computed(() => ayaOf()), settings = computed(() => entry.value?.settings ?? null), controls = computed(() => settings.value?.aya.controls ?? {}), region = computed(() => REGIONS[creator.region]);
const attempt = (name, input) => run(name, input).then(() => (failed.value = '')).catch((e) => { failed.value = e.message; });
const body = computed(() => bodyId()), name = computed(() => state.value.bodies?.[body.value]?.name ?? body.value ?? 'No Body');
const folded = ref(null), starting = computed(() => (folded.value === null ? !Object.values(controls.value).some(Boolean) : !folded.value)), flesh = computed(() => shown.value.find((k) => / by Area$/.test(AYA_CONTROLS[k].group)));
const follows = computed(() => !!state.value.bodies?.[body.value]?.geometry?.some((e) => e.kind === 'build'));
const view = (size, r = region.value) => settings.value && lookOf(settings.value, r, size), range = computed(() => (creator.stylised ? LIMITS : [-1.3, 1.3]));
const shown = computed(() => [...region.value.controls, ...(creator.detailed ? region.value.more ?? [] : [])]);
const turn = (key, value) => { letGo(); attempt('collider.tune', { body: body.value, controls: { [key]: value } }); };
// (a slider under the hand, no oftener than the view draws)
const bothHands = (kg) => (kg > 0 ? { Left: kg, Right: kg } : null), load = computed(() => ({ held: Math.max(0, ...Object.values(creator.holds ?? {})) }));
let due = null; const showing = (key, value) => { if (!due) requestAnimationFrame(() => { const [k, v] = due; due = null; showTurned({ [k]: v }); }); due = [key, value]; };
// what a preset makes of a body, in a few words
const said = (preset) => Object.entries(preset).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 5).map(([k, v]) => (['femaleA', 'maleB'].includes(k) ? `the face ${AYA_CONTROLS[k].label}` : `${AYA_CONTROLS[k].label.toLowerCase()} ${ENDS[k]?.[v > 0 ? 1 : 0].toLowerCase() ?? ''}`.trim())).join(', ');
const presets = computed(() => Object.entries(AYA_PRESETS).map(([key, set]) => ({ key, set, says: said(set) })));
const tries = ref([]), again = () => { tries.value = Array.from({ length: 6 }, () => variation(creator.region, controls.value)); };
watch(() => [creator.region, body.value], () => { tries.value = []; });
const taken = (set) => { letGo(); attempt('collider.tune', { body: body.value, controls: Object.fromEntries(REGIONS[creator.region].controls.map((k) => [k, set[k] ?? 0])) }); again(); };
const touched = (r) => [...REGIONS[r].controls, ...(REGIONS[r].more ?? [])].some((k) => controls.value[k]);
const original = (on) => (on ? settings.value && showTurned(Object.fromEntries(Object.keys(controls.value).map((k) => [k, 0]))) : letGo());
const line = computed(() => { const t = creator.fit?.trail ?? []; if (t.length < 2) return ''; const most = Math.max(...t); return t.map((v, i) => `${i ? 'L' : 'M'}${((100 * i) / 39).toFixed(1)},${(26 - (24 * v) / most).toFixed(1)}`).join(' '); });
onBeforeUnmount(letGo);
</script>

<template>
  <div class="flex h-full flex-col overflow-hidden bg-region text-ui" data-body-creator>
    <header class="flex items-center gap-3 border-b border-border/60 p-3">
      <Picture v-if="settings" :settings="settings" :view="lookOf(settings, {}, 56)" class="size-14 shrink-0" />
      <div class="min-w-0 flex-1"><div class="truncate text-base font-semibold">{{ name }}</div><div class="truncate text-xs text-label">{{ settings ? 'Click a part of the body, or choose it below' : 'Fit Aya to this character to begin' }}</div></div>
      <template v-if="settings">
        <button v-tip="{ label: 'Before', description: 'Hold to see it as it was fitted' }" type="button" class="grid size-8 place-items-center rounded-full bg-widget hover:bg-widget-hover" data-creator-before @pointerdown="original(true)" @pointerup="original(false)" @pointerleave="original(false)"><Eye class="size-4" /></button>
        <button v-tip="{ command: 'body.region_reset', label: 'Start Over', description: 'Put the whole body back as it was fitted' }" type="button" class="grid size-8 place-items-center rounded-full bg-widget hover:bg-widget-hover" @click="attempt('body.region_reset', { body })"><RotateCcw class="size-4" /></button>
      </template>
    </header>

    <section v-if="creator.fit" class="flex flex-col gap-2 border-b border-border/60 p-3" data-creator-fit>
      <div class="flex items-center justify-between"><span class="font-medium">{{ creator.fit.stage }}</span><button type="button" class="flex items-center gap-1 rounded-full bg-widget px-3 py-1 hover:bg-widget-hover" @click="attempt('body.fit_stop')"><Square class="size-3" />Stop</button></div>
      <div class="h-1.5 overflow-hidden rounded-full bg-field"><div class="h-full rounded-full bg-selection transition-[width]" :style="{ width: `${(100 * creator.fit.step) / creator.fit.of}%` }" /></div>
      <template v-if="creator.fit.off != null">
        <svg viewBox="0 0 100 28" preserveAspectRatio="none" class="h-10 w-full rounded-md bg-field"><path :d="line" fill="none" stroke="var(--selection)" stroke-width="1.5" vector-effect="non-scaling-stroke" /></svg>
        <div class="flex justify-between text-xs text-label"><span>Half the face within <b class="text-foreground">{{ creator.fit.off.toFixed(2) }} mm</b></span><span>90% within <b class="text-foreground">{{ creator.fit.most.toFixed(2) }} mm</b></span></div>
      </template>
    </section>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <section class="flex flex-col gap-2 p-3">
        <WhoseFace v-if="body && pictured(settings?.aya)" :body="body" :aya="settings.aya" @failed="(m) => (failed = m)" />
        <!-- (folded away once a body has been worked on: what one comes back for is below) -->
        <button type="button" class="flex items-center gap-1 text-left font-medium" :aria-expanded="starting" data-creator-start @click="folded = starting"><ChevronDown :class="['size-3.5 text-label transition-transform', !starting && '-rotate-90']" />Start from</button>
        <div v-if="starting" class="grid grid-cols-3 gap-2">
          <button v-tip="{ command: 'body.fit', label: 'This Model', description: 'Fit Aya to the character in the view and watch it happen' }" type="button" :disabled="!!creator.fit" class="flex flex-col items-center gap-1 rounded-lg bg-widget p-2 hover:bg-widget-hover disabled:opacity-50" data-creator-fit-now @click="attempt('body.fit', { body })">
            <span class="grid h-[84px] w-full place-items-center rounded-md bg-field"><ScanFace class="size-8 text-label" /></span><span class="text-xs">This Model</span></button>
          <component :is="FromPhoto" v-if="FromPhoto" :body="body" :disabled="!settings || !!creator.fit" :attempt="attempt" />
          <button v-for="p in presets" :key="p.key" v-tip="{ command: 'body.preset', label: p.key, description: `Gives ${p.says}` }" type="button" :disabled="!settings || !!creator.fit" class="flex flex-col items-center gap-1 rounded-lg bg-widget p-2 hover:bg-widget-hover disabled:opacity-40" :data-creator-preset="p.key"
            @pointerenter="settings && showTurned({ ...Object.fromEntries(Object.keys(controls).map((k) => [k, 0])), ...p.set })" @pointerleave="letGo()" @click="letGo(); attempt('body.preset', { body, preset: p.key })">
            <Picture v-if="settings" :settings="settings" :controls="p.set" whole :view="lookOf(settings, { look: 'body', turn: 0.35 }, 84)" class="h-[84px] w-full" /><span v-else class="h-[84px] w-full rounded-md bg-field" />
            <span class="text-xs">{{ p.key }}</span><span class="line-clamp-2 text-center text-[10px] leading-tight text-label">{{ p.says }}</span></button>
        </div>
        <div v-if="settings" class="flex items-center gap-2 pt-1" data-creator-likeness>
          <span class="flex-1 text-xs text-label">Match the face to</span>
          <button v-for="(says, to) in { model: 'Its Own Mesh', gnm: 'GNM' }" :key="to" v-tip="{ command: 'body.likeness', label: says, description: to === 'gnm' ? 'The nearest head Google\'s GNM model of human heads can make: always a plausible person' : 'The character\'s own skin, to a tenth of a millimetre' }" type="button" :disabled="creator.matching || !!creator.fit" :aria-pressed="(settings.aya?.likeness ?? 'model') === to"
            :class="['rounded-full px-3 py-1 text-xs disabled:opacity-50', (settings.aya?.likeness ?? 'model') === to ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @click="attempt('body.likeness', { body, to })">{{ creator.matching && to === 'gnm' ? 'Fitting…' : says }}</button>
        </div>
        <details v-if="settings && creator.parts.length" class="text-xs" data-creator-parts>
          <summary class="cursor-pointer text-label hover:text-foreground">Model's parts</summary>
          <label v-for="p in creator.parts" :key="p.name" v-tip="{ command: 'body.part_is' }" class="flex items-center gap-2 pt-1.5"><span class="min-w-0 flex-1 truncate">{{ p.name }}</span><span class="text-label">{{ ['skin', 'hair', 'clothes'].filter((k) => p[k] > 0.02).map((k) => `${Math.round(100 * p[k])}% ${k}`).join(', ') }}</span>
            <select class="rounded-md bg-field px-1.5 py-1" :value="settings.aya.parts?.[p.name] ?? 'auto'" @change="(e) => attempt('body.part_is', { body, mesh: p.name, is: e.target.value })"><option value="auto">Auto</option><option v-for="(q, k) in PARTS" :key="k" :value="k">{{ q.label }}</option></select></label>
        </details>
        <div v-if="settings" class="flex items-center gap-2" data-creator-stands>
          <span class="flex-1 text-xs text-label">Stand it</span>
          <button v-for="(says, as) in STANDS" :key="as" v-tip="{ command: 'body.stand', label: says, description: 'Only to look at: nothing of the body changes' }" type="button" :aria-pressed="creator.stands === as" :class="['rounded-full px-3 py-1 text-xs', creator.stands === as ? 'bg-selection text-selection-foreground' : 'bg-widget hover:bg-widget-hover']" @click="attempt('body.stand', { as, holds: creator.holds })">{{ says }}</button>
        </div>
        <div v-if="settings" class="text-xs" data-creator-load><Sliders :numbers="LOAD" :colours="{}" :now="load" command="body.stand" @show="(s) => (creator.holds = bothHands(s.held))" @keep="(s) => attempt('body.stand', { as: creator.stands, holds: bothHands(s.held) })" /></div>
        <label v-if="settings" v-tip="{ command: 'body.model_follows', label: 'Shape the Model Too', description: 'What you turn from here on also fills out or slims the model in Play, clothes and all. Its file stays as it is' }" class="flex items-center gap-2 text-xs text-label" data-creator-follows><span class="flex-1">Shape the model too</span><input type="checkbox" :checked="follows" class="accent-[var(--selection)]" @change="(e) => attempt('body.model_follows', { body, on: e.target.checked })" /></label>
      </section>

      <template v-if="settings">
        <nav class="sticky top-0 z-10 grid grid-cols-[auto_1fr] items-baseline gap-x-2 gap-y-1.5 border-y border-border/60 bg-region px-3 py-2">
          <template v-for="(parts, kind) in KINDS" :key="kind"><span class="text-xs text-label">{{ kind }}</span><div class="flex flex-wrap gap-1">
          <button v-for="key in parts" :key="key" v-tip="{ command: 'body.region_set', label: REGIONS[key].name, description: REGIONS[key].hint }" type="button" :data-creator-region="key" :aria-pressed="creator.region === key"
            :class="['relative rounded-full px-2.5 py-1 text-xs', creator.region === key ? 'bg-selection text-selection-foreground' : creator.pointed === key ? 'bg-widget-hover' : 'bg-widget hover:bg-widget-hover']" @click="attempt('body.region_set', { region: key })">
            {{ REGIONS[key].name }}<span v-if="touched(key)" class="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-good" /></button></div></template>
        </nav>
        <section class="flex flex-col gap-4 p-3" data-creator-turns>
          <div class="flex items-center justify-between"><div><div class="text-base font-semibold">{{ region.name }}</div><div class="text-xs text-label">{{ region.hint }}</div></div>
            <button v-if="touched(creator.region)" type="button" class="flex items-center gap-1 rounded-full bg-widget px-3 py-1 text-xs hover:bg-widget-hover" @click="attempt('body.region_reset', { body, region: creator.region })"><RotateCcw class="size-3" />Reset</button></div>
          <Complexion v-if="creator.region === 'skin'" :body="body" :complexion="settings.aya.complexion" @failed="(m) => (failed = m)" />
          <Hair v-else-if="creator.region === 'hair'" :body="body" :aya="settings.aya" @failed="(m) => (failed = m)" />
          <Undershirt v-else-if="creator.region === 'shirt'" :body="body" :shirt="settings.aya.shirt" @failed="(m) => (failed = m)" />
          <Muscles v-else-if="creator.region === 'muscles'" :body="body" :muscles="settings.aya.muscles" @failed="(m) => (failed = m)" />
          <Teeth v-else-if="creator.region === 'teeth'" :body="body" :teeth="settings.aya.teeth" @failed="(m) => (failed = m)" />
          <Expression v-else-if="creator.region === 'expression'" @failed="(m) => (failed = m)" />
          <template v-else>
          <template v-for="key in shown" :key="`${creator.region} ${key}`"><div v-if="key === flesh" class="border-t border-border/60 pt-3 font-medium" data-creator-flesh>Muscle and Fat</div>
          <Turn :name="key" :label="AYA_CONTROLS[key].label" :describe="AYA_CONTROLS[key].describe" :ends="ENDS[key]" :value="controls[key] ?? 0" :low="Math.min(range[0], controls[key] ?? 0)" :high="Math.max(range[1], controls[key] ?? 0)" :settings="settings" :view="view(52, { ...region, near: region.look === 'body' ? NEAR[key] : null })"
            @show="(v) => showing(key, v)" @keep="(v) => turn(key, v)" @drop="letGo()" /></template>
          <Sliders v-if="creator.region === 'legs'" :numbers="FEET" :colours="{}" :now="{ sole: soling ?? settings.aya.sole ?? 0 }" command="body.sole" @show="(s) => (soling = s.sole)" @keep="(set) => { soling = null; attempt('body.sole', { body, set }); }" @drop="soling = null" />
          <EyesOpen v-if="creator.region === 'eyes' && settings.aya.likeness === 'gnm' && settings.aya.gnm" :body="body" :lids="settings.aya.gnm.lids" :each="creator.detailed" @failed="(m) => (failed = m)" />
          <div class="flex items-center justify-between text-xs">
            <button v-if="region.more" type="button" class="flex items-center gap-1 text-label hover:text-foreground" @click="creator.detailed = !creator.detailed"><ChevronDown :class="['size-3 transition-transform', creator.detailed && 'rotate-180']" />{{ creator.detailed ? 'Fewer' : 'More' }} controls</button><span v-else />
            <label v-tip="{ label: 'Stylised', description: 'Let sliders go past what people are, to a cartoon' }" class="flex items-center gap-1.5 text-label"><input v-model="creator.stylised" type="checkbox" class="accent-[var(--selection)]" />Stylised</label></div>
          <div class="flex flex-col gap-2">
            <button type="button" class="flex items-center justify-center gap-2 rounded-lg bg-widget py-2 hover:bg-widget-hover" data-creator-vary @click="again"><Dices class="size-4" />{{ tries.length ? 'More variations' : `Try variations of the ${region.name.toLowerCase()}` }}</button>
            <div v-if="tries.length" class="grid grid-cols-3 gap-2">
              <button v-for="(t, i) in tries" :key="i" v-tip="{ label: 'Take This', description: 'Keep this variation, and see more like it' }" type="button" class="rounded-md hover:ring-2 hover:ring-selection" @pointerenter="showTurned(t)" @pointerleave="letGo()" @click="taken(t)"><Picture :settings="settings" :controls="t" :view="view(96)" class="h-24 w-full" /></button></div>
          </div>
          </template>
        </section>
      </template>
      <div v-else class="flex flex-col items-center gap-2 p-6 text-center text-label"><Sparkles class="size-6" />Choose This Model to fit Aya to the character in the view. The presets, parts and sliders open once it is done.</div>
      <p v-if="failed" class="m-0 p-3 text-xs text-destructive">{{ failed }}</p>
    </div>
  </div>
</template>
