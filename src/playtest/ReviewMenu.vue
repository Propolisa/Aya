<script setup>
// The review menu (review-menu.js) as a console overlay's guide: the view dimmed, a glass panel at the right with the
// thread it acts on and its choices as button prompts for the device in hand; commenting, a text field (typed, or
// spoken by the pad: DictationPrompt) and its status, kept open unless switched.
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { pushActions } from '@/input/prompts.js';
import { used } from '@/input/devices.js';
import PromptButton from '@/components/PromptButton.vue';
import PromptGlyph from '@/components/PromptGlyph.vue';
import { actions, closeMenu, menu, target } from './review-menu.js';
import { rangeChosen } from '@/timeline/timeline.commands.js';

const shown = computed(() => actions.value.filter((a) => !a.hidden));
const byId = (id) => shown.value.find((a) => a.id === id);
const field = ref(null);
const when = (at) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

let pop = null;
watch(() => menu.open, (open) => { pop?.(); pop = open ? pushActions(() => actions.value, { nav: true }) : null; }, { immediate: true });
watch(() => menu.open && menu.mode === 'comment', (commenting) => commenting && nextTick(() => field.value?.focus()));
onBeforeUnmount(() => pop?.());
</script>

<template>
  <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition-opacity duration-200" leave-active-class="transition-opacity duration-150">
    <div v-if="menu.open" class="fixed inset-0 z-50 flex justify-end bg-[radial-gradient(ellipse_at_right,transparent_10%,var(--hud-shade)_70%)] font-sans" data-review-menu @pointerdown.self="closeMenu">
      <section class="hud-panel-in m-4 flex w-[min(26rem,calc(100%-2rem))] flex-col gap-4 overflow-y-auto rounded-[calc(var(--hud-radius)*1.5)] border border-hud-edge bg-hud-back p-5 text-hud-text shadow-[0_24px_80px_var(--hud-shade)] backdrop-blur-xl"
        aria-label="Review">
        <header class="flex items-center gap-3">
          <span class="size-2.5 rounded-full bg-hud-accent shadow-[0_0_12px_var(--hud-glow)]" />
          <h2 class="m-0 text-lg font-bold tracking-[0.08em] uppercase">Review</h2>
          <span class="ml-auto text-xs text-hud-muted">{{ used.kind === 'gamepad' ? 'Controller' : used.kind === 'touch' ? 'Touch' : 'Keyboard' }}</span>
        </header>

        <article v-if="target" class="flex gap-3 rounded-hud border border-hud-edge bg-hud-raised p-3" data-review-target>
          <img v-if="target.picture" :src="target.picture" alt="The moment reported" class="h-16 w-auto shrink-0 rounded-[10px] object-cover" />
          <div class="min-w-0">
            <p class="m-0 text-xs text-hud-muted">{{ target.by === 'claude' ? 'Claude' : 'You' }}, {{ when(target.at) }}<template v-if="target.replies.length"> · {{ target.replies.length }} {{ target.replies.length === 1 ? 'reply' : 'replies' }}</template></p>
            <p class="m-0 mt-1 line-clamp-3 text-sm leading-snug">{{ target.text }}</p>
          </div>
        </article>
        <p v-else class="m-0 rounded-hud border border-hud-edge bg-hud-raised p-3 text-sm text-hud-muted">No open review threads.</p>

        <div v-if="menu.mode === 'actions'" class="flex flex-col gap-2">
          <PromptButton v-if="target" :action="byId('comment')" :index="0" />
          <PromptButton v-if="target" :action="byId('fixed')" accent :index="1" />
          <PromptButton :action="byId('close')" :index="2" />
        </div>

        <template v-else>
          <div class="relative">
            <textarea ref="field" v-model="menu.text" rows="4" placeholder="What do you think?"
              class="block w-full resize-none rounded-hud border border-hud-edge bg-hud-raised p-3 text-[0.95rem] text-hud-text placeholder:text-hud-muted outline-none focus:border-hud-accent focus:shadow-[0_0_18px_var(--hud-glow)]" data-review-text />
          </div>
          <p v-if="rangeChosen()" class="m-0 -mt-2 text-xs text-hud-muted" data-review-range>With the {{ (rangeChosen().to - rangeChosen().from).toFixed(1) }} s chosen on the Timeline as a Recording</p>
          <div class="flex items-center gap-2 text-sm" data-review-status>
            <PromptGlyph key-type="TAB" pad="dpadRight" />
            <span class="text-hud-muted">Status</span>
            <span :class="['rounded-full px-3 py-1 font-semibold transition-colors', menu.fixed ? 'bg-hud-accent text-hud-accent-text' : 'bg-hud-raised text-hud-text']">{{ menu.fixed ? 'Fixed' : 'Keep Open' }}</span>
            <button type="button" class="ml-auto text-xs text-hud-muted underline-offset-2 hover:underline" @click="byId('status').run()">Switch</button>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <PromptButton :action="byId('back')" />
            <PromptButton :action="byId('send')" accent :index="1" />
          </div>
        </template>
      </section>
    </div>
  </Transition>
</template>
