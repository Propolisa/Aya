<script setup>
// Asked when a pad no player holds is pressed (join.js), as a console asks who is playing: on the Play screen a card for
// each player playing and one for a new player (its model chosen from the players' order), elsewhere go and play.
import { computed, onBeforeUnmount, watch } from 'vue';
import { Gamepad2 } from '@lucide/vue';
import { MODELS, thumbOf } from '@/models/index.js';
import { pushActions } from './prompts.js';
import { asking, cards, joinActions, onPlay, order, pick } from './join.js';
import PromptButton from '@/components/PromptButton.vue';
import PromptGlyph from '@/components/PromptGlyph.vue';

const actions = computed(() => Object.fromEntries(joinActions().map((a) => [a.id, a])));
const shown = computed(() => cards());

let pop = null;
watch(() => !!asking.pad, (open) => { pop?.(); pop = open ? pushActions(joinActions) : null; }, { immediate: true });
onBeforeUnmount(() => pop?.());
</script>

<template>
  <Transition enter-from-class="opacity-0 scale-[0.98]" leave-to-class="opacity-0" enter-active-class="transition duration-200" leave-active-class="transition-opacity duration-150">
    <div v-if="asking.pad" class="fixed inset-0 z-[55] grid place-items-center bg-[radial-gradient(ellipse_at_center,var(--hud-shade)_10%,transparent_80%)] font-sans" data-pad-prompt>
      <section class="hud-in flex max-w-[calc(100%-2rem)] flex-col gap-4 rounded-[calc(var(--hud-radius)*1.5)] border border-hud-edge bg-hud-back p-5 text-hud-text shadow-[0_24px_80px_var(--hud-shade)] backdrop-blur-xl" aria-label="Controller">
        <header class="flex items-center gap-3">
          <Gamepad2 class="size-5 text-hud-accent" />
          <h2 class="m-0 text-lg font-bold tracking-[0.08em] uppercase">{{ onPlay() ? 'Who is playing?' : 'Controller connected' }}</h2>
        </header>

        <div v-if="onPlay()" class="flex gap-3 overflow-x-auto p-1" role="listbox" aria-label="Players">
          <button v-for="(c, k) in shown" :key="c.slot" type="button" role="option" :aria-selected="asking.choice === k"
            :class="['flex w-36 shrink-0 flex-col items-center gap-2 rounded-hud border p-3 transition-all duration-150 outline-none',
              asking.choice === k ? 'border-transparent bg-hud-raised shadow-[0_0_0_2px_var(--hud-accent),0_0_24px_var(--hud-glow)]' : 'border-hud-edge bg-hud-raised/60 opacity-75 hover:opacity-100']"
            :data-card="c.slot" @click="pick(k)" @dblclick="actions.play.run()">
            <img v-if="MODELS[c.model]" :src="thumbOf(c.model)" :alt="MODELS[c.model].name" class="size-20 rounded-full bg-hud-back object-cover" />
            <span v-else class="grid size-20 place-items-center rounded-full bg-hud-back text-2xl font-black">{{ c.player }}</span>
            <span class="text-xs font-semibold tracking-wide text-hud-muted uppercase">Player {{ c.player }}</span>
            <span v-if="c.slot !== 'new'" class="max-w-full truncate text-sm font-semibold">{{ c.name }}</span>
            <label v-else class="flex max-w-full items-center gap-1" @click.stop>
              <PromptGlyph v-if="asking.choice === k" :key-type="actions.model.key" :pad="actions.model.pad" small />
              <select v-model="asking.model" aria-label="Drawn as" class="min-w-0 truncate rounded-full border border-hud-edge bg-hud-back px-2 py-0.5 text-sm font-semibold text-hud-text outline-none focus:border-hud-accent" data-new-model @focus="pick(k)">
                <option v-for="m in order" :key="m" :value="m">{{ MODELS[m].name }}</option>
              </select>
            </label>
          </button>
        </div>

        <div :class="['grid gap-2', onPlay() ? 'grid-cols-2' : 'grid-cols-1']">
          <PromptButton :action="actions.play" accent :index="0" />
          <PromptButton :action="actions.notNow" :index="1" />
        </div>
      </section>
    </div>
  </Transition>
</template>
