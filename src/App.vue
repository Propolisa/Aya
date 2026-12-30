<script setup>
import { TooltipProvider } from '@/components/ui/tooltip';
import Window from '@/ui/screen/Window.vue';
import BigView from '@/components/BigView.vue';
import Overlay from '@/ui/Overlay.vue';
import AssistantPanel from '@/assistant/AssistantPanel.vue';
import { app, viewing } from './app.js';
import ReviewMenu from '@/playtest/ReviewMenu.vue';
import DictationPrompt from '@/speech/DictationPrompt.vue';
import PadPrompt from '@/input/PadPrompt.vue';
import AppMenu from '@/input/AppMenu.vue';
import PadLegend from '@/input/PadLegend.vue';
import AyaFolderAsk from '@/store/AyaFolderAsk.vue';
import ProjectMissing from '@/store/ProjectMissing.vue';
import ImportAyaFolder from '@/store/ImportAyaFolder.vue';
import { DEV_SERVER } from '@/core/dev-server.js';
</script>

<template>
  <TooltipProvider :delay-duration="400">
    <Window />
    <BigView v-model="viewing" />
    <AssistantPanel v-if="app.assistant" @close="app.assistant = false" />
  </TooltipProvider>
  <Overlay />
  <AyaFolderAsk />
  <ProjectMissing />
  <ImportAyaFolder v-if="DEV_SERVER" />
  <ReviewMenu />
  <DictationPrompt />
  <PadPrompt />
  <AppMenu />
  <PadLegend />
</template>
