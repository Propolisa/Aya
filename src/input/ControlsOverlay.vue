<script setup>
// The controls, as a game's pause screen shows them: the Controls action opens them over the blurred, paused play, a
// picture of the device in hand (device-pictures.js) with each bound key or button labelled by its actions, tabs for the
// others, and a wheel as its ring. While they show, the control that opened them closes them, as Esc or a press beside
// the picture does. A hint in the corner names that control.
import { computed, reactive, ref, watch } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { state } from '@/aya.js';
import { playing } from '@/playground/character.js';
import { setPlaying } from '@/playground/clock.js';
import { stageState } from '@/viewport/view.js';
import { keyType } from '@/ui/input/keys.js';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ControlEntry from './ControlEntry.vue';
import { controlsOf } from './controls-of.js';
import { DEVICES } from './controls.js';
import ControlsPicture from './ControlsPicture.vue';
import { pictureOf } from './device-pictures.js';
import { devices, ownership, padNames, used } from './devices.js';
import { live } from './play.js';
import { boundControls } from './players.js';
import { playMaps } from './presets.js';
import { pushActions } from './prompts.js';

const controls = computed(() => controlsOf(state.value, used.kind));
const opener = computed(() => controls.value.groups.flatMap((g) => g.rows).find((r) => r.action === 'controls')?.bindings[used.kind][0]);
const tab = ref(used.kind);
watch(() => used.kind, (kind) => { tab.value = kind; });
// (the room the picture has, so it lays itself out to read there, labels at least 12 px)
const body = ref(null), room = reactive({ width: 1200, height: 600, text: 12 });
useResizeObserver(body, ([e]) => Object.assign(room, { width: e.contentRect.width, height: e.contentRect.height }));
const picture = computed(() => pictureOf(state.value, tab.value, padNames(controls.value.layout), room));
const bound = (kind) => boundControls(playMaps(state.value, [kind]), kind, 'controls')[0]?.split('/')[1];

const shown = ref(false);
let unlayer = null, resume = false;
function open() {
  const key = bound('keyboard'), pad = bound('gamepad');
  let pressed = false;
  shown.value = true; ownership.owned = false; tab.value = used.kind;
  resume = stageState.playing;
  if (resume) setPlaying(false);
  // (a pad's View closes them as it is let go, so the release does not reach play as a tap that opens them again)
  unlayer = pushActions(() => [
    { id: 'controls', label: 'Close', key: key && keyType({ code: key }), pad, back: true, run: close, hold: (down) => { if (down) pressed = true; else if (pressed) close(); } },
    { id: 'controls esc', key: 'ESC', hidden: true, back: true, run: close },
  ]);
}
function close() {
  if (!shown.value) return;
  shown.value = false; ownership.owned = !!playing.character;
  unlayer?.();
  // (what was pressed while they showed is theirs, not play's)
  devices.forEach((d) => d.frame());
  if (resume) setPlaying(true);
}
watch(() => live.some((a) => a?.controls > 0), (on) => on && !shown.value && open());
watch(() => playing.character, (c) => c || close());
</script>

<template>
  <div v-if="playing.character && !shown && opener && used.kind !== 'touch'" class="pointer-events-none absolute right-3 bottom-3 z-40 flex items-center gap-1.5 rounded-full bg-hud-back/70 px-3 py-1 font-sans text-xs font-semibold text-hud-text shadow-[0_8px_24px_var(--hud-shade)] backdrop-blur-md" data-controls-hint>
    <ControlEntry :entry="opener" :device="used.kind" small />Controls
  </div>
  <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition-opacity duration-200" leave-active-class="transition-opacity duration-100">
    <div v-if="shown" class="absolute inset-0 z-[60] flex flex-col gap-4 bg-hud-back/55 p-3 sm:p-6 font-sans text-hud-text backdrop-blur-lg" data-controls @pointerdown.self="close">
      <header class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 class="text-lg font-bold">Controls</h2>
        <Tabs class="min-w-0 max-w-full" v-model="tab">
          <TabsList class="h-auto max-w-full flex-wrap">
            <TabsTrigger v-for="d in controls.devices" :key="d" :value="d">{{ DEVICES[d].label }}</TabsTrigger>
          </TabsList>
        </Tabs>
        <span v-if="opener" class="ml-auto flex items-center gap-1.5 text-xs font-semibold text-hud-muted">
          <ControlEntry :entry="opener" :device="used.kind" small />Close
        </span>
      </header>
      <div ref="body" class="flex min-h-0 flex-1 overflow-auto" @pointerdown.self="close">
        <ControlsPicture :picture="picture" :room="room" />
      </div>
    </div>
  </Transition>
</template>
