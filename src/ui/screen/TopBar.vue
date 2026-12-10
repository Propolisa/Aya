<script setup>
// The top bar. On a narrow screen (a phone) it keeps to what fits: its menus folded into one button and its workspace
// tabs into another naming the one shown, the buttons to the right as icons, their names in their tooltips. Tabs whose
// names don't fit show their icons, the shown one named; the wheel scrolls any still hidden.
import { computed, ref, useTemplateRef } from 'vue';
import { Bot, ChevronDown, LayoutGrid, Menu, Minimize2 } from '@lucide/vue';
import { useMediaQuery, useResizeObserver } from '@vueuse/core';
import { ui, workspaces } from '@/ui/registry.js';
import { run } from '@/aya.js';
import { app } from '@/app.js';
import { DEV_SERVER } from '@/core/dev-server.js';
import { keyFor } from '@/ui/input/keymap.js';
import { layout } from './screen.js';
import MenuButton from '@/ui/MenuButton.vue';
import CharacterPicker from './CharacterPicker.vue';
import ProjectTitle from './ProjectTitle.vue';

const MENUS = ['TOPBAR_MT_file', 'TOPBAR_MT_edit', 'TOPBAR_MT_window', 'TOPBAR_MT_help'];
const narrow = useMediaQuery('(max-width: 900px)');
const attempt = (name, input) => run(name, input).catch(() => {});
// (the width the named tabs took when they last overflowed: icons until the bar is that wide again)
const tabs = useTemplateRef('tabs'), needed = ref(0), width = ref(Infinity);
const iconic = computed(() => width.value < needed.value);
useResizeObserver(tabs, () => {
  const el = tabs.value; if (!el) return;
  width.value = el.clientWidth;
  if (!iconic.value && el.scrollWidth > el.clientWidth) needed.value = el.scrollWidth;
});
const wheel = (e) => { if (!e.deltaX && tabs.value) { tabs.value.scrollLeft += e.deltaY; e.preventDefault(); } };
</script>

<template>
  <header class="title-bar flex h-header min-w-0 items-center gap-0.5 bg-topbar px-1">
    <img src="/logo.png" alt="Aya" class="mx-1 size-4.5 shrink-0 rounded-sm">
    <span class="app-name mr-2 hidden shrink-0 font-medium text-text-hi">Aya</span>
    <template v-if="narrow">
      <MenuButton menu="TOPBAR_MT_collapsed" aria-label="Menus"><Menu class="size-4" /></MenuButton>
      <MenuButton menu="TOPBAR_MT_workspaces" class="min-w-0 font-medium text-text-hi">
        <span class="truncate">{{ workspaces.get(ui.workspace)?.name }}</span><ChevronDown class="size-3 shrink-0 opacity-70" />
      </MenuButton>
    </template>
    <template v-else>
      <MenuButton v-for="id in MENUS" :key="id" :menu="id" />
      <nav ref="tabs" class="ml-3 flex h-full min-w-0 flex-1 gap-px pt-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none]" aria-label="Workspaces" @wheel="wheel">
        <button v-for="w in workspaces.values()" :key="w.id" type="button" :aria-current="w.id === ui.workspace ? 'page' : undefined" :title="iconic ? w.name : undefined" :aria-label="w.name"
          :class="['flex shrink-0 items-center gap-1.5 rounded-t-area', iconic ? 'px-2' : 'px-3', w.id === ui.workspace ? 'bg-header text-text-hi' : 'text-muted-foreground hover:text-foreground']"
          @click="attempt('screen.workspace_set', { workspace: w.id })">
          <component :is="w.icon ?? LayoutGrid" v-if="iconic" class="size-3.5" /><template v-if="!iconic || w.id === ui.workspace">{{ w.name }}</template>
        </button>
      </nav>
    </template>
    <button v-if="layout?.maximized" type="button" class="ml-1 flex h-row shrink-0 items-center gap-1 rounded-widget bg-widget px-2 hover:bg-widget-hover"
      :aria-label="narrow ? 'Back to Previous' : undefined"
      :title="`Back to Previous (${keyFor('screen.screen_full_area', layout.maximized.full ? { use_hide_panels: true } : {})})`" @click="attempt('screen.back_to_previous')">
      <Minimize2 class="size-3.5" /><template v-if="!narrow">Back to Previous</template>
    </button>
    <span v-if="narrow" class="flex-1"></span>
    <ProjectTitle :compact="narrow" />
    <span class="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden="true"></span>
    <CharacterPicker :compact="narrow" />
    <button v-if="DEV_SERVER" type="button" :class="['ml-1 flex h-row shrink-0 items-center gap-1.5 rounded-widget px-2', app.assistant ? 'bg-select text-text-hi' : 'hover:bg-widget']"
      :aria-label="narrow ? 'Assistant' : undefined" :title="app.thinking ? 'The assistant is working' : 'Ask the assistant'" @click="app.assistant = !app.assistant">
      <Bot class="size-3.5" /><template v-if="!narrow">Assistant</template>
      <span :class="['size-1.5 rounded-full', app.thinking ? 'animate-pulse bg-weak' : 'bg-good']"></span>
    </button>
  </header>
</template>

<style>
@media (display-mode: window-controls-overlay) {
  .title-bar {
    height: max(var(--header-h), env(titlebar-area-height, 0px));
    padding-left: env(titlebar-area-x, 0px);
    padding-right: calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw));
    -webkit-app-region: drag;
  }
  .title-bar :is(button, a, input, select, [role="button"], [tabindex]) { -webkit-app-region: no-drag; }
  .app-name { display: inline; }
}
</style>
