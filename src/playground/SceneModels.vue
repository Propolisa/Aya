<script setup>
// The Scene panel's character gallery: a pick draws the playing Characters as that model, a choice of the view kept in
// this browser (view-model.js); Save as Default keeps it with the project.
import { computed, ref } from 'vue';
import { run, state } from '@/aya.js';
import { Button } from '@/components/ui/button';
import { vTip } from '@/ui/panels/tooltip.js';
import { models } from '@/motions/player.js';
import { playing } from './character.js';
import { drawnModel, picked, savedModel } from './view-model.js';

const known = ref([]);
models().then((m) => { known.value = Object.entries(m.MODELS).map(([key, { name }]) => ({ key, name, thumb: m.thumbOf(key, 128) })); });
const current = computed(() => drawnModel(state.value.characters?.[playing.character] ?? {}));
const unsaved = computed(() => picked.value && picked.value !== savedModel());
const choose = (model) => run('character.view_model', { model }).catch(() => {});
const save = () => run('character.save_view_model').catch(() => {});
</script>

<template>
  <template v-if="playing.character">
    <div class="gallery">
      <button v-for="m in known" :key="m.key" type="button" :title="m.name" :class="{ on: m.key === current }" @click="choose(m.key)">
        <img :src="m.thumb" alt=""><span>{{ m.name }}</span>
      </button>
    </div>
    <Button v-tip="{ label: 'Save as Default', description: 'Keep this model as the project\'s default view model', command: 'character.save_view_model' }" variant="outline" size="xs" class="mt-1 w-full" :disabled="!unsaved" @click="save">Save as Default</Button>
  </template>
</template>
