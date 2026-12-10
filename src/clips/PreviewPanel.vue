<script setup>
// Where the Clip shown plays (a 3D Viewport that shows a Clip, or the Character in Play's) and how: over its own motion, the rest pose or a base Clip, the Clip shown
// replacing or adding its change as its own influence's Blend says (edited here), whose facing the hips keep, and what
// its inputs are given.
import { computed } from 'vue';
import { run, state } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { openClipMenu } from './clip-menu.js';
import { clipEditor, shownClip } from './editor.js';
import { clipKeys } from './library.js';
import { REST, CORRECTIONS } from './preview.js';
import { assetAt } from '@/motions/assets.js';
import { playing } from '@/playground/character.js';
import { layerName } from '@/motion/stack.js';
import { shownKey } from './editor.js';
import { BLENDS } from './influence.js';
import { formOf } from '@/motion/interface.js';
import InputForm from '@/ui/props/InputForm.vue';

const blend = computed(() => shownClip.value?.influence?.blend ?? 'auto');
const setBlend = (v) => run('clip.influence_set', { blend: v }).catch((e) => { clipEditor.status = e.message; });
const keys = computed(() => clipKeys(state.value).filter((k) => clipEditor.path !== `clips["${k}"]`));
const BASES = { '': "The Character's motion", [REST]: 'Rest Pose' };
const pickBase = (e) => openClipMenu(e.currentTarget, keys.value, (k) => ({ label: k, checked: clipEditor.base === k, run: () => (clipEditor.base = k) }),
  { head: [...Object.entries(BASES).map(([v, label]) => ({ label, checked: clipEditor.base === v, run: () => (clipEditor.base = v) })), '-'], title: 'Plays Over' });
const CHOICES = {
  character: { label: 'Plays In', tip: 'Where the Clip shown plays: a 3D Viewport that shows a Clip, on a runtime and clock of its own, the play scene untouched; or the Character in the 3D Viewport, on the stage clock (pose mode poses it there)', options: { false: 'Clip Viewport', true: 'Character' } },
  root: { label: 'Root', tip: "Root Motion: how a root the Clip animates moves the Character: as recorded, from where it started each loop and play; as recorded, travelling on from where each loop ended; or in place, relative to its root (over the Character's motion, the motion moves it)", options: { origin: 'Recorded', travel: 'Travel', place: 'In Place' } },
  facing: { label: 'Facing', tip: "Whose facing the hips keep: the Character's, the Clip's own turned off; or the Clip's", options: { character: 'Character', clip: 'Clip' } },
  corrections: { label: 'Corrections', tip: "Whether the Character's corrections act on the Clip: its feet placed on the ground, its limbs kept clear, its balance kept over its feet (a root played as recorded keeps its own balance)", options: { true: 'On', false: 'Off' } },
};
const BLEND_TIP = { label: 'Blend', command: 'clip.influence_set',
  description: "The Clip's own: whether it adds its change from its first frame to what it plays over, or replaces it; Auto adds when it moves only part of the body. Played alone over the Rest Pose, it replaces" };
// (the Clip's inputs as fields from its interface, their values the Preview's own, each its default until set)
const form = computed(() => (shownClip.value?.inputs?.length ? formOf(shownClip.value.inputs) : null));
const inputs = computed({ get: () => form.value?.safeParse(clipEditor.inputs[clipEditor.path] ?? {}).data ?? {}, set: (v) => { clipEditor.inputs[clipEditor.path] = v; } });
// (whether the Clip shown animates its root, and the Character's corrections by name)
const rooted = computed(() => !!assetAt(shownKey())?.parts.body?.includes('root'));
const corrections = computed(() => [...(state.value.characters?.[playing.character]?.layers ?? []).filter((l) => l.enabled !== false && CORRECTIONS.includes(l.kind)).map((l) => l.name || layerName(l.kind, l.settings)), 'Balance'].join(', '));
const disabled = (field) => (field === 'character' ? false : field === 'root' ? clipEditor.base !== REST && !rooted.value : clipEditor.base === REST);
const valueOf = (field, v) => (field === 'character' || field === 'corrections' ? v === 'true' : v);
const ROW = 'flex h-row items-center gap-1', SEGMENT = 'flex-1 rounded-widget px-1 hover:bg-widget-hover';
</script>

<template>
  <div class="flex flex-col gap-1 p-1" data-preview-panel>
    <div :class="ROW">
      <span class="w-16 shrink-0 text-label">Base</span>
      <button v-tip="{ label: 'Base', description: 'What the Clip shown plays over on the Character: its own motion, the rest pose (its motion muted, only this Clip shown), or a Clip looping under' }" type="button"
        class="flex-1 truncate rounded-widget bg-widget px-1.5 text-left hover:bg-widget-hover" data-preview-base @click="pickBase">{{ BASES[clipEditor.base] ?? clipEditor.base }}</button>
    </div>
    <div :class="ROW">
      <span class="w-16 shrink-0 text-label">Blend</span>
      <div v-tip="BLEND_TIP" class="flex flex-1 gap-px rounded-widget bg-widget" data-preview-blend>
        <button v-for="(label, v) in BLENDS" :key="v" type="button" :disabled="!shownClip || clipEditor.base === REST"
          :class="[SEGMENT, blend === v && 'bg-select text-text-hi', 'disabled:opacity-40']" @click="setBlend(v)">{{ label }}</button>
      </div>
    </div>
    <div v-for="(c, field) in CHOICES" :key="field" :class="ROW">
      <span class="w-16 shrink-0 text-label">{{ c.label }}</span>
      <div v-tip="{ label: c.label, description: c.tip }" class="flex flex-1 gap-px rounded-widget bg-widget">
        <button v-for="(label, v) in c.options" :key="v" type="button" :disabled="disabled(field)"
          :class="[SEGMENT, String(clipEditor[field]) === v && 'bg-select text-text-hi', 'disabled:opacity-40']" @click="clipEditor[field] = valueOf(field, v)">{{ label }}</button>
      </div>
    </div>
    <p v-if="clipEditor.corrections && clipEditor.base !== REST" class="pl-17 text-label" data-preview-corrections>{{ corrections }}</p>
    <InputForm v-if="form" v-model="inputs" :schema="form" class="mt-1" data-preview-inputs />
  </div>
</template>
