<script setup>
// The Face editor's sidebar: how the playing Character's Body plays a face, and the parts Aya adds to it
import { computed } from 'vue';
import { state } from '@/aya.js';
import Prop from '@/ui/props/Prop.vue';
import FaceGeometry from '@/geometry/FaceGeometry.vue';
import { playing } from './character.js';
import { viewedBody } from './view-model.js';

const path = computed(() => { const b = viewedBody(state.value.characters?.[playing.character]); return b && `bodies["${b.id}"].face`; });
</script>

<template>
  <div v-if="path" class="flex flex-col gap-1.5 text-ui">
    <Prop :path="`${path}.intensity`" />
    <Prop :path="`${path}.reach`" />
    <p class="m-0 mt-1 text-label">Add what the model lacks</p>
    <FaceGeometry />
  </div>
  <p v-else class="m-0 text-ui text-label">Play a Character to set up its face</p>
</template>
