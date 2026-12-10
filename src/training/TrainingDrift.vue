<script setup>
// The status bar's quiet notice that the active Character's model is out of date with what was done in this project: its
// pipeline's build stages changed since the model was built. An icon, its tooltip saying what changed; its menu rebuilds,
// hides it until the next load (Later) or until the stages change again (Skip this version). What changed in the
// training stages themselves shows in the Training editor's header.
import { computed, ref, useTemplateRef } from 'vue';
import { Hammer } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { activeId } from '@/ui/props/active.js';
import { openMenu } from '@/ui/menu.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { readoutFor } from '@/timeline/live.js';
import { staleStages } from '@/nodes/readout.js';
import { pref, setPref } from '../store/device.js';

const later = ref(null), button = useTemplateRef('button');
const character = computed(() => state.value.characters?.[activeId('characters')]);
const pipeline = computed(() => state.value.pipelines?.[character.value?.pipeline]);
const built = computed(() => readoutFor(activeId('characters'))?.built);
const signature = computed(() => JSON.stringify(pipeline.value?.stages ?? null));
const skipKey = computed(() => `aya.training.skip.${character.value?.pipeline}`);
const changed = computed(() => staleStages(pipeline.value, built.value).join(', '));
const shown = computed(() => !!changed.value && later.value !== signature.value && pref(skipKey.value) !== signature.value);

const menu = () => openMenu([
  { label: 'Rebuild', describe: 'Build the model again from its pipeline as it is now', run: () => run('model.build', { pipeline: character.value.pipeline }) },
  { label: 'Later', describe: 'Hide this until the project is opened again', run: () => { later.value = signature.value; } },
  { label: 'Skip this version', describe: 'Hide this until the build stages change again', run: () => setPref(skipKey.value, signature.value) },
], button.value, { title: 'Model out of date' });
</script>

<template>
  <button v-if="shown" ref="button" v-tip="{ label: 'Model out of date', description: `The ${pipeline.name ?? character.pipeline} pipeline's build stages (${changed}) changed since its model was built: the Character plays the old model until it is rebuilt` }"
    type="button" data-training-drift class="grid size-5 shrink-0 place-items-center rounded-sm text-weak hover:bg-black/25 hover:text-foreground" @click="menu"><Hammer class="size-3.5" /></button>
</template>
