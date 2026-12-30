<script setup>
// A Skillset as a whole (skillsets.js summaryOf): the Slots it fills with their layers, the actions it adds with their
// controls on each device, its rules, the data it uses and the project's Characters, each playing it or not.
import { computed } from 'vue';
import { Check, Network, X } from '@lucide/vue';
import { state, run } from '@/aya.js';
import { showEditor } from '@/ui/screen/screen.js';
import { glyphOf } from '@/input/controls-of.js';
import { controlName } from '@/input/controls.js';
import ControlEntry from '@/input/ControlEntry.vue';
import { summaryOf } from './skillsets.js';
import { layerIcon } from './layer-ui.js';
import { kindLabel } from './stack.js';

const props = defineProps({ id: { type: String, required: true } });
const s = computed(() => summaryOf(props.id, state.value));
const PARTS = [['pose', 'Pose layers'], ['coefficients', 'Coefficient layers'], ['value', 'Value nodes']];
const DEVICES = ['keyboard', 'gamepad', 'touch'];
const USES = { clips: 'Clips', scripts: 'Scripts', items: 'Items', groups: 'Groups', styles: 'Styles' };
const entry = (controls) => ({ axis: false, glyphs: controls.map(glyphOf), names: controls.map((c) => controlName(c)) });
const inGraph = (slot) => { showEditor('nodes'); run('node.group_edit', { group: `slot:${slot}` }).catch(() => {}); };
</script>

<template>
  <div v-if="s" class="flex flex-col gap-2 text-xs">
    <section v-for="f in s.slots" :key="f.slot" class="flex flex-col gap-1">
      <div class="flex items-center gap-1.5 text-label">
        <span>Fills <b class="text-text-hi">{{ f.slot }}</b> with {{ f.layers.length }} layers</span>
        <span class="h-px flex-1 bg-border" />
        <button v-tip="{ label: 'Show in Node Editor', description: `Enter the ${f.slot} Slot in the Node Editor, where this Skillset plays` }" class="flex items-center gap-1 rounded-field bg-field px-1.5 text-field-foreground hover:bg-field-hover" @click="inGraph(f.slot)"><Network class="size-3" />Graph</button>
      </div>
      <template v-for="[part, label] in PARTS" :key="part">
        <div v-if="f.layers.some((l) => l.part === part)" class="flex flex-wrap items-center gap-1">
          <span class="w-full text-label opacity-70">{{ label }}</span>
          <span v-for="l in f.layers.filter((m) => m.part === part)" :key="l.name" v-tip="{ label: l.name, description: kindLabel(l.kind) }" class="flex items-center gap-1 rounded-field bg-field px-1.5 py-0.5"><component :is="layerIcon(l.kind)" class="size-3 opacity-70" />{{ l.name }}</span>
        </div>
      </template>
    </section>

    <section v-if="s.actions.length" class="flex flex-col gap-1">
      <div class="flex items-center gap-1.5 text-label">Actions<span class="h-px flex-1 bg-border" /></div>
      <div v-for="a in s.actions" :key="a.action" class="flex items-center gap-2">
        <span class="w-16 font-medium">{{ kindLabel(a.action) }}</span>
        <span v-for="d in DEVICES.filter((k) => a.devices[k])" :key="d"><ControlEntry :entry="entry(a.devices[d])" :device="d" small /></span>
      </div>
    </section>

    <section v-if="s.rules.length" class="flex flex-wrap items-center gap-1">
      <div class="flex w-full items-center gap-1.5 text-label">Rules<span class="h-px flex-1 bg-border" /></div>
      <span v-for="r in s.rules" :key="r" class="rounded-field bg-field px-1.5 py-0.5">{{ kindLabel(r) }}</span>
    </section>

    <section v-if="Object.keys(s.uses).length" class="flex flex-col gap-1">
      <div class="flex items-center gap-1.5 text-label">Uses<span class="h-px flex-1 bg-border" /></div>
      <div v-for="(ids, c) in s.uses" :key="c" class="flex flex-wrap items-center gap-1">
        <span class="w-16 text-label">{{ USES[c] ?? kindLabel(c) }}</span>
        <span v-for="u in ids" :key="u" class="rounded-field bg-field px-1.5 py-0.5">{{ u }}</span>
      </div>
    </section>

    <section class="flex flex-col gap-1">
      <div class="flex items-center gap-1.5 text-label">Characters<span class="h-px flex-1 bg-border" /></div>
      <div v-for="c in s.characters" :key="c.id" class="flex items-center gap-1.5">
        <component :is="c.plays && !c.lacks.length ? Check : X" class="size-3.5" :class="c.plays && !c.lacks.length ? 'text-node-live' : 'opacity-50'" />
        <span class="font-medium">{{ c.name }}</span>
        <span class="text-label">{{ c.lacks.length ? `lacks the ${c.lacks.join(', ')} Slot` : c.plays ? 'plays it' : 'can play it: add it to its Skillsets' }}</span>
      </div>
    </section>
  </div>
</template>
