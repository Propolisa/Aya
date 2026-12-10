<script setup>
// The prompts of the actions the playing Character's nodes offer, as action games show them: each action's control on
// the device in hand and what it does now ("RMB Draw", then "LMB Loose"). Touch shows them on its buttons instead.
import { computed } from 'vue';
import { state } from '@/aya.js';
import { playing } from '@/playground/character.js';
import { holdPlay } from '@/timeline/live.js';
import PromptGlyph from '@/components/PromptGlyph.vue';
import { offered } from './actions.js';
import { schemes } from './play.js';
import { boundControls, driverOf, mapsOf, players } from './players.js';

const slot = computed(() => driverOf(playing.character));
const maps = computed(() => mapsOf(state.value, players[slot.value]));
const first = (kind, id) => boundControls(maps.value, kind, id)[0];
// (a key by what it prints, a mouse button as Blender names it)
const MOUSE = { left: 'LMB', middle: 'MMB', right: 'RMB' };
const keyOf = (path) => (path?.startsWith('mouse/') ? MOUSE[path.slice(6)] ?? null : path?.replace(/^keyboard\/(Key|Digit)?/, '').toUpperCase() ?? null);
const prompts = computed(() => (!playing.character || holdPlay.size || schemes[slot.value] === 'touch' ? [] : [...offered].map(([id, text]) => ({
  id, text, key: keyOf(first('keyboard', id)), pad: first('gamepad', id)?.replace(/^gamepad\//, '') ?? null,
}))));
</script>

<template>
  <div v-if="prompts.length" class="bl-ui pointer-events-none absolute bottom-1/4 right-8 z-[3] flex flex-col items-end gap-1">
    <div v-for="p in prompts" :key="p.id" class="flex items-center gap-2 rounded-full bg-hud-back/70 px-3 py-1.5 font-sans text-sm font-semibold text-hud-text" :data-prompt="p.id">
      <PromptGlyph :key-type="p.key" :pad="p.pad" small />{{ p.text }}
    </div>
  </div>
</template>
