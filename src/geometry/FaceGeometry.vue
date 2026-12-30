<script setup>
// The parts of a face Aya adds to the playing Character's Body, each on or off, where the face is worked on
import { computed } from 'vue';
import { run, state } from '@/aya.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { playing } from '@/playground/character.js';
import { viewedBody } from '@/playground/view-model.js';
import { geometryKinds } from './registry.js';

const PARTS = { eyes: 'Eyes', mouth: 'Mouth', lashes: 'Lashes' };
const body = computed(() => viewedBody(state.value.characters?.[playing.character]));
const on = (kind) => !!body.value?.geometry.some((e) => e.kind === kind && e.enabled !== false);
const toggle = (kind) => body.value && run('geometry.toggle', { body: body.value.id, kind }).catch(() => {});
</script>

<template>
  <div class="flex items-center gap-1" data-face-geometry>
    <button v-for="(label, kind) in PARTS" :key="kind" v-tip="{ label: geometryKinds.get(kind).label, description: geometryKinds.get(kind).describe }" type="button" class="ui-button flex-1 justify-center"
      :class="on(kind) && 'primary'" :aria-pressed="on(kind)" :disabled="!playing.character" :data-face-part="kind" @click="toggle(kind)">{{ label }}</button>
  </div>
</template>
