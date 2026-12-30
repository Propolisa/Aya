<script setup>
// The Lab's readouts: each measure now, its target beside it, in the pass or fail colour once it holds a verdict. Over
// the 3D Viewport as a HUD, or in Properties > Lab.
import { lab } from './lab-view.js';

defineProps({ hud: Boolean });
const tone = (pass) => (pass === true ? 'text-good' : pass === false ? 'text-fail' : '');
</script>

<template>
  <div v-if="lab.readouts.length" :class="['bl-ui grid grid-cols-[auto_auto_auto] items-baseline gap-x-2 text-xs tabular-nums', hud && 'rounded-panel bg-hud-back/90 px-2 py-1 text-hud-text']" data-lab-readouts>
    <template v-for="r in lab.readouts" :key="r.key">
      <span class="opacity-75">{{ r.label }}</span>
      <span :class="['text-right font-semibold', tone(r.pass)]" :data-readout="r.key" :data-pass="r.pass">{{ r.text }}</span>
      <span class="opacity-60">{{ r.target }}</span>
    </template>
  </div>
  <p v-else-if="!hud" class="m-0 text-xs text-label">Shown as the Lab plays in a 3D Viewport showing the Lab</p>
</template>
