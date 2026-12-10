<script setup>
// The context prompt, as action games show one: what Use takes here (the Character's offers, nearest first), each with
// the control that takes it on the device the player uses now, from its Input Map: "1 Pick Up" on the keyboard, "X Pick
// Up" on a pad. Each is a button too, tapped or clicked to take it. On touch the Use Button takes the nearest, so the
// prompt shows there only to choose among several.
import { computed } from 'vue';
import { state } from '@/aya.js';
import { playing } from '@/playground/character.js';
import { holdPlay } from '@/timeline/live.js';
import { Button } from '@/components/ui/button';
import { controlName } from './controls.js';
import { deviceOf } from './devices.js';
import { schemes, takeOffer } from './play.js';
import { boundControls, driverOf, mapsOf, players } from './players.js';

// (the sprite sheet of the view it shows over)
defineProps({ sheet: { type: Object, required: true } });

const slot = computed(() => driverOf(playing.character));
const kind = computed(() => schemes[slot.value] ?? (deviceOf('touch').connected() ? 'touch' : 'keyboard'));
const keys = computed(() => mapsOf(state.value, players[slot.value]).flatMap((m) => boundControls([m], kind.value, 'use').map((c) => controlName(c, m.layout))));
const touch = computed(() => kind.value === 'touch');
const shown = computed(() => !!playing.character && !holdPlay.size && playing.offers.length > (touch.value ? 1 : 0));
</script>

<template>
  <div v-if="shown && sheet.e < 1" :style="{ opacity: 1 - sheet.e }" class="bl-ui absolute bottom-1/4 left-1/2 z-[3] flex -translate-x-1/2 flex-col items-stretch gap-1" role="group" aria-label="Use" :data-device="kind">
    <Button v-for="(o, k) in playing.offers" :key="o.rule" :size="touch ? 'lg' : 'sm'" :data-offer="o.rule"
      class="justify-start bg-prompt font-semibold text-prompt-foreground hover:bg-prompt-hover" @pointerdown.stop.prevent="takeOffer(o.rule)">
      <kbd v-if="!touch && keys[k]" class="rounded-sm bg-prompt-key px-1.5 font-sans">{{ keys[k] }}</kbd>{{ o.label }}
    </Button>
  </div>
</template>
