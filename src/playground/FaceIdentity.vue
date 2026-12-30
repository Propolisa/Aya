<script setup>
// GNM's identity for the followed Character's GNM cage, by hand: the components moving the selected point most, and the
// teeth's, each a slider. Until Fit to Face has found an identity, it offers that.
import { computed, ref, watchEffect } from 'vue';
import { run, state } from '@/aya.js';
import { IDENTITY_NAMES, TEETH, gnmShape, strongest } from '@/mocap/gnm/gnm-shape.js';
import { faceCage, meshOf } from './face-cage.js';
import { followed, playing } from './character.js';
import { viewedBody } from './view-model.js';

const RANGE = 3, SHOWN = 6;
const face = computed(() => viewedBody(state.value.characters?.[playing.character])?.face ?? {});
const known = computed(() => face.value.identity?.length === IDENTITY_NAMES.length && face.value.axes?.length === 9);
const gnm = ref(null), at = ref([]);
watchEffect(() => { if (known.value && !gnm.value) gnmShape().then((g) => { gnm.value = g; }); });
watchEffect(() => {
  const p = followed(), i = faceCage.selected.length === 1 ? faceCage.selected[0] : -1, mesh = p && meshOf(p);
  at.value = gnm.value && known.value && i >= 0 && mesh?.vertices ? strongest(gnm.value, [mesh.vertices[i]], face.value.axes, SHOWN) : [];
});
const teeth = TEETH.slice(0, SHOWN).map((k) => ({ k, name: IDENTITY_NAMES[k] }));
const label = (name) => name.replace(/_0*(\d+)$/, (_, n) => ` ${+n + 1}`).replace(/^./, (c) => c.toUpperCase());
const set = (k, value) => run('face.identity', { values: { [k]: value } }).catch(() => {});
</script>

<template>
  <div class="flex flex-col gap-1 text-ui" data-face-identity>
    <p v-if="known && !gnm" class="m-0 text-label">Loading…</p>
    <template v-if="!known">
      <p class="m-0">Fit to Face finds this face's shape. Sliders to adjust it then show here.</p>
      <button type="button" class="ui-button" @click="run('face.fit').catch(() => {})">Fit to Face</button>
    </template>
    <template v-for="group in [{ title: 'At the selected point', rows: at }, { title: 'Teeth', rows: teeth }]" :key="group.title">
      <p v-if="known && gnm && group.rows.length" class="m-0 mt-1 text-label">{{ group.title }}</p>
      <label v-for="r in known && gnm ? group.rows : []" :key="r.k" class="flex items-center gap-2">
        <span class="w-16 shrink-0 truncate">{{ label(r.name) }}</span>
        <input type="range" class="min-w-0 flex-1" :min="-RANGE" :max="RANGE" step="0.05" :value="face.identity[r.k]" :aria-label="label(r.name)" @change="set(r.k, +$event.target.value)">
      </label>
    </template>
    <p v-if="known && gnm && !at.length" class="m-0 text-label">Click a point of the cage to see what shapes it</p>
  </div>
</template>
