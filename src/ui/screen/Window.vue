<script setup>
import { watchEffect } from 'vue';
import { ui } from '@/ui/registry.js';
import { layout, startScreen } from './screen.js';
import TopBar from './TopBar.vue';
import TitleBarHint from './TitleBarHint.vue';
import Screen from './Screen.vue';
import StatusBar from './StatusBar.vue';
import Toasts from '@/ui/Toasts.vue';

startScreen();
// The area and region under the pointer, as Blender's context: keys, menus and commands act there.
const track = (e) => {
  const area = e.target.closest?.('[data-area]');
  ui.area = area?.dataset.area ?? null;
  ui.region = area ? e.target.closest('[data-region]')?.dataset.region ?? null : null;
};
watchEffect(() => { ui.editor = layout.value?.areas[ui.area]?.editor ?? null; });
</script>

<template>
  <div class="bl-ui grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-window text-ui text-foreground" @pointerover="track">
    <TopBar />
    <Screen />
    <StatusBar />
    <Toasts />
    <TitleBarHint />
  </div>
</template>
