<script setup>
// The Scene panel's Body gallery: a pick draws the playing Characters as that Body, a choice of the view kept in this
// browser (view-model.js); Save as Default keeps it with the project. Each model is a built-in Body; the project's own
// Bodies join them.
import { computed } from 'vue';
import { run, state } from '@/aya.js';
import { Button } from '@/components/ui/button';
import { vTip } from '@/ui/panels/tooltip.js';
import { MODELS, thumbOf } from '@/models/index.js';
import { withBuiltIns } from '@/core/doc.js';
import { playing } from './character.js';
import { picked, savedBody, viewedBody } from './view-model.js';

const known = computed(() => Object.values(withBuiltIns('bodies', state.value.bodies)).filter((b) => MODELS[b.model]).map((b) => ({ key: b.id, name: b.name, thumb: thumbOf(b.model, 128) })));
const current = computed(() => viewedBody(state.value.characters?.[playing.character] ?? {})?.id);
const unsaved = computed(() => picked.value && picked.value !== savedBody());
const choose = (body) => run('character.view_body', { body }).catch(() => {});
const save = () => run('character.save_view_body').catch(() => {});
</script>

<template>
  <div v-if="playing.character">
    <div class="gallery">
      <button v-for="m in known" :key="m.key" type="button" :title="m.name" :class="{ on: m.key === current }" @click="choose(m.key)">
        <img :src="m.thumb" alt=""><span>{{ m.name }}</span>
      </button>
    </div>
    <Button v-tip="{ label: 'Save as Default', description: 'Keep this Body as the project\'s default view Body', command: 'character.save_view_body' }" variant="outline" size="xs" class="mt-1 w-full" :disabled="!unsaved" @click="save">Save as Default</Button>
  </div>
</template>
