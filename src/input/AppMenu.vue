<script setup>
// The pad's Start menu (app-menu.js) as a console's pause menu: the view dimmed, a glass panel at the left with each
// choice the features offer here as a button prompt, Resume last.
import { computed, onBeforeUnmount, watch } from 'vue';
import { pushActions } from './prompts.js';
import { appMenu, appMenuActions, closeAppMenu } from './app-menu.js';
import PromptButton from '@/components/PromptButton.vue';

const shown = computed(() => appMenuActions().filter((a) => !a.hidden));
let pop = null;
watch(() => appMenu.open, (open) => { pop?.(); pop = open ? pushActions(appMenuActions, { nav: true }) : null; }, { immediate: true });
onBeforeUnmount(() => pop?.());
</script>

<template>
  <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition-opacity duration-200" leave-active-class="transition-opacity duration-150">
    <div v-if="appMenu.open" class="fixed inset-0 z-50 flex bg-[radial-gradient(ellipse_at_left,transparent_10%,var(--hud-shade)_70%)] font-sans" data-app-menu @pointerdown.self="closeAppMenu">
      <section class="hud-panel-in m-4 flex w-[min(22rem,calc(100%-2rem))] flex-col gap-3 self-center rounded-[calc(var(--hud-radius)*1.5)] border border-hud-edge bg-hud-back p-5 text-hud-text shadow-[0_24px_80px_var(--hud-shade)] backdrop-blur-xl" aria-label="Menu">
        <header class="flex items-center gap-3">
          <span class="size-2.5 rounded-full bg-hud-accent shadow-[0_0_12px_var(--hud-glow)]" />
          <h2 class="m-0 text-lg font-bold tracking-[0.08em] uppercase">Paused</h2>
        </header>
        <PromptButton v-for="(a, k) in shown" :key="a.id" :action="a" :accent="!k" :index="k" />
      </section>
    </div>
  </Transition>
</template>
